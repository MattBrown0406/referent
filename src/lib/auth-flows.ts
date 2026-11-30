// Pure helpers for the self-serve account flows (sign-up, email confirmation,
// password reset). No React Native imports so scripts/self-serve-accounts-test.mjs
// can run this file in plain node.

// app.json "scheme" is referralfit. Supabase Auth → URL Configuration must
// allow-list these exact URLs, and on the web the same two paths on the web
// app's origin (https://app.referralfit.com/auth/recovery, …/auth/confirmed;
// see docs/SELF_SERVE_ACCOUNTS.md).
export const APP_SCHEME = 'referralfit';
export const PASSWORD_RECOVERY_REDIRECT = `${APP_SCHEME}://auth/recovery`;
export const EMAIL_CONFIRM_REDIRECT = `${APP_SCHEME}://auth/confirmed`;

export type AuthLinkPath = 'recovery' | 'confirmed';

// Where an auth email sends the person back: the app's own URL on a phone,
// the page they started on in a browser (webOrigin, e.g.
// https://app.referralfit.com). A web origin is always scheme + host only.
// The web app's address, and the local ones `npm run web` serves on. A page
// on any other origin (a preview deployment) sends people to the web app
// itself: Supabase allows only these, and for any other address it falls
// back to the Site URL with the tokens in it.
export const WEB_APP_ORIGIN = 'https://app.referralfit.com';
const WEB_APP_ORIGINS = [WEB_APP_ORIGIN, 'http://localhost:3222', 'http://127.0.0.1:3222'];

export function authRedirectUrl(path: AuthLinkPath, webOrigin?: string | null): string {
  const origin = webOrigin ? cleanOrigin(webOrigin) : null;
  if (origin) return `${WEB_APP_ORIGINS.includes(origin) ? origin : WEB_APP_ORIGIN}/auth/${path}`;
  return path === 'recovery' ? PASSWORD_RECOVERY_REDIRECT : EMAIL_CONFIRM_REDIRECT;
}

// "https://app.referralfit.com" from an origin; null for anything else
// (another scheme, a path, a trailing slash, "null" from a sandboxed page).
function cleanOrigin(value: string): string | null {
  const match = /^(https?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?)$/i.exec(value.trim());
  return match ? match[1].toLowerCase() : null;
}

// The part of an auth link after its prefix ("auth/recovery#…"): after
// referralfit:// always, after the web app's own origin + "/" only when one
// is given. Any other URL gives null.
function authLinkRest(url: string, webOrigin?: string | null): string | null {
  const lower = url.toLowerCase();
  const scheme = `${APP_SCHEME}://`;
  if (lower.startsWith(scheme)) return url.slice(scheme.length);
  const origin = webOrigin ? cleanOrigin(webOrigin) : null;
  if (origin && lower.startsWith(`${origin}/`)) return url.slice(origin.length + 1);
  return null;
}

export const MIN_PASSWORD_LENGTH = 8;
export const PASSWORD_REQUIREMENTS = `At least ${MIN_PASSWORD_LENGTH} characters.`;

export type AuthMode = 'signIn' | 'signUp' | 'forgot';

export type AuthRedirect =
  | { kind: 'tokens'; type: string; accessToken: string; refreshToken: string }
  | { kind: 'code'; type: string; code: string }
  | { kind: 'error'; code: string; description: string };

// Supabase redirects back to the app with either an implicit-flow fragment
// (#access_token=…&refresh_token=…&type=recovery) or a PKCE query (?code=…).
// Error redirects carry error_code / error_description. Anything that is not
// one of our auth deep links returns null so ordinary URLs are ignored.
export function parseAuthRedirect(url: string | null | undefined, webOrigin?: string | null): AuthRedirect | null {
  if (!url || typeof url !== 'string') return null;
  const hashIndex = url.indexOf('#');
  const queryIndex = url.indexOf('?');
  const fragment = hashIndex >= 0 ? url.slice(hashIndex + 1) : '';
  const query = queryIndex >= 0 ? url.slice(queryIndex + 1, hashIndex >= 0 && hashIndex > queryIndex ? hashIndex : undefined) : '';
  const params = new Map<string, string>();
  for (const part of [query, fragment]) {
    if (!part) continue;
    for (const pair of part.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const key = decodeURIComponent(eq >= 0 ? pair.slice(0, eq) : pair);
      const value = decodeURIComponent((eq >= 0 ? pair.slice(eq + 1) : '').replace(/\+/g, ' '));
      if (key && !params.has(key)) params.set(key, value);
    }
  }
  const type = params.get('type') || '';
  const errorCode = params.get('error_code') || params.get('error');
  if (errorCode) {
    return { kind: 'error', code: errorCode, description: params.get('error_description') || 'The link could not be used.' };
  }
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) {
    return { kind: 'tokens', type, accessToken, refreshToken };
  }
  const code = params.get('code');
  if (code && authLinkRest(url, webOrigin) !== null) {
    return { kind: 'code', type, code };
  }
  return null;
}

