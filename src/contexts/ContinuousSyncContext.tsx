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
import { useSharex } from './SharexContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  GoogleAuthExpiredError,
  listDriveFiles,
  type DriveFileItem,
} from '../services/googleDriveClient';
import { syncUnifiedDeviceCatalog } from '../services/cmsFirestoreService';
import {
  DEFAULT_SYNC_INTERVAL_MS,
  MIN_SYNC_COOLDOWN_MS,
  type LocalCatalogSnapshot,
  buildUnifiedCatalogDrafts,
  getLocalDirectBlobKey,
  loadLocalCatalogSnapshot,
  normalizeTransferToCatalogDraft,
  saveLocalCatalogSnapshot,
  shouldRunContinuousSync,
} from '../utils/continuousSync';
import { mediaCache } from '../utils/mediaCache';

export type ContinuousSyncStatus = 'idle' | 'syncing' | 'active' | 'local-direct' | 'offline' | 'error';

export interface ContinuousSyncContextValue {
  autoSyncEnabled: boolean;
  status: ContinuousSyncStatus;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  lastSyncError: string | null;
  snapshot: LocalCatalogSnapshot | null;
  lastSyncDelta: { created: number; updated: number; skipped: number } | null;
  runSyncCycle: (opts?: { force?: boolean; silent?: boolean; bypassDriveCache?: boolean }) => Promise<number>;
  getLocalDirectBlob: (itemId: string) => Promise<{ blob: Blob; mimeType: string } | null>;
}

const ContinuousSyncContext = createContext<ContinuousSyncContextValue | null>(null);

