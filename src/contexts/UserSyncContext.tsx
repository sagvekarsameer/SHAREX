import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { useGoogleAuth } from './GoogleAuthContext';
import { useAppDispatch, useAppSelector } from '../store';
import {
  SETTINGS_STORAGE_KEY,
  mergeSettings,
  setTrustedDevices,
} from '../store/settingsSlice';
import { saveTrustedDevices } from '../utils/deviceIdentity';
import {
  type SyncedTransferSummary,
  computeSyncSignature,
  extractBehavioralSettings,
  loadLocalSyncMeta,
  loadRecentTransferHistory,
  mergeSettingsWithCloud,
  mergeTransferHistory,
  mergeTrustedDevices,
  sanitizeTransferSummary,
  saveLocalSyncMeta,
  saveRecentTransferHistory,
} from '../utils/userCloudSync';
import {
  loadUserSyncProfile,
  saveUserSyncProfile,
  subscribeUserSyncProfile,
} from '../services/userSyncFirestoreService';

export type CloudSyncState = 'local-only' | 'syncing' | 'synced' | 'error';

export interface UserSyncContextValue {
  syncState: CloudSyncState;
  lastSyncedAt: number | null;
  recentHistory: SyncedTransferSummary[];
  syncError: string | null;
  syncNow: (opts?: { silent?: boolean }) => Promise<void>;
  clearRecentHistory: () => Promise<void>;
}

const UserSyncContext = createContext<UserSyncContextValue | null>(null);