// ─── Which auth links this device accepts ───────────────────────────────────
// Any app or web page can open a referralfit:// URL (or link to the web app
// with tokens in it), and a URL carrying tokens would otherwise sign this
// device into whatever account those tokens belong to. Tokens are accepted
// only:
//   - on the two paths Supabase redirects to (auth/recovery, auth/confirmed),
//     after referralfit:// or, in a browser, after the web app's own origin,
//   - when this device itself started that flow (a sign-up or confirmation
//     resend for auth/confirmed, a password reset for auth/recovery) within
//     the last 24 hours. LoginScreen records the start (auth-link-guard.ts).
// Signing a signed-in phone into a different account always asks first (App.tsx).

export type AuthFlowKind = 'signup' | 'recovery';
// Epoch milliseconds each flow was last started on this device.
export type AuthFlowStarts = Partial<Record<AuthFlowKind, number>>;

export const AUTH_FLOW_WINDOW_MS = 24 * 60 * 60 * 1000;

// "referralfit://auth/recovery#…" (or, with webOrigin,
// "https://app.referralfit.com/auth/recovery#…") → 'recovery'. Anything else
// → null.
export function authLinkPath(url: string | null | undefined, webOrigin?: string | null): AuthLinkPath | null {
  if (!url || typeof url !== 'string') return null;
  const rest = authLinkRest(url, webOrigin);
  if (rest === null) return null;
  const end = rest.search(/[?#]/);
  const path = (end >= 0 ? rest.slice(0, end) : rest).replace(/^\/+|\/+$/g, '').toLowerCase();
  if (path === 'auth/recovery') return 'recovery';
  if (path === 'auth/confirmed') return 'confirmed';
  return null;
}

export function authFlowForPath(path: AuthLinkPath): AuthFlowKind {
  return path === 'recovery' ? 'recovery' : 'signup';
}

export type AuthLinkDecision =
  // Not one of our auth links (or nothing usable in it): do nothing at all.
  | { action: 'ignore' }
  // Supabase reported a problem with a link for a flow this device started
  // (expired, already used). The link's own wording is not shown: anyone can
  // put any text in a URL.
  | { action: 'error'; path: AuthLinkPath; code: string }
  // A real auth link, but this device did not start that flow lately.
  | { action: 'not_started'; path: AuthLinkPath; flow: AuthFlowKind }
  | { action: 'accept'; path: AuthLinkPath; flow: AuthFlowKind; redirect: Exclude<AuthRedirect, { kind: 'error' }> };

export function decideAuthLink(
  url: string | null | undefined,
  starts: AuthFlowStarts,
  now = Date.now(),
  webOrigin?: string | null,
): AuthLinkDecision {
  const path = authLinkPath(url, webOrigin);
  if (!path) return { action: 'ignore' };
  const redirect = parseAuthRedirect(url, webOrigin);
  if (!redirect) return { action: 'ignore' };
  const flow = authFlowForPath(path);
  const startedAt = starts[flow];
  const recent = typeof startedAt === 'number' && Number.isFinite(startedAt)
    && now - startedAt >= 0 && now - startedAt <= AUTH_FLOW_WINDOW_MS;
  if (!recent) return { action: 'not_started', path, flow };
  if (redirect.kind === 'error') return { action: 'error', path, code: redirect.code };
  return { action: 'accept', path, flow, redirect };
}

// ─── Finishing a link when the connection drops ─────────────────────────────
// The link reaches the app as iOS wakes it from the background (the person
// was in Mail, then Safari). The first request the app sends then can fail on
// a connection that went stale while it was paused ("The network connection
// was lost") without ever reaching the server, and a retry a moment later
// goes through. The link's tokens are already in hand, so trying again is
// safe: the email link itself was used up when it was opened.
//
// The waits before each retry, and how long retrying may take in all (a
// network that hangs makes each attempt wait out its own deadline).
export const AUTH_LINK_RETRY_DELAYS_MS: readonly number[] = [500, 1500, 3000];
export const AUTH_LINK_RETRY_BUDGET_MS = 20_000;

// Runs `attempt`, then again after each delay while `retryable` says its
// result failed for lack of a connection, until it succeeds, the delays run
// out, the time budget is spent or `keepGoing` says stop. Returns the last
// result. `sleep` and `now` are for tests.
export async function retryWhileOffline<T>(
  attempt: () => Promise<T>,
  retryable: (result: T) => boolean,
  options: {
    delaysMs?: readonly number[];
    budgetMs?: number;
    keepGoing?: () => boolean;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
  } = {},
): Promise<T> {
  const {
    delaysMs = AUTH_LINK_RETRY_DELAYS_MS,
    budgetMs = AUTH_LINK_RETRY_BUDGET_MS,
    keepGoing = () => true,
    sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }),
    now = Date.now,
  } = options;
  const startedAt = now();
  let result = await attempt();
  for (const delay of delaysMs) {
    if (!retryable(result) || !keepGoing() || now() - startedAt + delay > budgetMs) return result;
    await sleep(delay);
    if (!keepGoing()) return result;
    result = await attempt();
  }
  return result;
}