export function ContinuousSyncProvider({ children }: { children: React.ReactNode }) {
  const isOnline = useOnlineStatus();
  const {
    user,
    accessToken,
    cmsSyncConsent,
    markTokenExpired,
    syncDevicePresence,
  } = useGoogleAuth();
  const { deviceId, settings, localSharedFs, transfers } = useSharex();

  // Auto-sync runs continuously and silently in the background (no user-facing toggles needed)
  const autoSyncEnabled = true;

  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(
    () => loadLocalCatalogSnapshot()?.updatedAt ?? null
  );
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<LocalCatalogSnapshot | null>(() =>
    loadLocalCatalogSnapshot()
  );
  const [lastSyncDelta, setLastSyncDelta] = useState<{
    created: number;
    updated: number;
    skipped: number;
  } | null>(null);

  const isSyncingRef = useRef(false);
  const lastRunAtRef = useRef<number | null>(null);
  const cachedTransferIdsRef = useRef<Set<string>>(new Set());
  const lastDriveCacheRef = useRef<{
    drive: DriveFileItem[];
    photos: DriveFileItem[];
    videos: DriveFileItem[];
  }>({ drive: [], photos: [], videos: [] });

  // Immediately cache newly completed P2P images & ALL file types directly into local IndexedDB
  // so they work directly even with ZERO cloud / offline / signed-out.
  useEffect(() => {
    const completedWithData = transfers.filter(
      (t) => t.status === 'completed' && (t.blob || t.sourceFile) && !cachedTransferIdsRef.current.has(t.id)
    );
    if (completedWithData.length === 0) return;

    for (const item of completedWithData) {
      const payload = item.blob || item.sourceFile;
      if (!payload) continue;
      cachedTransferIdsRef.current.add(item.id);
      const draft = normalizeTransferToCatalogDraft(item);
      // Cache up to 40 MB per file directly into IndexedDB local media store (7-day TTL, no cloud needed)
      if (payload.size <= 40 * 1024 * 1024) {
        void mediaCache
          .setMediaBlob(getLocalDirectBlobKey(draft.itemId), payload, 7 * 24 * 60 * 60 * 1000)
          .catch(() => {});
      }
    }
  }, [transfers]);

  // Keep CMS device record continuously aligned with deviceName & online/offline status when signed in
  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      void syncDevicePresence({
        deviceName: settings.deviceName,
        status: isOnline ? 'online' : 'offline',
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [user, settings.deviceName, isOnline, cmsSyncConsent, syncDevicePresence]);

  // Core unified silent auto-sync cycle:
  // 1. Works directly even with NO cloud / offline by indexing Local Shared Folder + Direct P2P files (ALL types)
  // 2. When Google Drive/Photos token is active & online, fetches fresh Drive (all file types), Photos & Videos
  // 3. Saves offline snapshot to localStorage immediately
  // 4. When signed in & online, diff-syncs only new/changed entries to Firestore CMS (never overwriting createdAt)
  const runSyncCycle = useCallback(
    async (opts?: { force?: boolean; silent?: boolean; bypassDriveCache?: boolean }): Promise<number> => {
      const now = Date.now();
      const visible =
        typeof document === 'undefined' ? true : document.visibilityState === 'visible';
      const completedTransfers = transfers.filter((t) => t.status === 'completed');
      const hasLocalDirectSources = Boolean(localSharedFs) || completedTransfers.length > 0;

      if (
        !shouldRunContinuousSync({
          enabled: autoSyncEnabled,
          isOnline,
          isDocumentVisible: visible,
          isSyncing: isSyncingRef.current,
          lastRunAt: lastRunAtRef.current,
          now,
          minIntervalMs: MIN_SYNC_COOLDOWN_MS,
          force: opts?.force,
          allowLocalDirectOffline: hasLocalDirectSources,
        })
      ) {
        return snapshot?.items.length ?? 0;
      }

      isSyncingRef.current = true;
      lastRunAtRef.current = now;
      setIsSyncing(true);
      setLastSyncError(null);

      try {
        let driveFiles = lastDriveCacheRef.current.drive;
        let photoFiles = lastDriveCacheRef.current.photos;
        let videoFiles = lastDriveCacheRef.current.videos;

        // Fetch live Google Drive (all file types), Photos, and Videos when cloud token & network are active
        if (isOnline && user && accessToken) {
          const bypass = Boolean(opts?.bypassDriveCache ?? opts?.force);
          const [driveRes, photoRes, videoRes] = await Promise.all([
            listDriveFiles({
              accessToken,
              mode: 'drive',
              folderId: 'root',
              pageSize: 30,
              bypassCache: bypass,
            }),
            listDriveFiles({
              accessToken,
              mode: 'photos',
              pageSize: 20,
              bypassCache: bypass,
            }),
            listDriveFiles({
              accessToken,
              mode: 'videos',
              pageSize: 15,
              bypassCache: bypass,
            }),
          ]);

          driveFiles = driveRes.files;
          photoFiles = photoRes.files;
          videoFiles = videoRes.files;
          lastDriveCacheRef.current = { drive: driveFiles, photos: photoFiles, videos: videoFiles };
          await mediaCache.refreshPersistentStats().catch(() => {});
        }

        const unified = buildUnifiedCatalogDrafts({
          driveFiles,
          photoFiles,
          videoFiles,
          localSharedFs,
          completedTransfers,
        });

        const nextSnapshot: LocalCatalogSnapshot = {
          updatedAt: Date.now(),
          deviceId,
          driveCount: unified.driveCount,
          photosCount: unified.photosCount,
          videosCount: unified.videosCount,
          localFolderCount: unified.localFolderCount,
          items: unified.items,
        };

        saveLocalCatalogSnapshot(nextSnapshot);
        setSnapshot(nextSnapshot);

        // Push diff-safe catalog + device presence to Firestore CMS when cloud is available
        if (isOnline && user && cmsSyncConsent) {
          await syncDevicePresence({
            deviceName: settings.deviceName,
            status: 'online',
          });

          if (unified.items.length > 0 || localSharedFs === null) {
            const delta = await syncUnifiedDeviceCatalog({
              user,
              deviceId,
              items: unified.items,
              pruneStaleLocalFolder: true,
            });
            setLastSyncDelta({
              created: delta.created,
              updated: delta.updated,
              skipped: delta.skipped,
            });
          }
        }

        const completedAt = Date.now();
        setLastSyncedAt(completedAt);
        if (!opts?.silent) {
          toast.success(`Synced ${unified.items.length} files across local & cloud`);
        }
        return unified.items.length;
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          markTokenExpired(err.message);
          setLastSyncError(err.message);
          return 0;
        }
        const msg = err instanceof Error ? err.message : 'Sync encountered an error.';
        setLastSyncError(msg);
        if (!opts?.silent) {
          toast.error(msg);
        }
        return 0;
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [
      isOnline,
      user,
      accessToken,
      cmsSyncConsent,
      deviceId,
      settings.deviceName,
      localSharedFs,
      transfers,
      markTokenExpired,
      syncDevicePresence,
      snapshot?.items.length,
    ]
  );

  const getLocalDirectBlob = useCallback(async (itemId: string) => {
    const res = await mediaCache.getMediaBlobUrl(getLocalDirectBlobKey(itemId));
    if (!res) return null;
    return { blob: res.blob, mimeType: res.blob.type || 'application/octet-stream' };
  }, []);

  // Trigger immediate silent auto-sync whenever new images/files arrive locally OR Drive connects
  const localFsKey = localSharedFs
    ? `${localSharedFs.rootName}:${localSharedFs.updatedAt}:${localSharedFs.entries.length}`
    : 'none';
  const completedTransferCount = transfers.filter((t) => t.status === 'completed').length;

  useEffect(() => {
    const hasLocal = Boolean(localSharedFs) || completedTransferCount > 0;
    const hasCloud = isOnline && Boolean(user) && Boolean(accessToken);
    if (!hasLocal && !hasCloud) return;

    const timer = window.setTimeout(() => {
      void runSyncCycle({ force: true, silent: true, bypassDriveCache: false });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [isOnline, user?.uid, accessToken, cmsSyncConsent, localFsKey, completedTransferCount]);

  // Adaptive silent periodic auto-sync (every 2 minutes while visible & online & Drive connected)
  useEffect(() => {
    if (!isOnline || !user || !accessToken) return;

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runSyncCycle({ force: false, silent: true, bypassDriveCache: true });
      }
    }, DEFAULT_SYNC_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runSyncCycle({ force: false, silent: true, bypassDriveCache: true });
      }
    };

    const onOnlineReconnect = () => {
      void runSyncCycle({ force: false, silent: true, bypassDriveCache: true });
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnlineReconnect);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnlineReconnect);
    };
  }, [isOnline, user, accessToken, runSyncCycle]);

  const status: ContinuousSyncStatus = useMemo(() => {
    if (isSyncing) return 'syncing';
    if (lastSyncError) return 'error';
    if (isOnline && user && accessToken) return 'active';
    if (localSharedFs || completedTransferCount > 0 || (snapshot?.localFolderCount ?? 0) > 0) {
      return 'local-direct';
    }
    if (!isOnline) return 'offline';
    return 'idle';
  }, [isOnline, isSyncing, lastSyncError, user, accessToken, localSharedFs, completedTransferCount, snapshot?.localFolderCount]);

  const value = useMemo<ContinuousSyncContextValue>(
    () => ({
      autoSyncEnabled,
      status,
      isSyncing,
      lastSyncedAt,
      lastSyncError,
      snapshot,
      lastSyncDelta,
      runSyncCycle,
      getLocalDirectBlob,
    }),
    [
      status,
      isSyncing,
      lastSyncedAt,
      lastSyncError,
      snapshot,
      lastSyncDelta,
      runSyncCycle,
      getLocalDirectBlob,
    ]
  );

  return (
    <ContinuousSyncContext.Provider value={value}>{children}</ContinuousSyncContext.Provider>
  );
}

export function useContinuousSync(): ContinuousSyncContextValue {
  const ctx = useContext(ContinuousSyncContext);
  if (!ctx) throw new Error('useContinuousSync must be used inside ContinuousSyncProvider');
  return ctx;
}
