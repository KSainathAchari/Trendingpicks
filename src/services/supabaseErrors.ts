export function extractErrorMessage(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  if (typeof err === 'object') {
    const maybe = err as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
      status?: unknown;
    };
    const parts: string[] = [];
    if (typeof maybe.code === 'string' && maybe.code) parts.push(maybe.code);
    if (typeof maybe.status === 'number') parts.push(String(maybe.status));
    if (typeof maybe.message === 'string' && maybe.message) parts.push(maybe.message);
    if (typeof maybe.details === 'string' && maybe.details) parts.push(maybe.details);
    return parts.join(': ');
  }
  return '';
}

export function isMissingSupabaseSchemaError(err: unknown): boolean {
  const msg = extractErrorMessage(err);
  if (!msg) return false;
  return /schema cache|does not exist|PGRST205|42P01|\b404\b/i.test(msg);
}

export function isMissingColumnError(err: unknown, columnName?: string): boolean {
  const msg = extractErrorMessage(err);
  if (!msg) return false;
  const isColErr = /PGRST204|42703|column .* does not exist|could not find the .* column/i.test(
    msg,
  );
  if (!isColErr) return false;
  return columnName ? msg.toLowerCase().includes(columnName.toLowerCase()) : true;
}

export function isSupabasePermissionError(err: unknown): boolean {
  const msg = extractErrorMessage(err);
  if (!msg) return false;
  return /\b42501\b|permission denied|insufficient privilege|\b401\b|invalid api key|no api key|unauthorized|\bjwt\b/i.test(
    msg,
  );
}

export function formatSupabaseAuthError(err: unknown): string {
  const msg = extractErrorMessage(err);
  const lower = msg.toLowerCase();

  if (!msg) {
    return 'Unable to complete authentication request. Please try again.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email address or password. Please verify your credentials and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Your email address has not been confirmed yet. Please check your inbox for the verification link.';
  }
  if (lower.includes('user already registered')) {
    return 'An account with this email address already exists. Sign in instead or reset your password.';
  }
  if (lower.includes('password should be at least')) {
    return 'Password must be at least 6 characters long.';
  }
  if (
    lower.includes('same_password') ||
    lower.includes('new password should be different')
  ) {
    return 'Please choose a new password that is different from your current password.';
  }
  if (
    lower.includes('otp_expired') ||
    lower.includes('expired') ||
    lower.includes('invalid flow state') ||
    lower.includes('already been used') ||
    lower.includes('pkce')
  ) {
    return 'This password reset link is invalid, has expired, or was already used. Please request a new reset link.';
  }
  if (
    lower.includes('auth session missing') ||
    lower.includes('session_not_found') ||
    lower.includes('session from session_id claim')
  ) {
    return 'Your password recovery session is missing or has expired. Please request a new password reset link.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  if (lower.includes('supabase is not configured')) {
    return 'Supabase environment settings are missing. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY first.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Network error while reaching Supabase Authentication. Check your connection and try again.';
  }
  return msg;
}