// The account a Supabase access token belongs to (its `sub` claim), read
// without verifying it: only to ask before replacing a signed-in account.
export function jwtSubject(token: string): string | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(decodeBase64Url(payload)) as { sub?: unknown };
    return typeof json.sub === 'string' && json.sub ? json.sub.toLowerCase() : null;
  } catch {
    return null;
  }
}

// The email in a Supabase access token (its `email` claim), unverified: only
// to refuse a link for another account before it replaces any session. The
// server checks the token when the session is set; the app checks the
// account's email again after that.
export function jwtEmail(token: string): string | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(decodeBase64Url(payload)) as { email?: unknown };
    return typeof json.email === 'string' && json.email ? normalizeEmail(json.email) : null;
  } catch {
    return null;
  }
}

// Whether a link's account is one this device started the flow for. No
// recorded email (an older build started it): not checked.
export function linkEmailAllowed(linkEmail: string | null | undefined, startedFor: readonly string[]): boolean {
  if (!startedFor.length) return true;
  return Boolean(linkEmail) && startedFor.includes(normalizeEmail(linkEmail as string));
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Url(input: string): string {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE64_ALPHABET.indexOf(char);
    if (index < 0) throw new Error('Not base64');
    value = ((value << 6) | index) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
    }
  }
  // UTF-8 decode (claims are ASCII in practice; this keeps any other text intact).
  let encoded = '';
  for (const byte of bytes) encoded += `%${byte.toString(16).padStart(2, '0')}`;
  return decodeURIComponent(encoded);
}

export function isRecoveryRedirect(redirect: AuthRedirect | null): boolean {
  return !!redirect && redirect.kind !== 'error' && redirect.type === 'recovery';
}

/**
 * What Create account sends with a sign-up (Supabase user metadata).
 * handle_new_user() makes the workspace from the two names.
 *
 * sample_workspace: 1 asks for the sample workspace (docs/SAMPLE_WORKSPACE.md).
 * The server seeds only a sign-up that carries it, so a build from before
 * the sample workspace (which sends the two names alone) opens to an empty
 * workspace as it always did: it has no "Sample" badge and no "Remove sample
 * data" to show. The marker lives here, in the same bundle as that UI, on
 * the phone and on the web. Do not send it from a build that lacks the UI.
 *
 * The marker decides who is seeded. Who is shown the sample rows afterwards
 * is decided on every request: a client is given them only while it sends
 * the header in supabase.ts (SAMPLE_ROWS_HEADER). So an account seeded here
 * and later opened in an older build has no sample rows there.
 */
export const SAMPLE_WORKSPACE_MARKER = 1;

export type SignUpMetadata = { practice_name: string; display_name: string; sample_workspace: typeof SAMPLE_WORKSPACE_MARKER };

export function signUpMetadata(practiceName: string, displayName: string): SignUpMetadata {
  return { practice_name: practiceName, display_name: displayName, sample_workspace: SAMPLE_WORKSPACE_MARKER };
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isPlausibleEmail(value: string): boolean {
  const email = normalizeEmail(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

// Returns the first problem with a new password, or null when acceptable.
export function passwordProblem(password: string, confirm: string): string | null {
  if (!password) return 'Choose a password.';
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password !== confirm) return 'The passwords do not match.';
  return null;
}

// Map Supabase Auth error messages to plain language. Never includes the
// password or the raw request.
export function friendlyAuthError(message: string | undefined | null, mode: AuthMode): string {
  const raw = (message || '').trim();
  const lower = raw.toLowerCase();
  if (!raw) return 'Something went wrong. Try again.';
  if (lower.includes('invalid login credentials')) {
    return 'Those credentials did not match. Check the email and password, or use “Forgot password?”.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Confirm your email first. Check your inbox for the confirmation link, then sign in.';
  }
  if (lower.includes('already registered') || lower.includes('already been registered') || lower.includes('already exists')) {
    return 'An account with this email already exists. Sign in instead, or use “Forgot password?” to reset it.';
  }
  if (lower.includes('signups not allowed') || lower.includes('signup is disabled') || lower.includes('sign ups are disabled')) {
    return 'New sign-ups are currently turned off. Contact ReferralFit and we will set up your account.';
  }
  if (lower.includes('password') && (lower.includes('weak') || lower.includes('at least') || lower.includes('should contain') || lower.includes('too short'))) {
    return `That password is too weak. ${PASSWORD_REQUIREMENTS}`;
  }
  if (lower.includes('same password') || lower.includes('different from the old password')) {
    return 'Choose a password you have not used for this account before.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests') || lower.includes('over_email_send_rate_limit')) {
    return 'Too many attempts. Wait a few minutes and try again.';
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email') || lower.includes('is invalid')) {
    return 'Enter a valid email address.';
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'The network request failed. Check your connection and try again.';
  }
  if (mode === 'forgot' && lower.includes('not found')) {
    return 'If an account exists for that email, a reset link is on its way.';
  }
  return raw;
}
