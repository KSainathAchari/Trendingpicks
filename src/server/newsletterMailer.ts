import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type { Product } from '../types/catalog.ts';
import { formatInr } from '../utils/catalog.ts';

export interface SubscriberRecord {
  id: string;
  email: string;
  subscribedAt: string;
  active: boolean;
  unsubscribeToken: string;
  lastNotifiedAt?: string;
}

export type MailDeliveryStatus =
  | 'sent'
  | 'queued_no_provider'
  | 'partial_error'
  | 'skipped_no_subscribers';

export interface RenderedEmailPayload {
  subject: string;
  html: string;
  text: string;
}

export interface MailDispatchSummary {
  status: MailDeliveryStatus;
  provider: 'resend' | 'smtp' | 'none';
  recipientCount: number;
  sentCount: number;
  failedCount: number;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeSubscriberEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidSubscriberEmail(raw: string): boolean {
  const email = normalizeSubscriberEmail(raw);
  return email.length > 3 && email.length <= 254 && EMAIL_REGEX.test(email);
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeExternalHttpUrl(rawUrl: string | undefined, fallback: string): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Allow relative storefront paths if needed
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
      return `${fallback.replace(/\/$/, '')}${trimmed}`;
    }
  }
  return fallback;
}

export function resolveSafeStoreFile(baseDir: string, filename: string): string {
  const resolvedBase = path.resolve(baseDir);
  const cleanName = path.basename(filename);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Unsafe storage path blocked.');
  }
  return resolvedTarget;
}

export function getMailProviderConfig(): {
  provider: 'resend' | 'smtp' | 'none';
  fromAddress: string;
} {
  const resendKey = (process.env.RESEND_API_KEY ?? '').trim();
  const smtpHost = (process.env.SMTP_HOST ?? '').trim();
  const smtpUser = (process.env.SMTP_USER ?? '').trim();
  const smtpPass = (process.env.SMTP_PASS ?? '').trim();
  const fromAddress =
    (process.env.MAIL_FROM ?? '').trim() ||
    smtpUser ||
    'updates@trendingpicks.local';

  if (resendKey) {
    return { provider: 'resend', fromAddress };
  }
  if (smtpHost && smtpUser && smtpPass) {
    return { provider: 'smtp', fromAddress };
  }
  return { provider: 'none', fromAddress };
}