export function UserSyncProvider({ children }: { children: React.ReactNode }) {
  const dispatch = useAppDispatch();
  const { user, isCheckingAuth } = useGoogleAuth();
  const settings = useAppSelector((s) => s.settings.settings);
  const trustedDevices = useAppSelector((s) => s.settings.trustedDevices);
  const transfers = useAppSelector((s) => s.transfers.items);

  const [recentHistory, setRecentHistory] = useState<SyncedTransferSummary[]>(() =>
    loadRecentTransferHistory()
  );
  const [syncState, setSyncState] = useState<CloudSyncState>('local-only');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(
    () => loadLocalSyncMeta().lastSyncedAt
  );
  const [syncError, setSyncError] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  const trustedRef = useRef(trustedDevices);
  const historyRef = useRef(recentHistory);
  const lastCloudSigRef = useRef<string | null>(null);
  const hydratedUidRef = useRef<string | null>(null);
  const applyingCloudRef = useRef(false);
  const clientUpdatedAtRef = useRef<number>(loadLocalSyncMeta().clientUpdatedAt);
  const prevLocalSigRef = useRef<string>(
    computeSyncSignature({
      settings: extractBehavioralSettings(settings),
      trustedDevices,
      recentTransfers: recentHistory,
    })
  );

  settingsRef.current = settings;
  trustedRef.current = trustedDevices;
  historyRef.current = recentHistory;

  // Persist completed/terminal transfers metadata into localStorage history automatically
  useEffect(() => {
    const terminal = transfers.filter((tx) =>
      ['completed', 'failed', 'cancelled', 'declined'].includes(tx.status)
    );
    if (terminal.length === 0) return;

    const summaries = terminal.map(sanitizeTransferSummary);
    setRecentHistory((prev) => {
      const merged = mergeTransferHistory(prev, summaries);
      const prevKey = prev.map((x) => `${x.id}:${x.status}`).join('|');
      const nextKey = merged.map((x) => `${x.id}:${x.status}`).join('|');
      if (prevKey === nextKey) return prev;
      saveRecentTransferHistory(merged);
      return merged;
    });
  }, [transfers]);

  // Track local edits timestamp in localStorage
  const currentLocalSig = useMemo(
    () =>
      computeSyncSignature({
        settings: extractBehavioralSettings(settings),
        trustedDevices,
        recentTransfers: recentHistory,
      }),
    [settings, trustedDevices, recentHistory]
  );

  useEffect(() => {
    if (currentLocalSig !== prevLocalSigRef.current) {
      prevLocalSigRef.current = currentLocalSig;
      if (!applyingCloudRef.current) {
        const now = Date.now();
        clientUpdatedAtRef.current = now;
        const meta = loadLocalSyncMeta();
        saveLocalSyncMeta({
          ...meta,
          clientUpdatedAt: now,
        });
      }
    }
  }, [currentLocalSig]);

  // Push local snapshot to Firestore /users/{uid}
  const pushToCloud = useCallback(
    async (opts?: { force?: boolean; silent?: boolean }) => {
      if (!user || !user.email) return;
      const behavioral = extractBehavioralSettings(settingsRef.current);
      const sig = computeSyncSignature({
        settings: behavioral,
        trustedDevices: trustedRef.current,
        recentTransfers: historyRef.current,
      });

      if (!opts?.force && lastCloudSigRef.current === sig) {
        setSyncState('synced');
        return;
      }

      setSyncState('syncing');
      setSyncError(null);
      try {
        const updatedAt = Math.max(clientUpdatedAtRef.current || 0, Date.now());
        clientUpdatedAtRef.current = updatedAt;

        await saveUserSyncProfile({
          user,
          settings: behavioral,
          trustedDevices: trustedRef.current,
          recentTransfers: historyRef.current,
          clientUpdatedAt: updatedAt,
        });

        lastCloudSigRef.current = sig;
        const syncedAt = Date.now();
        setLastSyncedAt(syncedAt);
        setSyncState('synced');
        saveLocalSyncMeta({
          clientUpdatedAt: updatedAt,
          lastSyncedAt: syncedAt,
          lastSyncedEmail: user.email,
        });
        if (!opts?.silent) {
          toast.success('Synced settings & devices with Google');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to sync with Google right now.';
        setSyncState('error');
        setSyncError(msg);
        if (!opts?.silent) {
          toast.error('Cloud sync failed — local changes remain saved on this device.');
        }
      }
    },
    [user]
  );

  // Subscribe to real-time Firestore /users/{uid} updates when signed in
  useEffect(() => {
    if (isCheckingAuth) return;
    if (!user || !user.email) {
      hydratedUidRef.current = null;
      lastCloudSigRef.current = null;
      setSyncState('local-only');
      setSyncError(null);
      return;
    }

    setSyncState('syncing');
    setSyncError(null);

    const unsub = subscribeUserSyncProfile(
      user.uid,
      (cloud) => {
        if (!cloud) {
          hydratedUidRef.current = user.uid;
          lastCloudSigRef.current = null;
          void pushToCloud({ force: true, silent: true });
          return;
        }

        applyingCloudRef.current = true;
        try {
          const mergedSettings = mergeSettingsWithCloud(
            settingsRef.current,
            clientUpdatedAtRef.current,
            cloud.settings,
            cloud.clientUpdatedAt
          );
          const mergedTrusted = mergeTrustedDevices(trustedRef.current, cloud.trustedDevices);
          const mergedHistory = mergeTransferHistory(historyRef.current, cloud.recentTransfers);

          // Apply merged state back to Redux + localStorage
          const settingsChanged =
            JSON.stringify(extractBehavioralSettings(mergedSettings)) !==
            JSON.stringify(extractBehavioralSettings(settingsRef.current));
          if (settingsChanged) {
            dispatch(mergeSettings(mergedSettings));
            try {
              localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(mergedSettings));
            } catch {
              // ignore
            }
          }

          const trustedChanged =
            JSON.stringify(mergedTrusted) !== JSON.stringify(trustedRef.current);
          if (trustedChanged) {
            dispatch(setTrustedDevices(mergedTrusted));
            saveTrustedDevices(mergedTrusted);
          }

          const historyChanged =
            JSON.stringify(mergedHistory) !== JSON.stringify(historyRef.current);
          if (historyChanged) {
            setRecentHistory(mergedHistory);
            saveRecentTransferHistory(mergedHistory);
          }

          const cloudSig = computeSyncSignature({
            settings: cloud.settings,
            trustedDevices: cloud.trustedDevices,
            recentTransfers: cloud.recentTransfers,
          });
          const mergedSig = computeSyncSignature({
            settings: extractBehavioralSettings(mergedSettings),
            trustedDevices: mergedTrusted,
            recentTransfers: mergedHistory,
          });

          lastCloudSigRef.current = cloudSig;
          hydratedUidRef.current = user.uid;

          const effectiveUpdatedAt = Math.max(clientUpdatedAtRef.current, cloud.clientUpdatedAt);
          clientUpdatedAtRef.current = effectiveUpdatedAt;
          const syncedAt = Date.now();
          setLastSyncedAt(syncedAt);
          saveLocalSyncMeta({
            clientUpdatedAt: effectiveUpdatedAt,
            lastSyncedAt: syncedAt,
            lastSyncedEmail: user.email,
          });

          if (mergedSig !== cloudSig) {
            // Local device had newer/additional entries; push merged result back once
            void saveUserSyncProfile({
              user,
              settings: extractBehavioralSettings(mergedSettings),
              trustedDevices: mergedTrusted,
              recentTransfers: mergedHistory,
              clientUpdatedAt: Date.now(),
            })
              .then(() => {
                lastCloudSigRef.current = mergedSig;
                setSyncState('synced');
              })
              .catch(() => {
                setSyncState('error');
              });
          } else {
            setSyncState('synced');
          }
        } finally {
          window.setTimeout(() => {
            applyingCloudRef.current = false;
          }, 0);
        }
      },
      (err) => {
        setSyncState('error');
        setSyncError(err.message);
      }
    );

    return () => {
      unsub();
    };
  }, [user, isCheckingAuth, dispatch, pushToCloud]);

  // Debounced auto-sync (1.2s) whenever local settings/trustedDevices/history change while signed in
  useEffect(() => {
    if (!user || !user.email) return;
    if (hydratedUidRef.current !== user.uid) return;
    if (applyingCloudRef.current) return;
    if (lastCloudSigRef.current === currentLocalSig) return;

    const timer = window.setTimeout(() => {
      void pushToCloud({ silent: true });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [user, currentLocalSig, pushToCloud]);

  const syncNow = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!user || !user.email) {
        if (!opts?.silent) toast.info('Sign in with Google to sync across your devices.');
        return;
      }
      setSyncState('syncing');
      try {
        const cloud = await loadUserSyncProfile(user.uid);
        if (cloud) {
          const mergedSettings = mergeSettingsWithCloud(
            settingsRef.current,
            clientUpdatedAtRef.current,
            cloud.settings,
            cloud.clientUpdatedAt
          );
          const mergedTrusted = mergeTrustedDevices(trustedRef.current, cloud.trustedDevices);
          const mergedHistory = mergeTransferHistory(historyRef.current, cloud.recentTransfers);

          dispatch(mergeSettings(mergedSettings));
          dispatch(setTrustedDevices(mergedTrusted));
          saveTrustedDevices(mergedTrusted);
          setRecentHistory(mergedHistory);
          saveRecentTransferHistory(mergedHistory);

          settingsRef.current = mergedSettings;
          trustedRef.current = mergedTrusted;
          historyRef.current = mergedHistory;
        }
        await pushToCloud({ force: true, silent: opts?.silent });
      } catch (err) {
        setSyncState('error');
        setSyncError(err instanceof Error ? err.message : 'Sync failed.');
        if (!opts?.silent) toast.error('Could not complete Google sync.');
      }
    },
    [user, dispatch, pushToCloud]
  );

  const clearRecentHistory = useCallback(async () => {
    setRecentHistory([]);
    saveRecentTransferHistory([]);
    historyRef.current = [];
    if (user && user.email) {
      await pushToCloud({ force: true, silent: true });
    }
    toast.success('Synced transfer history cleared');
  }, [user, pushToCloud]);

  const value = useMemo<UserSyncContextValue>(
    () => ({
      syncState,
      lastSyncedAt,
      recentHistory,
      syncError,
      syncNow,
      clearRecentHistory,
    }),
    [syncState, lastSyncedAt, recentHistory, syncError, syncNow, clearRecentHistory]
  );

  return <UserSyncContext.Provider value={value}>{children}</UserSyncContext.Provider>;
}

export function useUserSync(): UserSyncContextValue {
  const ctx = useContext(UserSyncContext);
  if (!ctx) throw new Error('useUserSync must be used inside UserSyncProvider');
  return ctx;
}
