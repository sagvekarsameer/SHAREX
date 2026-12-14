import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithCredential,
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
  shouldAttemptGisAutoConnect,
} from './authHelpers';
import {
  disableSilentGoogleAutoConnect,
  requestSilentOAuthAccessToken,
  triggerSilentGoogleAutoConnect,
} from './gisAutoConnect';

export const ADMIN_EMAILS = ['sagvekarsameer2025@gmail.com', 'sagvekarsameer03@gmail.com'] as const;

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
] as const;

const runtimeHostname = typeof window !== 'undefined' ? window.location.hostname : '';
const envVars = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
const customAuthDomainOverride = envVars?.VITE_FIREBASE_AUTH_DOMAIN || '';
const forceEnableGisAutoConnect = envVars?.VITE_ENABLE_GIS_AUTOCONNECT === 'true';
const oauthClientId =
  (firebaseConfig as { oAuthClientId?: string }).oAuthClientId?.trim() || '';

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

// Persist authenticated sessions across reloads, tab closes, and installed PWA launches
const persistenceReady: Promise<void> =
  typeof window !== 'undefined'
    ? setPersistence(auth, browserLocalPersistence).catch(() => {
        // Fallback silently to default persistence if storage is restricted
      })
    : Promise.resolve();

/**
 * Direct GoogleAuthProvider with ZERO login_hint and ZERO prompt='select_account'
 * so browsers/devices already signed into a Google account connect directly without
 * pre-filling an email or forcing an email selector screen.
 */
const directProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  directProvider.addScope(scope);
}

// Strict in-memory OAuth access token cache (never persisted to localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let inFlightSignInPromise: Promise<{ user: User; accessToken: string | null }> | null = null;
let redirectResultChecked = false;
let hasSignedOutManually = false;
let silentTokenAttemptedForUid: string | null = null;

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

function canRunSilentGis(): boolean {
  if (typeof window === 'undefined') return false;
  return shouldAttemptGisAutoConnect({
    hostname: window.location.hostname,
    isEmbedded: isEmbeddedInIframe(),
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    hasOAuthClientId: Boolean(oauthClientId),
    hasSignedOutManually,
    forceEnable: forceEnableGisAutoConnect,
  });
}

export function initAuth(
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: () => void
): () => void {
  if (!redirectResultChecked && typeof window !== 'undefined') {
    redirectResultChecked = true;
    void persistenceReady
      .then(() => getRedirectResult(auth))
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

        // Silently hydrate in-memory Drive/Photos access token for returning sessions
        // without opening a popup or email selector prompt.
        if (user.email && silentTokenAttemptedForUid !== user.uid && canRunSilentGis()) {
          silentTokenAttemptedForUid = user.uid;
          void requestSilentOAuthAccessToken(oauthClientId, SCOPES, user.email).then((token) => {
            if (token && auth.currentUser?.uid === user.uid) {
              cachedAccessToken = token;
              onAuthSuccess?.(user, cachedAccessToken);
            }
          });
        }
      }
    } else {
      cachedAccessToken = null;
      silentTokenAttemptedForUid = null;
      onAuthFailure?.();

      // Automatically connect active device Google account via browser-native FedCM / One Tap
      // with zero email selector prompt and zero firebaseapp.com popup URL.
      if (!isSigningIn && canRunSilentGis()) {
        void triggerSilentGoogleAutoConnect(oauthClientId, async (idToken) => {
          if (auth.currentUser || isSigningIn || hasSignedOutManually) return;
          try {
            isSigningIn = true;
            await persistenceReady;
            const credential = GoogleAuthProvider.credential(idToken);
            const result = await signInWithCredential(auth, credential);
            let token: string | null = null;
            if (result.user.email) {
              token = await requestSilentOAuthAccessToken(
                oauthClientId,
                SCOPES,
                result.user.email
              );
              if (token) {
                cachedAccessToken = token;
              }
            }
            onAuthSuccess?.(result.user, cachedAccessToken);
          } catch {
            // Silent auto-connect failure never disrupts regular UI
          } finally {
            isSigningIn = false;
          }
        });
      }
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

export async function googleSignIn(): Promise<{ user: User; accessToken: string | null }> {
  if (inFlightSignInPromise) {
    return inFlightSignInPromise;
  }

  hasSignedOutManually = false;

  const runSignIn = async (): Promise<{ user: User; accessToken: string | null }> => {
    try {
      isSigningIn = true;
      await persistenceReady;
      const result = await signInWithPopup(auth, directProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = extractOAuthAccessToken(credential);
      if (token) {
        cachedAccessToken = token;
      }
      return { user: result.user, accessToken: token };
    } catch (err) {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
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
 * get blocked/severed on top-level custom domains.
 */
export async function googleSignInWithRedirect(): Promise<void> {
  if (!canUseRedirectSignIn()) {
    throw new FirebaseSignInError(
      'auth/redirect-unsupported-in-iframe',
      'Full-page sign-in requires opening SHAREX in a top-level browser tab.'
    );
  }
  hasSignedOutManually = false;
  try {
    isSigningIn = true;
    await persistenceReady;
    await signInWithRedirect(auth, directProvider);
  } catch (err) {
    isSigningIn = false;
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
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
  hasSignedOutManually = true;
  cachedAccessToken = null;
  silentTokenAttemptedForUid = null;
  disableSilentGoogleAutoConnect();
  await auth.signOut();
}
