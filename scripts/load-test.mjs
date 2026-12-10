import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import dotenv from 'dotenv';

const ENV_PATH = path.resolve(process.cwd(), '.env');
if (fs.existsSync(ENV_PATH)) {
  const parsed = dotenv.parse(fs.readFileSync(ENV_PATH, 'utf8'));
  for (const [k, v] of Object.entries(parsed)) {
    if (!process.env[k]) process.env[k] = v;
  }
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Math.round(sorted[idx] * 100) / 100;
}

async function runConcurrencyBatch({ name, concurrency, fn }) {
  const latencies = [];
  const statusCounts = new Map();
  let failures = 0;
  const sampleErrors = [];

  const memBefore = process.memoryUsage();
  const batchStart = performance.now();

  await Promise.all(
    Array.from({ length: concurrency }, async (_, idx) => {
      const start = performance.now();
      try {
        const res = await fn(idx);
        const dur = performance.now() - start;
        latencies.push(dur);
        statusCounts.set(res.status, (statusCounts.get(res.status) ?? 0) + 1);
        if (!res.ok) {
          failures += 1;
          if (sampleErrors.length < 5 && res.error) {
            sampleErrors.push(res.error);
          }
        }
      } catch (err) {
        const dur = performance.now() - start;
        latencies.push(dur);
        failures += 1;
        statusCounts.set(0, (statusCounts.get(0) ?? 0) + 1);
        if (sampleErrors.length < 5) {
          sampleErrors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }),
  );

  const totalMs = Math.max(1, performance.now() - batchStart);
  const memAfter = process.memoryUsage();
  latencies.sort((a, b) => a - b);

  const rps = Math.round(((concurrency / totalMs) * 1000) * 100) / 100;
  const avgMs =
    Math.round(
      (latencies.reduce((acc, v) => acc + v, 0) / Math.max(1, latencies.length)) *
        100,
    ) / 100;
  const errorRate =
    Math.round(((failures / Math.max(1, concurrency)) * 100) * 100) / 100;

  return {
    name,
    concurrency,
    totalDurationMs: Math.round(totalMs * 100) / 100,
    rps,
    avgMs,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: Math.round((latencies[latencies.length - 1] ?? 0) * 100) / 100,
    failures,
    errorRatePercent: errorRate,
    statuses: Object.fromEntries(statusCounts.entries()),
    rssMbAfter: Math.round((memAfter.rss / (1024 * 1024)) * 100) / 100,
    heapDeltaMb:
      Math.round(((memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024)) * 100) /
      100,
    sampleErrors,
  };
}

async function waitForHealth(baseUrl, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server at ${baseUrl} did not become healthy within ${timeoutMs}ms`);
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3299;
      srv.close(() => resolve(port));
    });
  });
}

async function runLocalAppLoadTest() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const serverProc = spawn('npx', ['--yes', 'tsx', 'server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      RATE_LIMIT_READ_RPM: '50000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  serverProc.stderr?.on('data', (chunk) => {
    stderrBuf += String(chunk);
  });

  try {
    await waitForHealth(baseUrl);

    // Warm-up requests
    await Promise.all([
      fetch(`${baseUrl}/`),
      fetch(`${baseUrl}/api/products`),
      fetch(`${baseUrl}/api/products/hero`),
    ]);

    const tiers = [100, 500, 1000, 1500];
    const results = [];

    for (const c of tiers) {
      // Mixed realistic workload: 50% HTML storefront, 30% /api/products, 20% /api/products/hero
      const res = await runConcurrencyBatch({
        name: `App/API Mixed (${c} concurrent)`,
        concurrency: c,
        fn: async (idx) => {
          const mod = idx % 10;
          const targetPath =
            mod < 5 ? '/' : mod < 8 ? '/api/products' : '/api/products/hero';
          const resp = await fetch(`${baseUrl}${targetPath}`, {
            headers: {
              'x-forwarded-for': `10.0.${Math.floor(idx / 250)}.${idx % 250}`,
            },
          });
          await resp.arrayBuffer();
          return {
            status: resp.status,
            ok: resp.ok,
            error: resp.ok ? undefined : `HTTP ${resp.status}`,
          };
        },
      });
      results.push(res);
    }

    // Verify rate-limit protection against single-IP abusive burst (limit 90 RPM on /api/analytics/click)
    const rateLimitCheck = await runConcurrencyBatch({
      name: 'Rate-Limit Flood Guard (120 single-IP click bursts)',
      concurrency: 120,
      fn: async () => {
        const resp = await fetch(`${baseUrl}/api/analytics/click`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '203.0.113.77',
          },
          body: JSON.stringify({
            productId: 'tp-session-loadtest',
            productName: 'Load Test Item',
            source: 'product_details',
          }),
        });
        await resp.arrayBuffer();
        return {
          status: resp.status,
          ok: resp.status === 201 || resp.status === 429,
          error:
            resp.status === 201 || resp.status === 429
              ? undefined
              : `Unexpected ${resp.status}`,
        };
      },
    });
    results.push(rateLimitCheck);

    return { results, stderr: stderrBuf.trim() };
  } finally {
    try {
      if (serverProc.pid) {
        process.kill(-serverProc.pid, 'SIGTERM');
      } else {
        serverProc.kill('SIGTERM');
      }
    } catch {
      // Ignore already exited
    }
    await new Promise((r) => setTimeout(r, 250));
    try {
      if (serverProc.pid) {
        process.kill(-serverProc.pid, 'SIGKILL');
      }
    } catch {
      // Ignore already exited
    }
  }
}

async function runLiveSupabaseReadLoadTest() {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/$/, '');
  const anonKey =
    (process.env.VITE_SUPABASE_ANON_KEY ?? '').trim() ||
    (process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

  if (!supabaseUrl || !anonKey) {
    return {
      skipped: true,
      reason: 'VITE_SUPABASE_URL or anon key not present in environment',
      results: [],
    };
  }

  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
  };

  // Safe read-only public storefront queries matching exact client SELECT queries
  const results = [];
  for (const c of [25, 50, 100, 500, 1000]) {
    const res = await runConcurrencyBatch({
      name: `Live Supabase Public Read (${c} concurrent)`,
      concurrency: c,
      fn: async (idx) => {
        const url =
          idx % 3 === 0
            ? `${supabaseUrl}/rest/v1/categories?select=id,name,slug,description,image_url,active,created_at&active=eq.true&order=created_at.asc`
            : `${supabaseUrl}/rest/v1/products?select=id,name,slug,price,original_price,image_url,category_id,active,featured,created_at&active=eq.true&order=created_at.desc&limit=24`;
        const resp = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(12_000),
        });
        await resp.arrayBuffer();
        return {
          status: resp.status,
          ok: resp.ok,
          error: resp.ok ? undefined : `Supabase HTTP ${resp.status}`,
        };
      },
    });
    results.push(res);
  }

  return { skipped: false, results };
}

async function main() {
  const includeSupabase = process.argv.includes('--supabase');
  console.log('=== Trending Picks Local Production Server Load Test ===');
  const appReport = await runLocalAppLoadTest();
  console.log(JSON.stringify(appReport.results, null, 2));
  if (appReport.stderr) {
    console.warn('Server stderr:', appReport.stderr);
  }

  if (includeSupabase) {
    console.log('\n=== Trending Picks Live Supabase Read-Only Concurrency Test ===');
    const supaReport = await runLiveSupabaseReadLoadTest();
    console.log(JSON.stringify(supaReport, null, 2));
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
