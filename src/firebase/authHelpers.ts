export interface ClassifiedAuthError {
  code: string;
  message: string;
  hostname?: string;
  canRetryWithRedirect: boolean;
}

export interface AuthErrorContext {
  hostname?: string;
  isEmbedded?: boolean;
}

const CUSTOM_AUTH_PROXY_HOSTS = new Set<string>(['www.sharex.in', 'sharex.in']);

const POPUP_REDIRECT_FALLBACK_CODES = new Set<string>([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
]);

function normalizeHost(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
}

/**
 * Uses the branded custom domain (www.sharex.in / sharex.in) as Firebase authDomain
 * when running on production custom domains (backed by vercel.json /__/auth/* proxy),
 * hiding the internal firebaseapp.com domain from the Google Sign-In flow.
 * Keeps the default authDomain on localhost and preview hosts so dev/preview still work.
 */
export function resolveFirebaseAuthDomain(
  defaultAuthDomain: string,
  hostname?: string | null,
  customOverride?: string | null
): string {
  const overrideHost = normalizeHost(customOverride);
  if (overrideHost) {
    return overrideHost;
  }
  const currentHost = normalizeHost(hostname);
  if (CUSTOM_AUTH_PROXY_HOSTS.has(currentHost)) {
    return currentHost;
  }
  return defaultAuthDomain;
}

/**
 * Redirect sign-in must ONLY be offered on top-level windows (e.g. www.sharex.in or
 * installed mobile PWA). Google blocks full-page auth redirects inside cross-origin iframes.
 */
export function shouldOfferRedirectFallback(code: string, isEmbedded: boolean): boolean {
  if (isEmbedded) return false;
  return POPUP_REDIRECT_FALLBACK_CODES.has(code);
}

/**
 * Extracts an OAuth access token without throwing when a user grants sign-in
 * without optional Drive scopes.
 */
export function extractOAuthAccessToken(
  credential: { accessToken?: string | null } | null | undefined
): string | null {
  const token = credential?.accessToken;
  if (typeof token !== 'string') return null;
  const trimmed = token.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Maps authentication error codes into clean, SHAREX-branded user guidance
 * without exposing internal Firebase URLs, project IDs, or console links.
 */
export function classifyFirebaseAuthError(
  err: unknown,
  context: AuthErrorContext = {}
): ClassifiedAuthError {
  const rawCode =
    typeof (err as { code?: unknown })?.code === 'string'
      ? ((err as { code: string }).code || '').trim()
      : 'auth/unknown';
  const code = rawCode || 'auth/unknown';
  const host = (context.hostname || 'www.sharex.in').trim() || 'www.sharex.in';
  const isEmbedded = Boolean(context.isEmbedded);
  const canRetryWithRedirect = shouldOfferRedirectFallback(code, isEmbedded);

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      hostname: host,
      canRetryWithRedirect: false,
      message: `Google Sign-In is not enabled on "${host}" yet. Open SHAREX on www.sharex.in or try again shortly.`,
    };
  }

  if (code === 'auth/popup-blocked') {
    return {
      code,
      canRetryWithRedirect,
      message: canRetryWithRedirect
        ? 'Google Sign-In pop-up was blocked by your browser. Allow pop-ups or use Full-Page Sign-In.'
        : 'Google Sign-In pop-up was blocked by your browser. Please allow pop-ups for this site and try again.',
    };
  }

  if (code === 'auth/popup-closed-by-user') {
    return {
      code,
      canRetryWithRedirect,
      message: canRetryWithRedirect
        ? 'Sign-in window closed before finishing. Please try again or use Full-Page Sign-In.'
        : 'Sign-in window closed before completing sign-in. Please allow pop-ups and try again.',
    };
  }

  if (code === 'auth/cancelled-popup-request') {
    return {
      code,
      canRetryWithRedirect: false,
      message: 'A Google Sign-In window is already open. Please click Sign in once.',
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      canRetryWithRedirect: false,
      message: 'Google Sign-In is temporarily unavailable. Please try again shortly.',
    };
  }

  if (code === 'auth/network-request-failed') {
    return {
      code,
      canRetryWithRedirect: false,
      message: 'Network error while connecting to Google Sign-In. Check your connection and try again.',
    };
  }

  return {
    code,
    canRetryWithRedirect,
    message: 'Google Sign-In could not be completed. Please try again.',
  };
}
