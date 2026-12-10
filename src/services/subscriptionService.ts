import type { Product } from '../types/catalog.ts';

export interface SubscribeResponse {
  ok: boolean;
  email?: string;
  alreadySubscribed?: boolean;
  deliveryStatus?:
    | 'sent'
    | 'queued_no_provider'
    | 'partial_error'
    | 'skipped_no_subscribers';
  mailConfigured?: boolean;
  error?: string;
}

export async function subscribeToProductUpdates(
  email: string,
): Promise<SubscribeResponse> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }

  try {
    const res = await fetch('/api/subscriptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail }),
    });
    const data = (await res.json().catch(() => null)) as SubscribeResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? 'Unable to subscribe right now. Please try again.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      error: 'Unable to reach subscription service right now.',
    };
  }
}

export async function notifySubscribersOnProductUpdate(params: {
  product: Product;
  changeType: 'created' | 'updated';
  accessToken?: string;
}): Promise<void> {
  if (!params.product.active || !params.accessToken) {
    return;
  }

  try {
    await fetch('/api/products/notify-update', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        changeType: params.changeType,
        product: params.product,
      }),
    });
  } catch {
    // Non-blocking background dispatch
  }
}
