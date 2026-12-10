import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DELETED_LEGACY_PROJECT_REFS = new Set(['lolaqjjckycrofrrclau']);

function readViteEnv(): Record<string, string | undefined> {
  try {
    return ((import.meta as { env?: Record<string, string | undefined> }).env ?? {}) as Record<
      string,
      string | undefined
    >;
  } catch {
    return {};
  }
}

export function isValidSupabaseUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const validScheme =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'));
    if (!validScheme) return false;
    const projectRef = parsed.hostname.split('.')[0]?.toLowerCase() ?? '';
    return !DELETED_LEGACY_PROJECT_REFS.has(projectRef);
  } catch {
    return false;
  }
}

export function evaluateSupabaseConfig(
  envRecord: Record<string, string | undefined>,
): {
  configured: boolean;
  hasUrl: boolean;
  hasPublicKey: boolean;
  url: string;
  publicKey: string;
} {
  const url = (envRecord.VITE_SUPABASE_URL ?? '').trim();
  const publicKey =
    envRecord.VITE_SUPABASE_ANON_KEY?.trim() ||
    envRecord.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    '';
  const hasUrl = isValidSupabaseUrl(url);
  const hasPublicKey = publicKey.length > 0;
  return {
    configured: hasUrl && hasPublicKey,
    hasUrl,
    hasPublicKey,
    url,
    publicKey,
  };
}

function createSafeAuthStorage(): {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
} {
  const memoryStorage = new Map<string, string>();
  return {
    getItem: (key: string) => {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          return window.localStorage.getItem(key);
        }
      } catch {
        // Fallback for restricted iframe storage contexts
      }
      return memoryStorage.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      memoryStorage.set(key, value);
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(key, value);
        }
      } catch {
        // Fallback for restricted iframe storage contexts
      }
    },
    removeItem: (key: string) => {
      memoryStorage.delete(key);
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem(key);
        }
      } catch {
        // Fallback for restricted iframe storage contexts
      }
    },
  };
}

const config = evaluateSupabaseConfig(readViteEnv());

export const supabase: SupabaseClient | null = config.configured
  ? createClient(config.url, config.publicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: createSafeAuthStorage(),
      },
    })
  : null;

let passwordRecoveryDetected = false;

if (supabase) {
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      passwordRecoveryDetected = true;
    } else if (event === 'SIGNED_OUT') {
      passwordRecoveryDetected = false;
    }
  });
}

export function hasDetectedPasswordRecovery(): boolean {
  return passwordRecoveryDetected;
}

export function clearDetectedPasswordRecovery(): void {
  passwordRecoveryDetected = false;
}

export function isSupabaseConfigured(): boolean {
  return supabase !== null;
}

export function requireSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Authentication and database backend setup required. Connect your new Supabase project in environment settings before signing in.',
    );
  }
  return supabase;
}

export function getSupabaseConfigStatus(): {
  configured: boolean;
  hasUrl: boolean;
  hasPublicKey: boolean;
} {
  return {
    configured: config.configured,
    hasUrl: config.hasUrl,
    hasPublicKey: config.hasPublicKey,
  };
}
