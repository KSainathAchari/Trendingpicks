import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { SAMPLE_CATEGORIES, SAMPLE_PRODUCTS } from './src/data/sampleCatalog.ts';
import {
  escapeHtml,
  isValidSubscriberEmail,
  SubscriberNotificationManager,
} from './src/server/newsletterMailer.ts';
import { sanitizeClickSource } from './src/services/analyticsService.ts';
import type { Category, ClickAnalyticsEvent, Product } from './src/types/catalog.ts';
import { getHeroCarouselProducts } from './src/utils/catalog.ts';
import { SlidingWindowRateLimiter } from './src/utils/requestResilience.ts';

if ((process.env.VITE_SUPABASE_URL ?? '').includes('lolaqjjckycrofrrclau')) {
  const envPath = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath));
    if (
      parsed.VITE_SUPABASE_URL &&
      !parsed.VITE_SUPABASE_URL.includes('lolaqjjckycrofrrclau')
    ) {
      process.env.VITE_SUPABASE_URL = parsed.VITE_SUPABASE_URL;
      process.env.VITE_SUPABASE_ANON_KEY = parsed.VITE_SUPABASE_ANON_KEY ?? '';
      if (parsed.VITE_SUPABASE_PUBLISHABLE_KEY) {
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY =
          parsed.VITE_SUPABASE_PUBLISHABLE_KEY;
      } else {
        delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      }
    }
  }
}

const PORT = Number(process.env.PORT || 3000);

const catalogCategories: Category[] = SAMPLE_CATEGORIES.map((c) => ({
  ...c,
  imageUrl: '',
  active: true,
}));
// Do not seed hardcoded sample products in production
const catalogProducts: Product[] =
  process.env.NODE_ENV === 'production' ? [] : structuredClone(SAMPLE_PRODUCTS);
let clickEvents: ClickAnalyticsEvent[] = [];
const newsletterManager = new SubscriberNotificationManager();

const publicReadLimiter = new SlidingWindowRateLimiter({
  maxRequests: Number(process.env.RATE_LIMIT_READ_RPM || 600),
  windowMs: 60_000,
});
const clickTrackLimiter = new SlidingWindowRateLimiter({
  maxRequests: Number(process.env.RATE_LIMIT_CLICK_RPM || 90),
  windowMs: 60_000,
});
const subscriptionLimiter = new SlidingWindowRateLimiter({
  maxRequests: Number(process.env.RATE_LIMIT_SUBSCRIBE_RPM || 20),
  windowMs: 60_000,
});
const notifyLimiter = new SlidingWindowRateLimiter({
  maxRequests: Number(process.env.RATE_LIMIT_NOTIFY_RPM || 30),
  windowMs: 60_000,
});

function getClientIp(req: Request): string {
  const forwarded = req.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || 'unknown';
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function enforceRateLimit(
  limiter: SlidingWindowRateLimiter,
  req: Request,
  res: Response,
): boolean {
  const result = limiter.consume(getClientIp(req));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  if (!result.allowed) {
    const retryAfterSec = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      ok: false,
      error: 'Too many requests. Please wait a moment and try again.',
      retryAfterSeconds: retryAfterSec,
    });
    return false;
  }
  return true;
}