export function buildWelcomeEmail(params: {
  recipientEmail: string;
  unsubscribeUrl: string;
  appUrl: string;
  featuredProducts: Product[];
}): RenderedEmailPayload {
  const safeAppUrl = sanitizeExternalHttpUrl(params.appUrl, 'https://trendingpicks.app');
  const safeUnsubUrl = sanitizeExternalHttpUrl(params.unsubscribeUrl, safeAppUrl);
  const highlights = params.featuredProducts.filter((p) => p.active).slice(0, 4);

  const highlightHtml =
    highlights.length > 0
      ? highlights
          .map((item) => {
            const productUrl = sanitizeExternalHttpUrl(
              item.affiliateUrl || `/product/${item.slug}`,
              `${safeAppUrl}/product/${encodeURIComponent(item.slug)}`,
            );
            return `
              <li style="margin:0 0 12px 0;padding:12px;border:1px solid #E5E7EB;border-radius:10px;background:#F9FAFB;">
                <div style="font-weight:700;color:#171A2C;font-size:14px;">${escapeHtml(item.name)}</div>
                <div style="color:#4B5563;font-size:13px;margin-top:4px;">
                  ${escapeHtml(item.category)} &middot; <strong style="color:#171A2C;">${escapeHtml(formatInr(item.price))}</strong>
                </div>
                <div style="margin-top:8px;">
                  <a href="${escapeHtml(productUrl)}" style="display:inline-block;padding:6px 12px;background:#F4A62A;color:#171A2C;font-weight:700;font-size:12px;text-decoration:none;border-radius:6px;">
                    View Pick &rarr;
                  </a>
                </div>
              </li>`;
          })
          .join('')
      : `<li style="color:#4B5563;font-size:13px;">Verified Meesho catalog picks are updated continuously — we will email you as soon as new or updated picks go live.</li>`;

  const highlightText =
    highlights.length > 0
      ? highlights
          .map(
            (item) =>
              `- ${item.name} (${item.category}) - ${formatInr(item.price)} -> ${sanitizeExternalHttpUrl(
                item.affiliateUrl || `/product/${item.slug}`,
                `${safeAppUrl}/product/${encodeURIComponent(item.slug)}`,
              )}`,
          )
          .join('\n')
      : 'We will email you automatically whenever verified Meesho picks are added or updated.';

  const subject = 'Subscribed to Trending Picks — Automatic Product Updates Enabled';
  const html = `
<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F3F4F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#171A2C;">
    <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:14px;overflow:hidden;">
      <div style="background:#171A2C;padding:20px 24px;color:#FFFFFF;">
        <div style="font-size:18px;font-weight:800;">Trending <span style="color:#F4A62A;">Picks</span></div>
        <div style="font-size:12px;color:#D1D5DB;margin-top:4px;">Discover. Explore. Shop.</div>
      </div>
      <div style="padding:24px;">
        <h1 style="margin:0 0 8px 0;font-size:18px;color:#171A2C;">You are subscribed to catalog updates</h1>
        <p style="margin:0 0 16px 0;font-size:14px;line-height:1.5;color:#4B5563;">
          We have registered <strong>${escapeHtml(params.recipientEmail)}</strong>. You will automatically receive an email notification whenever a verified Meesho pick is published or updated on Trending Picks.
        </p>
        <h2 style="margin:20px 0 10px 0;font-size:14px;color:#171A2C;">Current Catalog Highlights</h2>
        <ul style="list-style:none;padding:0;margin:0;">${highlightHtml}</ul>
        <p style="margin:20px 0 0 0;font-size:12px;color:#6B7280;border-top:1px solid #E5E7EB;padding-top:16px;">
          Don&apos;t want product update emails? <a href="${escapeHtml(safeUnsubUrl)}" style="color:#171A2C;font-weight:600;">Unsubscribe anytime</a>.
        </p>
      </div>
    </div>
  </body>
</html>`.trim();

  const text = [
    'Trending Picks — Discover. Explore. Shop.',
    '',
    `You are subscribed with ${params.recipientEmail}.`,
    'You will automatically receive updates whenever verified Meesho products are added or updated.',
    '',
    'Current Catalog Highlights:',
    highlightText,
    '',
    `Unsubscribe: ${safeUnsubUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildProductUpdateEmail(params: {
  product: Product;
  changeType: 'created' | 'updated';
  appUrl: string;
  unsubscribeUrl: string;
}): RenderedEmailPayload {
  const safeAppUrl = sanitizeExternalHttpUrl(params.appUrl, 'https://trendingpicks.app');
  const safeUnsubUrl = sanitizeExternalHttpUrl(params.unsubscribeUrl, safeAppUrl);
  const productDetailUrl = `${safeAppUrl.replace(/\/$/, '')}/product/${encodeURIComponent(params.product.slug)}`;
  const targetUrl = sanitizeExternalHttpUrl(params.product.affiliateUrl, productDetailUrl);

  const actionLabel =
    params.changeType === 'created' ? 'New Pick Added' : 'Product Updated';
  const subject = `${actionLabel}: ${params.product.name} (${formatInr(params.product.price)}) — Trending Picks`;

  const priceLine =
    params.product.originalPrice && params.product.originalPrice > params.product.price
      ? `${formatInr(params.product.price)} (Original: ${formatInr(params.product.originalPrice)})`
      : formatInr(params.product.price);

  const html = `
<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F3F4F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#171A2C;">
    <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:14px;overflow:hidden;">
      <div style="background:#171A2C;padding:20px 24px;color:#FFFFFF;">
        <div style="font-size:18px;font-weight:800;">Trending <span style="color:#F4A62A;">Picks</span></div>
        <div style="font-size:12px;color:#F4A62A;margin-top:4px;font-weight:600;">${escapeHtml(actionLabel)}</div>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 6px 0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#D98207;">
          ${escapeHtml(params.product.category)}
        </p>
        <h1 style="margin:0 0 10px 0;font-size:20px;color:#171A2C;">${escapeHtml(params.product.name)}</h1>
        <p style="margin:0 0 12px 0;font-size:16px;font-weight:800;color:#171A2C;">${escapeHtml(priceLine)}</p>
        <p style="margin:0 0 18px 0;font-size:14px;line-height:1.5;color:#4B5563;">
          ${escapeHtml(params.product.description || 'Verified product update is now live on Trending Picks.')}
        </p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <a href="${escapeHtml(targetUrl)}" style="display:inline-block;padding:10px 18px;background:#F4A62A;color:#171A2C;font-weight:700;font-size:14px;text-decoration:none;border-radius:8px;">
            Buy on Meesho &rarr;
          </a>
          <a href="${escapeHtml(productDetailUrl)}" style="display:inline-block;padding:10px 18px;background:#F3F4F6;color:#171A2C;font-weight:600;font-size:14px;text-decoration:none;border-radius:8px;">
            View Details
          </a>
        </div>
        <p style="margin:24px 0 0 0;font-size:12px;color:#6B7280;border-top:1px solid #E5E7EB;padding-top:16px;">
          You receive this automatically because you subscribed to Trending Picks updates.
          <a href="${escapeHtml(safeUnsubUrl)}" style="color:#171A2C;font-weight:600;">Unsubscribe</a>
        </p>
      </div>
    </div>
  </body>
</html>`.trim();

  const text = [
    `Trending Picks — ${actionLabel}`,
    `${params.product.name} (${params.product.category})`,
    `Price: ${priceLine}`,
    params.product.description ? `\n${params.product.description}` : '',
    `\nShop / View Pick: ${targetUrl}`,
    `Product Details: ${productDetailUrl}`,
    `\nUnsubscribe: ${safeUnsubUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, html, text };
}

export class SubscriberNotificationManager {
  private readonly storePath: string;
  private subscribers: SubscriberRecord[] = [];
  private recentProductDispatchMap = new Map<string, number>();

  constructor(baseDataDir = path.resolve(process.cwd(), '.data')) {
    this.storePath = resolveSafeStoreFile(baseDataDir, 'subscribers.json');
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.storePath)) {
        this.subscribers = [];
        return;
      }
      const raw = fs.readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.subscribers = parsed.filter(
          (row): row is SubscriberRecord =>
            Boolean(row) &&
            typeof row.email === 'string' &&
            typeof row.unsubscribeToken === 'string',
        );
      }
    } catch {
      this.subscribers = [];
    }
  }

  private saveToDisk(): void {
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(
        this.storePath,
        JSON.stringify(this.subscribers, null, 2),
        'utf8',
      );
    } catch {
      // Non-fatal in read-only filesystems; stays in memory
    }
  }

  public getActiveSubscribers(): SubscriberRecord[] {
    return this.subscribers.filter((s) => s.active);
  }

  public upsertSubscriber(rawEmail: string): {
    record: SubscriberRecord;
    alreadySubscribed: boolean;
  } {
    const email = normalizeSubscriberEmail(rawEmail);
    if (!isValidSubscriberEmail(email)) {
      throw new Error('Enter a valid email address.');
    }

    const existing = this.subscribers.find((s) => s.email === email);
    if (existing) {
      if (existing.active) {
        return { record: existing, alreadySubscribed: true };
      }
      existing.active = true;
      existing.subscribedAt = new Date().toISOString();
      this.saveToDisk();
      return { record: existing, alreadySubscribed: false };
    }

    const created: SubscriberRecord = {
      id: `sub-${crypto.randomUUID()}`,
      email,
      subscribedAt: new Date().toISOString(),
      active: true,
      unsubscribeToken: crypto.randomBytes(24).toString('hex'),
    };
    this.subscribers.unshift(created);
    this.saveToDisk();
    return { record: created, alreadySubscribed: false };
  }

  public unsubscribeByToken(token: string): { ok: boolean; email?: string } {
    const cleanToken = token.trim();
    if (!/^[a-f0-9]{16,128}$/i.test(cleanToken)) {
      return { ok: false };
    }
    const target = this.subscribers.find(
      (s) => s.unsubscribeToken === cleanToken && s.active,
    );
    if (!target) {
      return { ok: false };
    }
    target.active = false;
    this.saveToDisk();
    return { ok: true, email: target.email };
  }

  private async sendSingleEmail(
    to: string,
    payload: RenderedEmailPayload,
  ): Promise<boolean> {
    const cfg = getMailProviderConfig();
    if (cfg.provider === 'none') {
      return false;
    }

    if (cfg.provider === 'resend') {
      const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.fromAddress,
          to: [to],
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
        }),
      });
      return res.ok;
    }

    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: (process.env.SMTP_HOST ?? '').trim(),
      port,
      secure: port === 465,
      auth: {
        user: (process.env.SMTP_USER ?? '').trim(),
        pass: (process.env.SMTP_PASS ?? '').trim(),
      },
    });
    await transporter.sendMail({
      from: cfg.fromAddress,
      to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    });
    return true;
  }

  public async sendWelcomeEmail(params: {
    subscriber: SubscriberRecord;
    appUrl: string;
    featuredProducts: Product[];
  }): Promise<MailDispatchSummary> {
    const cfg = getMailProviderConfig();
    const unsubscribeUrl = `${params.appUrl.replace(/\/$/, '')}/api/subscriptions/unsubscribe?token=${params.subscriber.unsubscribeToken}`;
    const payload = buildWelcomeEmail({
      recipientEmail: params.subscriber.email,
      unsubscribeUrl,
      appUrl: params.appUrl,
      featuredProducts: params.featuredProducts,
    });

    if (cfg.provider === 'none') {
      return {
        status: 'queued_no_provider',
        provider: 'none',
        recipientCount: 1,
        sentCount: 0,
        failedCount: 0,
      };
    }

    try {
      const ok = await this.sendSingleEmail(params.subscriber.email, payload);
      if (ok) {
        params.subscriber.lastNotifiedAt = new Date().toISOString();
        this.saveToDisk();
        return {
          status: 'sent',
          provider: cfg.provider,
          recipientCount: 1,
          sentCount: 1,
          failedCount: 0,
        };
      }
      return {
        status: 'partial_error',
        provider: cfg.provider,
        recipientCount: 1,
        sentCount: 0,
        failedCount: 1,
      };
    } catch {
      return {
        status: 'partial_error',
        provider: cfg.provider,
        recipientCount: 1,
        sentCount: 0,
        failedCount: 1,
      };
    }
  }

  public async notifyAllSubscribersOfProductUpdate(params: {
    product: Product;
    changeType: 'created' | 'updated';
    appUrl: string;
    dedupeWindowMs?: number;
  }): Promise<MailDispatchSummary> {
    const activeSubscribers = this.getActiveSubscribers();
    const cfg = getMailProviderConfig();

    if (activeSubscribers.length === 0) {
      return {
        status: 'skipped_no_subscribers',
        provider: cfg.provider,
        recipientCount: 0,
        sentCount: 0,
        failedCount: 0,
      };
    }

    const dedupeMs = params.dedupeWindowMs ?? 30_000;
    const dedupeKey = `${params.product.id}:${params.changeType}:${params.product.price}:${params.product.name}`;
    const now = Date.now();
    const prevAt = this.recentProductDispatchMap.get(dedupeKey);
    if (dedupeMs > 0 && prevAt !== undefined && now - prevAt < dedupeMs) {
      return {
        status: cfg.provider === 'none' ? 'queued_no_provider' : 'sent',
        provider: cfg.provider,
        recipientCount: activeSubscribers.length,
        sentCount: 0,
        failedCount: 0,
      };
    }
    this.recentProductDispatchMap.set(dedupeKey, now);

    if (cfg.provider === 'none') {
      return {
        status: 'queued_no_provider',
        provider: 'none',
        recipientCount: activeSubscribers.length,
        sentCount: 0,
        failedCount: 0,
      };
    }

    let sentCount = 0;
    let failedCount = 0;

    for (const subscriber of activeSubscribers) {
      const unsubscribeUrl = `${params.appUrl.replace(/\/$/, '')}/api/subscriptions/unsubscribe?token=${subscriber.unsubscribeToken}`;
      const payload = buildProductUpdateEmail({
        product: params.product,
        changeType: params.changeType,
        appUrl: params.appUrl,
        unsubscribeUrl,
      });
      try {
        const ok = await this.sendSingleEmail(subscriber.email, payload);
        if (ok) {
          sentCount += 1;
          subscriber.lastNotifiedAt = new Date().toISOString();
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }

    if (sentCount > 0) {
      this.saveToDisk();
    }

    return {
      status: failedCount > 0 ? 'partial_error' : 'sent',
      provider: cfg.provider,
      recipientCount: activeSubscribers.length,
      sentCount,
      failedCount,
    };
  }
}
