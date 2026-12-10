import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Product } from '../types/catalog';
import {
  buildProductUpdateEmail,
  buildWelcomeEmail,
  escapeHtml,
  isValidSubscriberEmail,
  normalizeSubscriberEmail,
  resolveSafeStoreFile,
  sanitizeExternalHttpUrl,
  SubscriberNotificationManager,
} from './newsletterMailer';

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tp-newsletter-test-'));
}

const SAMPLE_TEST_PRODUCT: Product = {
  id: 'prod-101',
  name: 'Handloom Cotton Kurti <script>alert(1)</script>',
  slug: 'handloom-cotton-kurti',
  description: 'Breathable pure cotton daily-wear kurti.',
  price: 699,
  originalPrice: 1299,
  image: 'https://example.com/kurti.jpg',
  images: ['https://example.com/kurti.jpg'],
  imageAlt: 'Handloom Cotton Kurti',
  category: 'Women',
  categoryId: 'cat-women',
  affiliateUrl: 'https://www.meesho.com/handloom-kurti/p/12345',
  isSample: false,
  active: true,
  featured: true,
  rating: 4.7,
  reviewCount: 42,
  highlights: ['Pure cotton', 'Festive print'],
  createdAt: '2026-12-04T10:00:00.000Z',
  updatedAt: '2026-12-04',
};

test('normalizeSubscriberEmail and isValidSubscriberEmail validate properly', () => {
  assert.equal(normalizeSubscriberEmail('  User@Example.COM '), 'user@example.com');
  assert.equal(isValidSubscriberEmail('buyer@trendingpicks.in'), true);
  assert.equal(isValidSubscriberEmail(''), false);
  assert.equal(isValidSubscriberEmail('not-an-email'), false);
  assert.equal(isValidSubscriberEmail('missing@tld'), false);
  assert.equal(isValidSubscriberEmail(`${'a'.repeat(250)}@example.com`), false);
});

test('escapeHtml and sanitizeExternalHttpUrl neutralize XSS and unsafe URLs', () => {
  assert.equal(
    escapeHtml('<script>"alert(\'x\')&"</script>'),
    '&lt;script&gt;&quot;alert(&#39;x&#39;)&amp;&quot;&lt;/script&gt;',
  );
  assert.equal(
    sanitizeExternalHttpUrl('javascript:alert(1)', 'https://trendingpicks.app'),
    'https://trendingpicks.app',
  );
  assert.equal(
    sanitizeExternalHttpUrl('data:text/html,<script>', 'https://trendingpicks.app'),
    'https://trendingpicks.app',
  );
  assert.equal(
    sanitizeExternalHttpUrl('/product/kurti', 'https://trendingpicks.app/'),
    'https://trendingpicks.app/product/kurti',
  );
  assert.equal(
    sanitizeExternalHttpUrl('https://www.meesho.com/item/1', 'https://trendingpicks.app'),
    'https://www.meesho.com/item/1',
  );
});

test('resolveSafeStoreFile confines storage path to base directory', () => {
  const baseDir = path.resolve(os.tmpdir(), 'tp-safe-dir');
  const resolved = resolveSafeStoreFile(baseDir, '../subscribers.json');
  assert.equal(resolved, path.join(baseDir, 'subscribers.json'));
});

test('buildWelcomeEmail and buildProductUpdateEmail escape HTML and render links', () => {
  const welcome = buildWelcomeEmail({
    recipientEmail: 'shopper@example.com',
    unsubscribeUrl: 'https://trendingpicks.app/api/subscriptions/unsubscribe?token=abcdef1234567890',
    appUrl: 'https://trendingpicks.app',
    featuredProducts: [SAMPLE_TEST_PRODUCT],
  });
  assert.match(welcome.subject, /Subscribed to Trending Picks/);
  assert.equal(welcome.html.includes('<script>alert(1)</script>'), false);
  assert.match(welcome.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(welcome.html, /Unsubscribe anytime/);

  const update = buildProductUpdateEmail({
    product: { ...SAMPLE_TEST_PRODUCT, affiliateUrl: 'javascript:alert(2)' },
    changeType: 'updated',
    appUrl: 'https://trendingpicks.app',
    unsubscribeUrl: 'https://trendingpicks.app/api/subscriptions/unsubscribe?token=abcdef1234567890',
  });
  assert.match(update.subject, /^Product Updated:/);
  assert.equal(update.html.includes('javascript:alert(2)'), false);
  assert.equal(update.html.includes('<script>alert(1)</script>'), false);
  assert.match(update.html, /https:\/\/trendingpicks\.app\/product\/handloom-cotton-kurti/);
});

test('SubscriberNotificationManager persists, unsubscribes, and dispatches honestly', async () => {
  const dir = createTempDir();
  const prevResend = process.env.RESEND_API_KEY;
  const prevSmtpHost = process.env.SMTP_HOST;
  delete process.env.RESEND_API_KEY;
  delete process.env.SMTP_HOST;

  try {
    const manager = new SubscriberNotificationManager(dir);
    assert.equal(manager.getActiveSubscribers().length, 0);

    const noSubSummary = await manager.notifyAllSubscribersOfProductUpdate({
      product: SAMPLE_TEST_PRODUCT,
      changeType: 'created',
      appUrl: 'https://trendingpicks.app',
    });
    assert.equal(noSubSummary.status, 'skipped_no_subscribers');

    const first = manager.upsertSubscriber('Alice@Example.com');
    assert.equal(first.alreadySubscribed, false);
    assert.equal(first.record.email, 'alice@example.com');
    assert.match(first.record.unsubscribeToken, /^[a-f0-9]{48}$/);

    const duplicate = manager.upsertSubscriber('alice@example.com');
    assert.equal(duplicate.alreadySubscribed, true);
    assert.equal(duplicate.record.id, first.record.id);

    const welcomeSummary = await manager.sendWelcomeEmail({
      subscriber: first.record,
      appUrl: 'https://trendingpicks.app',
      featuredProducts: [SAMPLE_TEST_PRODUCT],
    });
    assert.equal(welcomeSummary.status, 'queued_no_provider');
    assert.equal(welcomeSummary.provider, 'none');

    const updateSummary = await manager.notifyAllSubscribersOfProductUpdate({
      product: SAMPLE_TEST_PRODUCT,
      changeType: 'created',
      appUrl: 'https://trendingpicks.app',
    });
    assert.equal(updateSummary.status, 'queued_no_provider');
    assert.equal(updateSummary.recipientCount, 1);

    // Reload from disk to verify persistence
    const reloaded = new SubscriberNotificationManager(dir);
    assert.equal(reloaded.getActiveSubscribers().length, 1);

    assert.equal(reloaded.unsubscribeByToken('invalid-token').ok, false);
    const unsub = reloaded.unsubscribeByToken(first.record.unsubscribeToken);
    assert.equal(unsub.ok, true);
    assert.equal(unsub.email, 'alice@example.com');
    assert.equal(reloaded.getActiveSubscribers().length, 0);

    // Token cannot be reused once unsubscribed
    assert.equal(reloaded.unsubscribeByToken(first.record.unsubscribeToken).ok, false);

    // Re-subscribing reactivates existing subscriber
    const reactivated = reloaded.upsertSubscriber('alice@example.com');
    assert.equal(reactivated.alreadySubscribed, false);
    assert.equal(reloaded.getActiveSubscribers().length, 1);
  } finally {
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
    if (prevSmtpHost !== undefined) process.env.SMTP_HOST = prevSmtpHost;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
