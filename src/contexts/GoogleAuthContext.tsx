import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  PRIMARY_ADMIN_EMAIL,
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  googleSignInWithRedirect,
  googleSignOut,
  initAuth,
  isAdminEmail,
} from '../firebase/firebase';
import {
  enrollOrUpdateDevice,
  isEmailAuthorizedForVault,
} from '../services/cmsFirestoreService';
import {
  clearVaultToken,
  fetchVaultStatus,
  getVaultToken,
  lockVaultSession,
  setupVaultPasscode,
  unlockVaultPasscode,
  type VaultAuthActionResponse,
  type VaultStatusResponse,
} from '../services/vaultApiClient';
import { getOrCreatePersistentDeviceId } from '../utils/deviceIdentity';
import { detectDeviceType } from '../utils/protocol';

const CONSENT_STORAGE_KEY = 'sharex.cmsConsent.v1';

function readStoredConsent(): boolean {
  try {
    return localStorage.getItem(CONSENT_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export interface GoogleAuthContextValue {
  isCheckingAuth: boolean;
  user: User | null;
  accessToken: string | null;
  isLoggingIn: boolean;
  authNotice: string | null;
  authErrorCode: string | null;
  unauthorizedHostname: string | null;
  canRetryWithRedirect: boolean;
  isAdmin: boolean;
  isVaultEmailAllowed: boolean;
  cmsSyncConsent: boolean;
  primaryAdminEmail: string;
  vaultStatus: VaultStatusResponse | null;
  vaultUnlocked: boolean;
  loadingVaultStatus: boolean;
  signIn: (opts?: { enableCmsConsent?: boolean }) => Promise<{ user: User; accessToken: string | null } | null>;
  signInWithRedirectFallback: (opts?: { enableCmsConsent?: boolean }) => Promise<void>;
  signOut: () => Promise<void>;
  markTokenExpired: (message?: string) => void;
  setCmsSyncConsent: (enabled: boolean) => Promise<void>;
  syncDevicePresence: (opts?: { deviceName?: string; status?: 'online' | 'offline' }) => Promise<void>;
  refreshVaultStatus: () => Promise<VaultStatusResponse | null>;
  claimVaultPasscode: (passcode: string) => Promise<VaultAuthActionResponse>;
  unlockVault: (passcode: string) => Promise<VaultAuthActionResponse>;
  lockVault: () => Promise<void>;
}

const GoogleAuthContext = createContext<GoogleAuthContextValue | null>(null);

export function GoogleAuthProvider({ children }: { children: React.ReactNode }) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [unauthorizedHostname, setUnauthorizedHostname] = useState<string | null>(null);
  const [canRetryWithRedirect, setCanRetryWithRedirect] = useState(false);
  const [isVaultEmailAllowed, setIsVaultEmailAllowed] = useState(false);
  const [cmsSyncConsent, setCmsSyncConsentState] = useState<boolean>(() => readStoredConsent());

  const [vaultStatus, setVaultStatus] = useState<VaultStatusResponse | null>(null);
  const [vaultUnlocked, setVaultUnlocked] = useState<boolean>(() => Boolean(getVaultToken()));
  const [loadingVaultStatus, setLoadingVaultStatus] = useState(false);

  const isAdmin = useMemo(() => isAdminEmail(user?.email), [user?.email]);

  const syncCurrentDeviceRecord = useCallback(
    async (
      signedInUser: User,
      hasDriveToken: boolean,
      consent: boolean,
      overrides?: { deviceName?: string; status?: 'online' | 'offline' }
    ) => {
      if (!signedInUser.email) return;
      try {
        const deviceId = getOrCreatePersistentDeviceId();
        let savedDeviceName = overrides?.deviceName || 'SHAREX Device';
        if (!overrides?.deviceName) {
          try {
            const raw = localStorage.getItem('sharex.settings.v1');
            if (raw) {
              const parsed = JSON.parse(raw) as { deviceName?: string };
              if (parsed.deviceName) savedDeviceName = parsed.deviceName;
            }
          } catch {
            // ignore
          }
        }
        const isStandalone =
          typeof window !== 'undefined' &&
          (window.matchMedia?.('(display-mode: standalone)').matches ||
            Boolean((navigator as Navigator & { standalone?: boolean }).standalone));

        await enrollOrUpdateDevice({
          user: signedInUser,
          deviceId,
          deviceName: savedDeviceName,
          deviceType: detectDeviceType(),
          platform: typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Web',
          googleDriveConnected: hasDriveToken,
          googlePhotosConnected: hasDriveToken,
          cmsSyncConsent: consent,
          isInstalledPwa: isStandalone,
          status: overrides?.status || 'online',
        });
      } catch {
        // Non-fatal background sync error (structured Firestore error already logged)
      }
    },
    []
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setIsCheckingAuth(false);
        void syncCurrentDeviceRecord(signedInUser, Boolean(token), readStoredConsent(), {
          status: 'online',
        });
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setIsVaultEmailAllowed(false);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [syncCurrentDeviceRecord]);

  useEffect(() => {
    let active = true;
    if (!user) {
      setIsVaultEmailAllowed(false);
      return;
    }
    void isEmailAuthorizedForVault(user).then((allowed) => {
      if (active) setIsVaultEmailAllowed(allowed);
    });
    return () => {
      active = false;
    };
  }, [user]);

  const signIn = useCallback(
    async (opts?: { enableCmsConsent?: boolean }) => {
      setIsLoggingIn(true);
      setAuthNotice(null);
      setAuthErrorCode(null);
      setUnauthorizedHostname(null);
      setCanRetryWithRedirect(false);
      try {
        const result = await googleSignIn();
        setUser(result.user);
        setAccessToken(result.accessToken);
        const nextConsent = typeof opts?.enableCmsConsent === 'boolean' ? opts.enableCmsConsent : cmsSyncConsent;
        if (typeof opts?.enableCmsConsent === 'boolean') {
          setCmsSyncConsentState(opts.enableCmsConsent);
          try {
            localStorage.setItem(CONSENT_STORAGE_KEY, String(opts.enableCmsConsent));
          } catch {
            // ignore
          }
        }
        void syncCurrentDeviceRecord(result.user, Boolean(result.accessToken), nextConsent, {
          status: 'online',
        });
        return result;
      } catch (err) {
        const errCode = (err as { code?: string })?.code || null;
        const host = (err as { hostname?: string })?.hostname || null;
        const retryRedirect = Boolean((err as { canRetryWithRedirect?: boolean })?.canRetryWithRedirect);
        const message =
          err instanceof Error
            ? err.message
            : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.';
        setAuthErrorCode(errCode);
        setUnauthorizedHostname(host);
        setCanRetryWithRedirect(retryRedirect);
        setAuthNotice(message);
        return null;
      } finally {
        setIsLoggingIn(false);
      }
    },
    [cmsSyncConsent, syncCurrentDeviceRecord]
  );

  const signInWithRedirectFallback = useCallback(async (opts?: { enableCmsConsent?: boolean }) => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setAuthErrorCode(null);
    setUnauthorizedHostname(null);
    setCanRetryWithRedirect(false);
    if (typeof opts?.enableCmsConsent === 'boolean') {
      setCmsSyncConsentState(opts.enableCmsConsent);
      try {
        localStorage.setItem(CONSENT_STORAGE_KEY, String(opts.enableCmsConsent));
      } catch {
        // ignore
      }
    }
    try {
      await googleSignInWithRedirect();
    } catch (err) {
      const errCode = (err as { code?: string })?.code || null;
      const host = (err as { hostname?: string })?.hostname || null;
      const message =
        err instanceof Error
          ? err.message
          : 'Full-page Google Sign-In could not be started.';
      setAuthErrorCode(errCode);
      setUnauthorizedHostname(host);
      setAuthNotice(message);
      setIsLoggingIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    if (user) {
      await syncCurrentDeviceRecord(user, false, cmsSyncConsent, { status: 'offline' }).catch(() => {});
    }
    await googleSignOut();
    clearVaultToken();
    setUser(null);
    setAccessToken(null);
    setVaultUnlocked(false);
    setIsVaultEmailAllowed(false);
    setAuthNotice(null);
    setAuthErrorCode(null);
    setUnauthorizedHostname(null);
    setCanRetryWithRedirect(false);
  }, [user, cmsSyncConsent, syncCurrentDeviceRecord]);

  const markTokenExpired = useCallback((message?: string) => {
    clearAccessToken();
    setAccessToken(null);
    setAuthNotice(
      message || 'Your Google Drive access token expired. Sign in again to continue browsing.'
    );
  }, []);

  const setCmsSyncConsent = useCallback(
    async (enabled: boolean) => {
      setCmsSyncConsentState(enabled);
      try {
        localStorage.setItem(CONSENT_STORAGE_KEY, String(enabled));
      } catch {
        // ignore
      }
      if (user) {
        await syncCurrentDeviceRecord(user, Boolean(accessToken), enabled, { status: 'online' });
      }
    },
    [user, accessToken, syncCurrentDeviceRecord]
  );

  const syncDevicePresence = useCallback(
    async (opts?: { deviceName?: string; status?: 'online' | 'offline' }) => {
      if (!user) return;
      await syncCurrentDeviceRecord(user, Boolean(accessToken), cmsSyncConsent, opts);
    },
    [user, accessToken, cmsSyncConsent, syncCurrentDeviceRecord]
  );

  const refreshVaultStatus = useCallback(async () => {
    setLoadingVaultStatus(true);
    try {
      const status = await fetchVaultStatus();
      setVaultStatus(status);
      setVaultUnlocked(status.authenticated);
      return status;
    } catch {
      return null;
    } finally {
      setLoadingVaultStatus(false);
    }
  }, []);

  const claimVaultPasscode = useCallback(async (passcode: string) => {
    const res = await setupVaultPasscode(passcode);
    if (res.ok) {
      setVaultUnlocked(true);
      await refreshVaultStatus();
    }
    return res;
  }, [refreshVaultStatus]);

  const unlockVault = useCallback(async (passcode: string) => {
    const res = await unlockVaultPasscode(passcode);
    if (res.ok) {
      setVaultUnlocked(true);
      await refreshVaultStatus();
    }
    return res;
  }, [refreshVaultStatus]);

  const lockVault = useCallback(async () => {
    await lockVaultSession();
    setVaultUnlocked(false);
    await refreshVaultStatus();
  }, [refreshVaultStatus]);

  const value = useMemo<GoogleAuthContextValue>(
    () => ({
      isCheckingAuth,
      user,
      accessToken,
      isLoggingIn,
      authNotice,
      authErrorCode,
      unauthorizedHostname,
      canRetryWithRedirect,
      isAdmin,
      isVaultEmailAllowed,
      cmsSyncConsent,
      primaryAdminEmail: PRIMARY_ADMIN_EMAIL,
      vaultStatus,
      vaultUnlocked,
      loadingVaultStatus,
      signIn,
      signInWithRedirectFallback,
      signOut,
      markTokenExpired,
      setCmsSyncConsent,
      syncDevicePresence,
      refreshVaultStatus,
      claimVaultPasscode,
      unlockVault,
      lockVault,
    }),
    [
      isCheckingAuth,
      user,
      accessToken,
      isLoggingIn,
      authNotice,
      authErrorCode,
      unauthorizedHostname,
      canRetryWithRedirect,
      isAdmin,
      isVaultEmailAllowed,
      cmsSyncConsent,
      vaultStatus,
      vaultUnlocked,
      loadingVaultStatus,
      signIn,
      signInWithRedirectFallback,
      signOut,
      markTokenExpired,
      setCmsSyncConsent,
      syncDevicePresence,
      refreshVaultStatus,
      claimVaultPasscode,
      unlockVault,
      lockVault,
    ]
  );

  return <GoogleAuthContext.Provider value={value}>{children}</GoogleAuthContext.Provider>;
}

export function useGoogleAuth(): GoogleAuthContextValue {
  const ctx = useContext(GoogleAuthContext);
  if (!ctx) throw new Error('useGoogleAuth must be used inside GoogleAuthProvider');
  return ctx;
}
