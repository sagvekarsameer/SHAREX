import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  classifyFirebaseAuthError,
  extractOAuthAccessToken,
  resolveFirebaseAuthDomain,
} from './authHelpers';

export const PRIMARY_ADMIN_EMAIL = 'sagvekarsameer2025@gmail.com';
export const ADMIN_EMAILS = ['sagvekarsameer2025@gmail.com', 'sagvekarsameer03@gmail.com'] as const;

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
] as const;

const runtimeHostname = typeof window !== 'undefined' ? window.location.hostname : '';
const customAuthDomainOverride =
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_FIREBASE_AUTH_DOMAIN || '';

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  authDomain: resolveFirebaseAuthDomain(
    firebaseConfig.authDomain,
    runtimeHostname,
    customAuthDomainOverride
  ),
};

export const app = initializeApp(resolvedFirebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

/**
 * Builds the GoogleAuthProvider WITHOUT login_hint or forced prompt='select_account'
 * by default so devices already logged into a Google account connect directly without
 * pre-filling a default email or forcing an unnecessary email entry prompt.
 */
function buildGoogleProvider(forceAccountChooser = false): GoogleAuthProvider {
  const googleProvider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    googleProvider.addScope(scope);
  }
  if (forceAccountChooser) {
    googleProvider.setCustomParameters({
      prompt: 'select_account',
    });
  }
  return googleProvider;
}

const directProvider = buildGoogleProvider(false);

// Strict in-memory OAuth access token cache (never persisted to localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let inFlightSignInPromise: Promise<{ user: User; accessToken: string | null }> | null = null;
let redirectResultChecked = false;

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function canUseRedirectSignIn(): boolean {
  return typeof window !== 'undefined' && !isEmbeddedInIframe();
}

async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function initAuth(
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: () => void
): () => void {
  if (!redirectResultChecked && typeof window !== 'undefined') {
    redirectResultChecked = true;
    void getRedirectResult(auth)
      .then((redirectResult) => {
        if (!redirectResult?.user) return;
        const credential = GoogleAuthProvider.credentialFromResult(redirectResult);
        const token = extractOAuthAccessToken(credential);
        if (token) {
          cachedAccessToken = token;
        }
        onAuthSuccess?.(redirectResult.user, cachedAccessToken);
      })
      .catch(() => {
        // Ignore redirect errors when no redirect flow was initiated
      });
  }

  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        onAuthSuccess?.(user, null);
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export class FirebaseSignInError extends Error {
  code: string;
  hostname?: string;
  canRetryWithRedirect: boolean;

  constructor(code: string, message: string, hostname?: string, canRetryWithRedirect = false) {
    super(message);
    this.name = 'FirebaseSignInError';
    this.code = code;
    this.hostname = hostname;
    this.canRetryWithRedirect = canRetryWithRedirect;
  }
}

export async function googleSignIn(options?: {
  forceAccountChooser?: boolean;
}): Promise<{ user: User; accessToken: string | null }> {
  if (inFlightSignInPromise) {
    return inFlightSignInPromise;
  }

  const chosenProvider = options?.forceAccountChooser
    ? buildGoogleProvider(true)
    : directProvider;

  const runSignIn = async (): Promise<{ user: User; accessToken: string | null }> => {
    try {
      isSigningIn = true;
      const result = await signInWithPopup(auth, chosenProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = extractOAuthAccessToken(credential);
      if (token) {
        cachedAccessToken = token;
      }
      return { user: result.user, accessToken: token };
    } catch (err) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'www.sharex.in';
      const classified = classifyFirebaseAuthError(err, {
        hostname: host,
        isEmbedded: isEmbeddedInIframe(),
      });
      throw new FirebaseSignInError(
        classified.code,
        classified.message,
        classified.hostname,
        classified.canRetryWithRedirect
      );
    } finally {
      isSigningIn = false;
      inFlightSignInPromise = null;
    }
  };

  inFlightSignInPromise = runSignIn();
  return inFlightSignInPromise;
}

/**
 * Full-page redirect fallback for standalone mobile PWAs or browsers where popups
 * get blocked/severed on top-level custom domains like www.sharex.in.
 */
export async function googleSignInWithRedirect(options?: {
  forceAccountChooser?: boolean;
}): Promise<void> {
  if (!canUseRedirectSignIn()) {
    throw new FirebaseSignInError(
      'auth/redirect-unsupported-in-iframe',
      'Full-page sign-in requires opening SHAREX in a top-level browser tab.'
    );
  }
  const chosenProvider = options?.forceAccountChooser
    ? buildGoogleProvider(true)
    : directProvider;
  try {
    isSigningIn = true;
    await signInWithRedirect(auth, chosenProvider);
  } catch (err) {
    isSigningIn = false;
    const host = typeof window !== 'undefined' ? window.location.hostname : 'www.sharex.in';
    const classified = classifyFirebaseAuthError(err, {
      hostname: host,
      isEmbedded: false,
    });
    throw new FirebaseSignInError(
      classified.code,
      classified.message,
      classified.hostname,
      false
    );
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}
