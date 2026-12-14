/**
 * Graceful, non-blocking Google Identity Services (GIS) helper for:
 * 1. Automatic silent sign-in via FedCM / One Tap (`auto_select: true`) when a device
 *    is already signed into a Google account — zero email selector prompt and zero
 *    firebaseapp.com popup URL.
 * 2. Silent in-memory OAuth access token hydration (`prompt: ''`) for already-signed-in
 *    users so Drive/Photos sync seamlessly without forcing a popup.
 *
 * Strictly in-memory: never writes tokens to localStorage or sessionStorage.
 */

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GisCredentialResponse {
  credential?: string;
}

interface GisTokenResponse {
  access_token?: string;
  error?: string;
}

interface GisNamespace {
  accounts?: {
    id?: {
      initialize: (config: {
        client_id: string;
        callback: (response: GisCredentialResponse) => void;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
        use_fedcm_for_prompt?: boolean;
        itp_support?: boolean;
      }) => void;
      prompt: () => void;
      cancel: () => void;
      disableAutoSelect: () => void;
    };
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        hint?: string;
        prompt?: string;
        callback: (response: GisTokenResponse) => void;
        error_callback?: () => void;
      }) => {
        requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
      };
    };
  };
}

function getGis(): GisNamespace | null {
  if (typeof window === 'undefined') return null;
  const g = (window as unknown as { google?: GisNamespace }).google;
  return g ?? null;
}

let gisScriptPromise: Promise<boolean> | null = null;

export function loadGisScript(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (getGis()?.accounts?.id) {
    return Promise.resolve(true);
  }
  if (gisScriptPromise) {
    return gisScriptPromise;
  }

  gisScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_SRC}"]`
    );
    if (existing) {
      if (getGis()?.accounts?.id) {
        resolve(true);
        return;
      }
      existing.addEventListener('load', () => resolve(Boolean(getGis()?.accounts?.id)), {
        once: true,
      });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(getGis()?.accounts?.id));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

let gisPromptTriggered = false;

/**
 * Triggers browser-native silent auto-select sign-in (FedCM / One Tap) once per session
 * when no Firebase user is currently active. Fails silently if blocked or unavailable.
 */
export async function triggerSilentGoogleAutoConnect(
  clientId: string,
  onIdToken: (idToken: string) => void | Promise<void>
): Promise<void> {
  if (gisPromptTriggered || !clientId) return;
  gisPromptTriggered = true;

  const loaded = await loadGisScript();
  const idApi = loaded ? getGis()?.accounts?.id : undefined;
  if (!idApi) return;

  try {
    idApi.initialize({
      client_id: clientId,
      auto_select: true,
      cancel_on_tap_outside: true,
      use_fedcm_for_prompt: true,
      itp_support: true,
      callback: (response) => {
        if (response?.credential) {
          void onIdToken(response.credential);
        }
      },
    });
    idApi.prompt();
  } catch {
    // Gracefully ignore if FedCM/One Tap is suppressed by browser settings
  }
}

/**
 * Silently requests a fresh in-memory OAuth access token for an ALREADY signed-in user
 * (`prompt: ''` never opens a selector or forces an interactive login).
 */
export async function requestSilentOAuthAccessToken(
  clientId: string,
  scopes: readonly string[],
  signedInEmail: string
): Promise<string | null> {
  if (!clientId || !signedInEmail) return null;
  const loaded = await loadGisScript();
  const oauth2 = loaded ? getGis()?.accounts?.oauth2 : undefined;
  if (!oauth2) return null;

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (token: string | null) => {
      if (settled) return;
      settled = true;
      resolve(token);
    };

    const timer = window.setTimeout(() => finish(null), 5000);

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: clientId,
        scope: scopes.join(' '),
        hint: signedInEmail,
        prompt: '',
        callback: (res) => {
          window.clearTimeout(timer);
          if (res?.access_token && !res.error) {
            finish(res.access_token);
          } else {
            finish(null);
          }
        },
        error_callback: () => {
          window.clearTimeout(timer);
          finish(null);
        },
      });
      tokenClient.requestAccessToken({ prompt: '', hint: signedInEmail });
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}

/**
 * Disables automatic GIS sign-in after the user explicitly clicks Sign out.
 */
export function disableSilentGoogleAutoConnect(): void {
  try {
    getGis()?.accounts?.id?.disableAutoSelect();
    getGis()?.accounts?.id?.cancel();
  } catch {
    // ignore
  }
}