function resolvePublicAppUrl(req: Request): string {
  const configured = (process.env.APP_URL ?? '').trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/$/, '');
  }
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function verifyWebhookSecret(req: Request): boolean {
  const configuredSecret = (process.env.PRODUCT_WEBHOOK_SECRET ?? '').trim();
  const provided = req.get('x-webhook-secret')?.trim() ?? '';
  if (!configuredSecret || !provided) return false;
  const a = Buffer.from(configuredSecret);
  const b = Buffer.from(provided);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function verifyAdminBearerToken(req: Request): Promise<boolean> {
  const authHeader = req.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const supabaseUrl = (process.env.VITE_SUPABASE_URL ?? '').trim();
  const supabaseKey =
    (process.env.VITE_SUPABASE_ANON_KEY ?? '').trim() ||
    (process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  if (!token || !supabaseUrl || !supabaseKey) {
    return false;
  }
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userRes.ok) return false;
    const user = (await userRes.json()) as { id?: string };
    if (!user?.id) return false;

    const adminRes = await fetch(
      `${supabaseUrl}/rest/v1/admin_users?select=role&user_id=eq.${encodeURIComponent(user.id)}&limit=1`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${token}`,
        },
      },
    );
    if (!adminRes.ok) return false;
    const rows = (await adminRes.json()) as Array<{ role?: string }>;
    return (
      Array.isArray(rows) &&
      rows.some((r) => {
        const normalized = typeof r.role === 'string' ? r.role.trim().toLowerCase() : '';
        return normalized === 'owner' || normalized === 'admin' || normalized === 'super_admin';
      })
    );
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Public storefront catalog endpoint (returns active categories and active products newest first)
  app.get('/api/products', (req: Request, res: Response) => {
    if (!enforceRateLimit(publicReadLimiter, req, res)) return;
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    const activeCategories = catalogCategories.filter((c) => c.active !== false);
    const active = catalogProducts
      .filter((item) => item.active)
      .sort((a, b) => (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt));
    res.json({
      categories: activeCategories,
      products: active,
    });
  });

  // Public hero carousel endpoint (5 latest active products ordered by creation date descending)
  app.get('/api/products/hero', (req: Request, res: Response) => {
    if (!enforceRateLimit(publicReadLimiter, req, res)) return;
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json({
      products: getHeroCarouselProducts(catalogProducts, 5),
    });
  });

  // Read real recorded outbound click events in dev preview (always starts at 0)
  app.get('/api/analytics/clicks', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ clickEvents });
  });

  // Controlled click analytics recording endpoint for active products
  app.post('/api/analytics/click', (req: Request, res: Response) => {
    if (!enforceRateLimit(clickTrackLimiter, req, res)) return;
    const productId =
      typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    const source = sanitizeClickSource(
      typeof req.body?.source === 'string' ? req.body.source : 'product_details',
    );
    const targetProduct = catalogProducts.find(
      (item) => item.id === productId && item.active,
    );
    const bodyProductName =
      typeof req.body?.productName === 'string' ? req.body.productName.trim() : '';

    const resolvedName =
      targetProduct?.name ??
      (productId.startsWith('tp-session-') && bodyProductName
        ? bodyProductName
        : '');

    if (!resolvedName) {
      res.status(404).json({ error: 'Active product not found.' });
      return;
    }

    const event: ClickAnalyticsEvent = {
      id: `clk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      productId,
      productName: resolvedName,
      clickedAt: new Date().toISOString(),
      source,
    };
    clickEvents = [event, ...clickEvents].slice(0, 5000);
    res.status(201).json({ ok: true, id: event.id, event });
  });

  // Subscribe to catalog updates (immediately confirms & sends highlights email when configured)
  app.post('/api/subscriptions', async (req: Request, res: Response) => {
    if (!enforceRateLimit(subscriptionLimiter, req, res)) return;
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    if (!isValidSubscriberEmail(rawEmail)) {
      res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
      return;
    }

    try {
      const { record, alreadySubscribed } = newsletterManager.upsertSubscriber(rawEmail);
      const appUrl = resolvePublicAppUrl(req);
      const dispatch = alreadySubscribed
        ? {
            status: 'sent' as const,
            provider: 'none' as const,
            recipientCount: 1,
            sentCount: 0,
            failedCount: 0,
          }
        : await newsletterManager.sendWelcomeEmail({
            subscriber: record,
            appUrl,
            featuredProducts: catalogProducts,
          });

      res.status(alreadySubscribed ? 200 : 201).json({
        ok: true,
        email: record.email,
        alreadySubscribed,
        deliveryStatus: dispatch.status,
        mailConfigured: dispatch.provider !== 'none',
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to subscribe.',
      });
    }
  });

  // One-click unsubscribe link included in all automatic update emails
  app.get('/api/subscriptions/unsubscribe', (req: Request, res: Response) => {
    const token = typeof req.query?.token === 'string' ? req.query.token : '';
    const result = newsletterManager.unsubscribeByToken(token);
    res.status(result.ok ? 200 : 400).type('html').send(
      `<!doctype html><html><body style="font-family:sans-serif;background:#F3F4F6;padding:32px;color:#171A2C;"><div style="max-width:460px;margin:0 auto;background:#fff;padding:24px;border-radius:12px;border:1px solid #E5E7EB;"><h1 style="font-size:18px;margin:0 0 8px;">${
        result.ok ? 'Unsubscribed from Trending Picks' : 'Invalid Unsubscribe Link'
      }</h1><p style="font-size:14px;color:#4B5563;margin:0;">${
        result.ok && result.email
          ? `${escapeHtml(result.email)} will no longer receive automatic product update emails.`
          : 'This unsubscribe link is invalid or has already been used.'
      }</p></div></body></html>`,
    );
  });

  // Authenticated webhook / admin trigger to email all subscribers automatically on product updates
  app.post('/api/products/notify-update', async (req: Request, res: Response) => {
    if (!enforceRateLimit(notifyLimiter, req, res)) return;
    const isAuthorized =
      verifyWebhookSecret(req) || (await verifyAdminBearerToken(req));
    if (!isAuthorized) {
      res.status(401).json({ ok: false, error: 'Unauthorized notification trigger.' });
      return;
    }

    const changeType = req.body?.changeType === 'created' ? 'created' : 'updated';
    const rawProduct = req.body?.product as Partial<Product> | undefined;
    if (
      !rawProduct ||
      typeof rawProduct.id !== 'string' ||
      typeof rawProduct.name !== 'string' ||
      typeof rawProduct.slug !== 'string' ||
      typeof rawProduct.price !== 'number'
    ) {
      res.status(400).json({ ok: false, error: 'Invalid product payload.' });
      return;
    }

    if (rawProduct.active === false) {
      res.json({ ok: true, skipped: true, reason: 'Inactive products are not emailed.' });
      return;
    }

    const normalizedProduct: Product = {
      id: rawProduct.id,
      name: rawProduct.name,
      slug: rawProduct.slug,
      description: typeof rawProduct.description === 'string' ? rawProduct.description : '',
      price: rawProduct.price,
      originalPrice:
        typeof rawProduct.originalPrice === 'number' ? rawProduct.originalPrice : undefined,
      image: typeof rawProduct.image === 'string' ? rawProduct.image : '',
      images: Array.isArray(rawProduct.images) ? rawProduct.images : [],
      imageAlt: typeof rawProduct.imageAlt === 'string' ? rawProduct.imageAlt : rawProduct.name,
      fallbackIllustration: rawProduct.fallbackIllustration ?? 'kurti',
      category: typeof rawProduct.category === 'string' ? rawProduct.category : 'Trending',
      categoryId: typeof rawProduct.categoryId === 'string' ? rawProduct.categoryId : '',
      affiliateUrl:
        typeof rawProduct.affiliateUrl === 'string' ? rawProduct.affiliateUrl : '',
      rating: typeof rawProduct.rating === 'number' ? rawProduct.rating : 4.5,
      reviewCount: typeof rawProduct.reviewCount === 'number' ? rawProduct.reviewCount : 0,
      highlights: Array.isArray(rawProduct.highlights) ? rawProduct.highlights : [],
      isSample: Boolean(rawProduct.isSample),
      featured: Boolean(rawProduct.featured),
      active: true,
      createdAt:
        typeof rawProduct.createdAt === 'string'
          ? rawProduct.createdAt
          : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const summary = await newsletterManager.notifyAllSubscribersOfProductUpdate({
      product: normalizedProduct,
      changeType,
      appUrl: resolvePublicAppUrl(req),
    });

    res.json({ ok: true, summary });
  });

  // Vite dev middleware vs production dist static serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
        etag: true,
      }),
    );
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
        etag: true,
      }),
    );
    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Trending Picks server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
