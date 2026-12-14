import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  PRIMARY_ADMIN_EMAIL,
  clearAccessToken,
  getAccessToken,
  googleSignIn,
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
  isAdmin: boolean;
  isVaultEmailAllowed: boolean;
  cmsSyncConsent: boolean;
  primaryAdminEmail: string;
  vaultStatus: VaultStatusResponse | null;
  vaultUnlocked: boolean;
  loadingVaultStatus: boolean;
  signIn: (opts?: { enableCmsConsent?: boolean }) => Promise<{ user: User; accessToken: string } | null>;
  signOut: () => Promise<void>;
  markTokenExpired: (message?: string) => void;
  setCmsSyncConsent: (enabled: boolean) => Promise<void>;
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
  const [isVaultEmailAllowed, setIsVaultEmailAllowed] = useState(false);
  const [cmsSyncConsent, setCmsSyncConsentState] = useState<boolean>(() => readStoredConsent());

  const [vaultStatus, setVaultStatus] = useState<VaultStatusResponse | null>(null);
  const [vaultUnlocked, setVaultUnlocked] = useState<boolean>(() => Boolean(getVaultToken()));
  const [loadingVaultStatus, setLoadingVaultStatus] = useState(false);

  const isAdmin = useMemo(() => isAdminEmail(user?.email), [user?.email]);

  const syncCurrentDeviceRecord = useCallback(
    async (signedInUser: User, hasDriveToken: boolean, consent: boolean) => {
      if (!signedInUser.email) return;
      try {
        const deviceId = getOrCreatePersistentDeviceId();
        let savedDeviceName = 'SHAREX Device';
        try {
          const raw = localStorage.getItem('sharex.settings.v1');
          if (raw) {
            const parsed = JSON.parse(raw) as { deviceName?: string };
            if (parsed.deviceName) savedDeviceName = parsed.deviceName;
          }
        } catch {
          // ignore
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
          status: 'online',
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
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setIsVaultEmailAllowed(false);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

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
        void syncCurrentDeviceRecord(result.user, true, nextConsent);
        return result;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.';
        setAuthNotice(message);
        return null;
      } finally {
        setIsLoggingIn(false);
      }
    },
    [cmsSyncConsent, syncCurrentDeviceRecord]
  );

  const signOut = useCallback(async () => {
    await googleSignOut();
    clearVaultToken();
    setUser(null);
    setAccessToken(null);
    setVaultUnlocked(false);
    setIsVaultEmailAllowed(false);
    setAuthNotice(null);
  }, []);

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
        await syncCurrentDeviceRecord(user, Boolean(accessToken), enabled);
      }
    },
    [user, accessToken, syncCurrentDeviceRecord]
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
      isAdmin,
      isVaultEmailAllowed,
      cmsSyncConsent,
      primaryAdminEmail: PRIMARY_ADMIN_EMAIL,
      vaultStatus,
      vaultUnlocked,
      loadingVaultStatus,
      signIn,
      signOut,
      markTokenExpired,
      setCmsSyncConsent,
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
      isAdmin,
      isVaultEmailAllowed,
      cmsSyncConsent,
      vaultStatus,
      vaultUnlocked,
      loadingVaultStatus,
      signIn,
      signOut,
      markTokenExpired,
      setCmsSyncConsent,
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
