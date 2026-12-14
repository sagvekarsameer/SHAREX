import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Cloud,
  Database,
  Download,
  Eye,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { SharexLogo } from '../components/common/SharexLogo';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { UnauthorizedDomainNotice } from '../components/auth/UnauthorizedDomainNotice';
import { VaultLockGate } from '../components/vault/VaultLockGate';
import { DriveMediaLightbox } from '../components/vault/DriveMediaLightbox';
import { FileTypeBadge } from '../components/common/FileTypeIcon';
import { AppBackForwardControls } from '../contexts/AppNavigationContext';
import { useGoogleAuth } from '../contexts/GoogleAuthContext';
import { useSharex } from '../contexts/SharexContext';
import { useContinuousSync } from '../contexts/ContinuousSyncContext';
import {
  addVaultAllowlistEntry,
  listVaultAllowlist,
  removeCmsDevice,
  removeVaultAllowlistEntry,
  subscribeCmsDevices,
  subscribeDeviceCatalog,
  type CmsCatalogItem,
  type CmsDeviceRecord,
  type VaultAllowlistRecord,
} from '../services/cmsFirestoreService';
import {
  GoogleAuthExpiredError,
  fetchDriveMediaBlob,
  listDriveFiles,
  type DriveFileItem,
} from '../services/googleDriveClient';
import { rotateVaultPasscode } from '../services/vaultApiClient';
import { mediaCache, type CacheStats } from '../utils/mediaCache';
import { formatBytes } from '../utils/protocol';
import {
  HIDDEN_CMS_BASE,
  HIDDEN_VAULT_BASE,
  PRIMARY_APP_DOMAIN,
  getHiddenCmsRoute,
  getHiddenVaultRoute,
  parseCmsSection,
  type CmsSectionId,
} from '../utils/routeHistory';

function AdminCmsInner() {
  const { section, deviceId: routeDeviceId } = useParams<{ section?: string; deviceId?: string }>();
  const navigate = useNavigate();
  const activeSection: CmsSectionId = routeDeviceId ? 'devices' : parseCmsSection(section);

  const {
    isCheckingAuth,
    user,
    accessToken,
    isLoggingIn,
    authNotice,
    authErrorCode,
    unauthorizedHostname,
    canRetryWithRedirect,
    isAdmin,
    primaryAdminEmail,
    vaultStatus,
    signIn,
    signInWithRedirectFallback,
    signOut,
    markTokenExpired,
    lockVault,
  } = useGoogleAuth();

  const { room, selfPeerId, remoteSharedFs, localSharedFs, openDirectMedia, sendFiles } = useSharex();
  const { isSyncing: isContinuousSyncing, snapshot: localDirectSnapshot, runSyncCycle, getLocalDirectBlob } = useContinuousSync();

  const [devices, setDevices] = useState<CmsDeviceRecord[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [selectedDeviceCatalog, setSelectedDeviceCatalog] = useState<CmsCatalogItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogSourceFilter, setCatalogSourceFilter] = useState<'all' | 'google_photos' | 'google_drive' | 'local_folder'>('all');

  const [mediaFilter, setMediaFilter] = useState<'all' | 'photos' | 'videos' | 'drive' | 'local'>('all');
  const [mediaSearch, setMediaSearch] = useState('');
  const [driveItems, setDriveItems] = useState<DriveFileItem[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [previewFile, setPreviewFile] = useState<DriveFileItem | null>(null);
  const [cacheStats, setCacheStats] = useState<CacheStats>(() => mediaCache.getStats());

  const [allowlist, setAllowlist] = useState<VaultAllowlistRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteLabel, setInviteLabel] = useState('');
  const [savingInvite, setSavingInvite] = useState(false);

  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [rotatingPass, setRotatingPass] = useState(false);

  const liveRoomPeers = useMemo(
    () => (room ? room.peers.filter((p) => p.id !== selfPeerId) : []),
    [room, selfPeerId]
  );

  // Live Firestore Device Registry Subscription
  useEffect(() => {
    if (!user || !isAdmin) {
      setDevices([]);
      setLoadingDevices(false);
      return;
    }
    setLoadingDevices(true);
    const unsub = subscribeCmsDevices(
      user,
      (list) => {
        setDevices(list);
        setLoadingDevices(false);
      },
      () => {
        setLoadingDevices(false);
      }
    );
    return unsub;
  }, [user, isAdmin]);

  // Live Firestore subscription for selected device catalog (/cms/devices/:deviceId)
  useEffect(() => {
    if (!user || !isAdmin || !routeDeviceId) {
      setSelectedDeviceCatalog([]);
      setLoadingCatalog(false);
      return;
    }
    setLoadingCatalog(true);
    const unsub = subscribeDeviceCatalog(
      user,
      routeDeviceId,
      (items) => {
        setSelectedDeviceCatalog(items);
        setLoadingCatalog(false);
      },
      () => {
        setSelectedDeviceCatalog([]);
        setLoadingCatalog(false);
      }
    );
    return unsub;
  }, [user, isAdmin, routeDeviceId]);

  // Load unified Drive + Photos media feed for Admin CMS
  const loadUnifiedMedia = useCallback(
    async (bypassCache = false) => {
      if (mediaFilter === 'local' || !accessToken || !user || !isAdmin) return;
      setLoadingDrive(true);
      try {
        const mode =
          mediaFilter === 'photos' ? 'photos' : mediaFilter === 'videos' ? 'videos' : 'drive';
        const res = await listDriveFiles({
          accessToken,
          mode,
          folderId: 'root',
          searchQuery: mediaSearch,
          bypassCache,
          pageSize: 60,
        });
        setDriveItems(res.files);
        setCacheStats(await mediaCache.refreshPersistentStats());
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          markTokenExpired(err.message);
          return;
        }
        toast.error(err instanceof Error ? err.message : 'Unable to load Drive media.');
      } finally {
        setLoadingDrive(false);
      }
    },
    [accessToken, user, isAdmin, mediaFilter, mediaSearch, markTokenExpired]
  );

  useEffect(() => {
    if (activeSection === 'media') {
      void loadUnifiedMedia(false);
    }
  }, [activeSection, loadUnifiedMedia]);

  // Load allowlist when viewing /cms/access
  useEffect(() => {
    if (!user || !isAdmin || activeSection !== 'access') return;
    let active = true;
    void listVaultAllowlist(user)
      .then((rows) => {
        if (active) setAllowlist(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, isAdmin, activeSection]);

  const handleDownloadDriveItem = async (item: DriveFileItem) => {
    if (!accessToken) {
      toast.error('Re-authorize Google Drive first to download files.');
      return;
    }
    try {
      toast.info(`Downloading ${item.name}...`);
      const res = await fetchDriveMediaBlob({ accessToken, file: item });
      const a = document.createElement('a');
      a.href = res.objectUrl;
      a.download = res.downloadName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success(`Downloaded ${res.downloadName}`);
      setCacheStats(await mediaCache.refreshPersistentStats());
    } catch (err) {
      if (err instanceof GoogleAuthExpiredError) {
        markTokenExpired(err.message);
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Unable to download file.');
    }
  };

  const handleOpenCatalogItem = (item: CmsCatalogItem) => {
    setPreviewFile({
      id: item.externalFileId,
      name: item.name,
      mimeType: item.mimeType,
      size: item.sizeBytes,
      modifiedTime: '',
      thumbnailLink: item.thumbnailUrl || undefined,
      webViewLink: item.webViewLink || undefined,
      isFolder: false,
      category: item.category,
    });
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !inviteEmail.trim()) return;
    setSavingInvite(true);
    try {
      const created = await addVaultAllowlistEntry(user, inviteEmail.trim(), inviteLabel.trim() || 'Trusted Person');
      setAllowlist((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      setInviteEmail('');
      setInviteLabel('');
      toast.success(`Granted Secret Chamber access to ${created.email}`);
    } catch {
      toast.error('Could not add email to allowlist.');
    } finally {
      setSavingInvite(false);
    }
  };

  const handleRotatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curPass.trim() || newPass.trim().length < 6) {
      toast.error('Enter current passcode and a new passcode (min 6 chars).');
      return;
    }
    setRotatingPass(true);
    try {
      const res = await rotateVaultPasscode(curPass.trim(), newPass.trim());
      if (!res.ok) {
        toast.error(res.message || 'Could not update passcode.');
      } else {
        setCurPass('');
        setNewPass('');
        toast.success('Secret Chamber passcode updated');
      }
    } finally {
      setRotatingPass(false);
    }
  };

  const selectedDevice = routeDeviceId
    ? devices.find((d) => d.deviceId === routeDeviceId) || null
    : null;

  return (
    <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#324E90]/14">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AppBackForwardControls />
            <button type="button" onClick={() => navigate('/')} aria-label="SHAREX Home" className="shrink-0">
              <SharexLogo compact />
            </button>
            <span aria-hidden="true" className="h-4 w-px bg-[#324E90]/18 hidden sm:inline-block" />
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#324E90] whitespace-nowrap">
              <Database className="w-3.5 h-3.5 text-[#53A2C7]" />
              Admin CMS
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate(getHiddenVaultRoute('drive'))}
              className="min-h-[36px] px-3 rounded-lg bg-[#FAFDF2] border border-[#324E90]/18 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-[#53A2C7]" />
              <span>Secret Chamber</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await lockVault();
                navigate('/', { replace: true });
              }}
              className="min-h-[36px] px-3 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73] whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-[#CFD661]" />
              <span>Lock</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {isCheckingAuth ? (
          <div className="py-16 flex flex-col items-center gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-[#324E90]" />
            <p className="text-sm text-[#4A628A]">Verifying admin credentials...</p>
          </div>
        ) : !user ? (
          <div className="max-w-lg mx-auto my-8 rounded-2xl bg-white border border-[#324E90]/18 p-8 text-center space-y-5 shadow-xs">
            <div className="w-12 h-12 rounded-2xl bg-[#324E90] text-[#CFD661] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-xl font-bold text-[#1B2D5B]">Admin CMS Sign-In</h1>
              <p className="text-sm text-[#4A628A] leading-relaxed">
                Sign in with your verified owner Google account to manage connected devices, view media, and download files in one place.
              </p>
            </div>
            <UnauthorizedDomainNotice
              authErrorCode={authErrorCode}
              authNotice={authNotice}
              hostname={unauthorizedHostname}
              canRetryWithRedirect={canRetryWithRedirect}
              onRetryWithRedirect={() =>
                void signInWithRedirectFallback({ enableCmsConsent: true })
              }
            />
            <div className="flex justify-center">
              <GoogleSignInButton
                onClick={() => void signIn({ enableCmsConsent: true })}
                loading={isLoggingIn}
              />
            </div>
          </div>
        ) : !isAdmin ? (
          <div className="max-w-lg mx-auto my-8 rounded-2xl bg-white border border-red-200 p-8 text-center space-y-4">
            <ShieldAlert className="w-10 h-10 text-red-700 mx-auto" />
            <h1 className="font-display text-xl font-bold text-[#1B2D5B]">Admin Access Required</h1>
            <p className="text-sm text-[#4A628A]">
              Signed in as <span className="font-mono">{user.email}</span>. Only the verified owner account can manage the Admin CMS.
            </p>
            <button
              type="button"
              onClick={() => void signOut()}
              className="min-h-[42px] px-4 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <LogOut className="w-4 h-4" />
              Switch Account
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Admin Summary Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#1B2D5B] tracking-tight">
                  Connected Devices &amp; Media CMS
                </h1>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#4A628A] mt-1">
                  <span className="font-mono font-semibold text-[#324E90]">{user.email}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{devices.length} enrolled devices</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{liveRoomPeers.length} live room peers</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Cache: {formatBytes(cacheStats.memoryBytes + cacheStats.persistentBytes)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {accessToken ? (
                  <button
                    type="button"
                    disabled={isContinuousSyncing}
                    onClick={() => void runSyncCycle({ force: true, silent: false, bypassDriveCache: true })}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white border border-[#324E90]/20 hover:border-[#324E90] text-xs font-semibold text-[#1B2D5B] inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-[#53A2C7] ${isContinuousSyncing ? 'animate-spin' : ''}`}
                    />
                    <span>{isContinuousSyncing ? 'Syncing...' : 'Sync This Device Now'}</span>
                  </button>
                ) : (
                  <GoogleSignInButton
                    onClick={() => void signIn({ enableCmsConsent: true })}
                    loading={isLoggingIn}
                    label="Connect Drive Token"
                  />
                )}
              </div>
            </div>

            {/* CMS Section Navigation (URL-Routed) */}
            <div
              role="tablist"
              aria-label="Admin CMS sections"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#FBFDD8] border border-[#324E90]/18"
            >
              {(
                [
                  { id: 'devices', label: 'All Devices', icon: Smartphone },
                  { id: 'media', label: 'Files, Photos & Videos', icon: ImageIcon },
                  { id: 'access', label: 'Secret Access & Lock', icon: KeyRound },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => navigate(getHiddenCmsRoute(tab.id))}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      active ? 'bg-[#324E90] text-[#FBFDD8]' : 'text-[#4A628A] hover:text-[#1B2D5B]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: DEVICES REGISTRY & PER-DEVICE CATALOG */}
            {activeSection === 'devices' && (
              selectedDevice ? (
                <div className="space-y-5">
                  <div className="rounded-2xl bg-white border border-[#324E90]/18 p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <button
                        type="button"
                        onClick={() => navigate(getHiddenCmsRoute('devices'))}
                        className="text-xs font-semibold text-[#53A2C7] hover:text-[#324E90] mb-1"
                      >
                        ← All Devices
                      </button>
                      <h2 className="font-display text-lg font-bold text-[#1B2D5B]">
                        {selectedDevice.deviceName}
                      </h2>
                      <p className="text-xs text-[#4A628A] font-mono">
                        {selectedDevice.ownerEmail} · {selectedDevice.platform} ·{' '}
                        {selectedDevice.googleDriveConnected ? 'Drive & Photos Connected' : 'Local Direct'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await removeCmsDevice(selectedDevice.deviceId);
                        toast.info(`Removed ${selectedDevice.deviceName} from CMS`);
                        navigate(getHiddenCmsRoute('devices'));
                      }}
                      className="min-h-[38px] px-3 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-700 inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove Device
                    </button>
                  </div>

                  {/* Source Filter for Live Device Catalog */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `All (${selectedDeviceCatalog.length})` },
                        {
                          id: 'google_photos',
                          label: `Photos & Videos (${selectedDeviceCatalog.filter((i) => i.source === 'google_photos').length})`,
                        },
                        {
                          id: 'google_drive',
                          label: `Google Drive (${selectedDeviceCatalog.filter((i) => i.source === 'google_drive').length})`,
                        },
                        {
                          id: 'local_folder',
                          label: `Local Folder (${selectedDeviceCatalog.filter((i) => i.source === 'local_folder').length})`,
                        },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCatalogSourceFilter(f.id)}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                          catalogSourceFilter === f.id
                            ? 'bg-[#324E90] text-[#FBFDD8]'
                            : 'bg-white border border-[#324E90]/16 text-[#4A628A] hover:text-[#1B2D5B]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {loadingCatalog ? (
                    <div className="py-10 flex justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-[#324E90]" />
                    </div>
                  ) : selectedDeviceCatalog.filter((item) => catalogSourceFilter === 'all' || item.source === catalogSourceFilter).length === 0 ? (
                    <div className="rounded-2xl bg-white border border-dashed border-[#324E90]/20 p-10 text-center space-y-2">
                      <FolderOpen className="w-7 h-7 text-[#53A2C7] mx-auto" />
                      <p className="text-sm font-semibold text-[#1B2D5B]">No synced files in this category yet</p>
                      <p className="text-xs text-[#4A628A]">
                        Connect Google Drive or share a local folder on that device — continuous sync updates this list automatically.
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#324E90]/12 rounded-2xl bg-white border border-[#324E90]/16 px-4">
                      {selectedDeviceCatalog
                        .filter((item) => catalogSourceFilter === 'all' || item.source === catalogSourceFilter)
                        .map((item) => (
                          <li key={item.itemId} className="py-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <FileTypeBadge
                                category={item.category === 'document' ? 'text' : item.category}
                                mimeType={item.mimeType}
                                fileName={item.name}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#1B2D5B] truncate">{item.name}</p>
                                <p className="text-[11px] font-mono text-[#4A628A] tabular-nums">
                                  {item.sizeBytes > 0 ? formatBytes(item.sizeBytes) : 'File'} ·{' '}
                                  {item.source === 'google_photos'
                                    ? 'Photos & Videos'
                                    : item.source === 'local_folder'
                                    ? 'Local Folder'
                                    : 'Google Drive'}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {item.source !== 'local_folder' ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenCatalogItem(item)}
                                  className="min-h-[36px] px-3 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5"
                                >
                                  <Eye className="w-3.5 h-3.5 text-[#CFD661]" />
                                  View
                                </button>
                              ) : (
                                <span className="text-[11px] font-semibold text-[#53A2C7]">
                                  Live Room Folder
                                </span>
                              )}
                            </div>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="space-y-6">
                  {loadingDevices ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {[0, 1].map((i) => (
                        <div key={i} className="h-32 rounded-2xl bg-white border border-[#324E90]/12 animate-pulse" />
                      ))}
                    </div>
                  ) : devices.length === 0 ? (
                    <div className="rounded-2xl bg-white border border-dashed border-[#324E90]/22 p-10 text-center space-y-3">
                      <Smartphone className="w-8 h-8 text-[#53A2C7] mx-auto" />
                      <p className="text-sm font-semibold text-[#1B2D5B]">No devices enrolled yet</p>
                      <p className="text-xs text-[#4A628A] max-w-md mx-auto">
                        Sign in with Google on any device or share a local folder — auto-sync enrolls the device automatically.
                      </p>
                      <button
                        type="button"
                        onClick={() => void runSyncCycle({ force: true, silent: false, bypassDriveCache: true })}
                        className="min-h-[40px] px-4 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold"
                      >
                        Sync This Device Now
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {devices.map((dev) => {
                        const Icon =
                          dev.deviceType === 'mobile'
                            ? Smartphone
                            : dev.deviceType === 'tablet'
                            ? Tablet
                            : Laptop;
                        return (
                          <div
                            key={dev.deviceId}
                            className="rounded-2xl bg-white border border-[#324E90]/16 p-5 flex flex-col justify-between gap-4 hover:border-[#324E90] transition-colors"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-[#324E90] text-[#CFD661] flex items-center justify-center shrink-0">
                                  <Icon className="w-5 h-5" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-[#1B2D5B] truncate">
                                    {dev.deviceName}
                                  </p>
                                  <p className="text-xs font-mono text-[#4A628A] truncate">
                                    {dev.ownerEmail}
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-semibold text-[#324E90] shrink-0">
                                {dev.status === 'online' ? 'Active' : 'Saved'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4A628A] tabular-nums">
                              <span>
                                {dev.googleDriveConnected ? 'Google Drive & Photos enabled' : 'Drive not linked'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{dev.totalIndexedFiles} files</span>
                              <span aria-hidden="true">·</span>
                              <span>{dev.totalIndexedMedia} photos/videos</span>
                            </div>

                            <div className="flex items-center gap-2 pt-2 border-t border-[#324E90]/10">
                              <button
                                type="button"
                                onClick={() => navigate(getHiddenCmsRoute('devices', dev.deviceId))}
                                className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73]"
                              >
                                Manage Files &amp; Media
                              </button>
                              <button
                                type="button"
                                onClick={() => navigate(getHiddenCmsRoute('media'))}
                                className="min-h-[38px] px-3 rounded-xl bg-[#FAFDF2] border border-[#324E90]/18 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90]"
                              >
                                Live Media
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Live Connected Room Shared Folders Section */}
                  {(localSharedFs || Object.values(remoteSharedFs).some(Boolean)) && (
                    <div className="rounded-2xl bg-white border border-[#324E90]/16 p-5 space-y-3">
                      <h2 className="font-display text-base font-semibold text-[#1B2D5B]">
                        Live P2P Shared Folders in Current Room
                      </h2>
                      <div className="space-y-2">
                        {localSharedFs && (
                          <div className="flex items-center justify-between text-xs py-2 border-b border-[#324E90]/10">
                            <span className="font-semibold text-[#1B2D5B]">
                              This Device · {localSharedFs.rootName}
                            </span>
                            <span className="font-mono text-[#4A628A] tabular-nums">
                              {localSharedFs.entries.filter((e) => e.kind === 'file').length} files
                            </span>
                          </div>
                        )}
                        {liveRoomPeers.map((peer) => {
                          const fs = remoteSharedFs[peer.id];
                          if (!fs) return null;
                          return (
                            <div
                              key={peer.id}
                              className="flex items-center justify-between text-xs py-2 border-b border-[#324E90]/10 last:border-b-0"
                            >
                              <span className="font-semibold text-[#1B2D5B]">
                                {peer.deviceName} · {fs.rootName}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const firstFile = fs.entries.find((e) => e.kind === 'file');
                                  if (firstFile) void openDirectMedia(peer.id, firstFile);
                                }}
                                className="text-[#324E90] font-semibold hover:underline"
                              >
                                Preview ({fs.entries.filter((e) => e.kind === 'file').length} files)
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )
            )}

            {/* TAB 2: UNIFIED FILES, PHOTOS & VIDEOS MANAGER */}
            {activeSection === 'media' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { id: 'all', label: 'All Drive', icon: Cloud },
                        { id: 'photos', label: 'Photos', icon: ImageIcon },
                        { id: 'videos', label: 'Videos', icon: Film },
                        { id: 'drive', label: 'Folders', icon: HardDrive },
                        { id: 'local', label: `Local Direct (${localDirectSnapshot?.localFolderCount ?? 0})`, icon: FolderOpen },
                      ] as const
                    ).map((f) => {
                      const Icon = f.icon;
                      const active = mediaFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setMediaFilter(f.id)}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                            active
                              ? 'bg-[#324E90] text-[#FBFDD8]'
                              : 'bg-white border border-[#324E90]/16 text-[#4A628A] hover:text-[#1B2D5B]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {f.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 sm:w-64">
                      <Search className="w-3.5 h-3.5 text-[#4A628A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={mediaSearch}
                        onChange={(e) => setMediaSearch(e.target.value)}
                        placeholder="Filter all file types..."
                        aria-label="Filter unified CMS media"
                        className="w-full h-9 pl-8 pr-3 rounded-lg bg-white border border-[#324E90]/18 text-xs focus:border-[#324E90] focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={loadingDrive}
                      onClick={() => void loadUnifiedMedia(true)}
                      aria-label="Refresh media live"
                      className="min-h-[36px] px-3 rounded-lg bg-white border border-[#324E90]/18 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#53A2C7] ${loadingDrive ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>
                </div>

                {mediaFilter === 'local' ? (
                  (() => {
                    const localItems = (localDirectSnapshot?.items || []).filter(
                      (i) =>
                        i.source === 'local_folder' &&
                        (!mediaSearch.trim() ||
                          i.name.toLowerCase().includes(mediaSearch.trim().toLowerCase()))
                    );
                    if (localItems.length === 0) {
                      return (
                        <div className="rounded-2xl bg-white border border-dashed border-[#324E90]/20 p-10 text-center space-y-2">
                          <FolderOpen className="w-7 h-7 text-[#53A2C7] mx-auto" />
                          <p className="text-sm font-semibold text-[#1B2D5B]">
                            No local direct files synced on this device yet
                          </p>
                          <p className="text-xs text-[#4A628A]">
                            Share a local folder or send/receive any file type (images, videos, PDFs, docs, zips) — they auto-sync directly with zero cloud needed.
                          </p>
                        </div>
                      );
                    }
                    return (
                      <ul className="divide-y divide-[#324E90]/12 rounded-2xl bg-white border border-[#324E90]/16 px-4">
                        {localItems.map((item) => (
                          <li key={item.itemId} className="py-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <FileTypeBadge
                                category={item.category === 'document' ? 'text' : item.category}
                                mimeType={item.mimeType}
                                fileName={item.name}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#1B2D5B] truncate">{item.name}</p>
                                <p className="text-[11px] font-mono text-[#4A628A] tabular-nums">
                                  {item.sizeBytes > 0 ? formatBytes(item.sizeBytes) : 'File'} · {item.category} · Direct Local
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                const cached = await getLocalDirectBlob(item.itemId);
                                if (!cached) {
                                  toast.info('Open this file directly from the active shared folder in your room.');
                                  return;
                                }
                                const url = URL.createObjectURL(cached.blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = item.name;
                                document.body.appendChild(a);
                                a.click();
                                a.remove();
                                window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
                                toast.success(`Downloaded ${item.name} directly from local cache`);
                              }}
                              className="min-h-[36px] px-3 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                            >
                              <Download className="w-3.5 h-3.5 text-[#CFD661]" />
                              Download
                            </button>
                          </li>
                        ))}
                      </ul>
                    );
                  })()
                ) : !accessToken ? (
                  <div className="rounded-2xl bg-white border border-[#324E90]/18 p-8 text-center space-y-4">
                    <p className="text-sm font-semibold text-[#1B2D5B]">
                      Refresh Google Drive session to browse live photos, videos &amp; all cloud files — or switch to Local Direct above (no cloud needed).
                    </p>
                    <div className="flex justify-center">
                      <GoogleSignInButton
                        onClick={() => void signIn({ enableCmsConsent: true })}
                        loading={isLoggingIn}
                        label="Sign in with Google"
                      />
                    </div>
                  </div>
                ) : loadingDrive ? (
                  <div className="py-12 flex justify-center">
                    <Loader2 className="w-7 h-7 animate-spin text-[#324E90]" />
                  </div>
                ) : driveItems.length === 0 ? (
                  <div className="rounded-2xl bg-white border border-dashed border-[#324E90]/20 p-10 text-center text-sm text-[#4A628A]">
                    No items found for this filter.
                  </div>
                ) : (
                  <ul className="divide-y divide-[#324E90]/12 rounded-2xl bg-white border border-[#324E90]/16 px-4">
                    {driveItems.map((item) => (
                      <li key={item.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {item.thumbnailLink && item.category === 'image' ? (
                            <img
                              src={item.thumbnailLink}
                              alt={item.name}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-lg object-cover border border-[#324E90]/12 shrink-0"
                            />
                          ) : (
                            <FileTypeBadge
                              isDirectory={item.isFolder}
                              category={item.category === 'document' ? 'text' : item.category}
                              mimeType={item.mimeType}
                              fileName={item.name}
                              size="sm"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#1B2D5B] truncate">{item.name}</p>
                            <p className="text-[11px] font-mono text-[#4A628A] tabular-nums">
                              {item.isFolder ? 'Folder' : item.size > 0 ? formatBytes(item.size) : 'Google File'}
                            </p>
                          </div>
                        </div>
                        {!item.isFolder && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewFile(item)}
                              className="min-h-[36px] px-3 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#CFD661]" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadDriveItem(item)}
                              aria-label={`Download ${item.name}`}
                              className="min-h-[36px] px-2.5 rounded-lg bg-[#FAFDF2] border border-[#324E90]/18 text-xs font-semibold text-[#1B2D5B] inline-flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5 text-[#53A2C7]" />
                              <span className="hidden sm:inline">Download</span>
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* TAB 3: SECRET ACCESS ALLOWLIST & PASSCODE MANAGEMENT */}
            {activeSection === 'access' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Invited Accounts Allowlist */}
                <div className="rounded-2xl bg-white border border-[#324E90]/16 p-6 space-y-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#1B2D5B] flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-[#324E90]" />
                      Secret Chamber Invited Accounts
                    </h2>
                    <p className="text-xs text-[#4A628A] mt-1">
                      Only <span className="font-mono font-semibold text-[#324E90]">{primaryAdminEmail}</span> and emails you explicitly add below can unlock the hidden Secret Chamber.
                    </p>
                  </div>

                  <form onSubmit={handleInviteSubmit} className="space-y-2.5">
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="trusted.person@gmail.com"
                      aria-label="Google email to invite"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#FAFDF2] border border-[#324E90]/20 text-xs focus:border-[#324E90] focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={inviteLabel}
                        onChange={(e) => setInviteLabel(e.target.value)}
                        placeholder="Label (e.g. My Second Phone)"
                        aria-label="Label for invited account"
                        className="flex-1 h-10 px-3.5 rounded-xl bg-[#FAFDF2] border border-[#324E90]/20 text-xs focus:border-[#324E90] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={savingInvite}
                        className="min-h-[40px] px-4 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#CFD661]" />
                        Allow
                      </button>
                    </div>
                  </form>

                  <ul className="divide-y divide-[#324E90]/10 pt-2">
                    <li className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-mono font-semibold text-[#1B2D5B]">{primaryAdminEmail}</p>
                        <p className="text-[#4A628A]">Primary Owner · Full Admin</p>
                      </div>
                      <span className="text-[#324E90] font-semibold">Owner</span>
                    </li>
                    {allowlist.map((entry) => (
                      <li key={entry.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-mono font-semibold text-[#1B2D5B] truncate">{entry.email}</p>
                          <p className="text-[#4A628A]">{entry.label}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await removeVaultAllowlistEntry(entry.id);
                            setAllowlist((prev) => prev.filter((r) => r.id !== entry.id));
                            toast.info(`Removed ${entry.email}`);
                          }}
                          aria-label={`Revoke ${entry.email}`}
                          className="min-h-[34px] px-2.5 rounded-lg bg-red-50 text-red-700 font-semibold hover:bg-red-100"
                        >
                          Revoke
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Hidden Entry Guide & Passcode Rotation */}
                <div className="space-y-5">
                  <div className="rounded-2xl bg-white border border-[#324E90]/16 p-6 space-y-3">
                    <h2 className="font-display text-base font-bold text-[#1B2D5B]">
                      Private Owner Entry Passages ({PRIMARY_APP_DOMAIN})
                    </h2>
                    <ul className="space-y-2 text-xs text-[#4A628A] leading-relaxed">
                      <li>
                        <strong className="text-[#1B2D5B]">1. Subtle Clock Hold / Tap:</strong> Press &amp; hold the quiet live time (<span className="font-mono font-semibold text-[#324E90]">HH:MM</span>) in the footer or account menu for 1.2 seconds (or click it 3 times rapidly). On mirror domains it automatically redirects to <span className="font-mono font-semibold text-[#324E90]">https://{PRIMARY_APP_DOMAIN}</span>.
                      </li>
                      <li>
                        <strong className="text-[#1B2D5B]">2. Keyboard Shortcut:</strong> Press{' '}
                        <span className="font-mono font-semibold text-[#324E90]">Alt + Shift + 9</span>{' '}
                        anywhere inside SHAREX.
                      </li>
                      <li>
                        <strong className="text-[#1B2D5B]">3. Direct Owner-Only URLs:</strong>{' '}
                        <span className="font-mono text-[#324E90]">{HIDDEN_CMS_BASE}</span> (Admin CMS) and{' '}
                        <span className="font-mono text-[#324E90]">{HIDDEN_VAULT_BASE}</span> (Secret Chamber). Old paths <span className="font-mono">/cms</span> and <span className="font-mono">/vault</span> redirect silently to home.
                      </li>
                    </ul>
                  </div>

                  {vaultStatus?.source !== 'env' && (
                    <form
                      onSubmit={handleRotatePasscode}
                      className="rounded-2xl bg-white border border-[#324E90]/16 p-6 space-y-3"
                    >
                      <h2 className="font-display text-base font-bold text-[#1B2D5B]">
                        Change Secret Chamber Passcode
                      </h2>
                      <input
                        type="password"
                        value={curPass}
                        onChange={(e) => setCurPass(e.target.value)}
                        placeholder="Current passcode"
                        aria-label="Current passcode"
                        className="w-full h-10 px-3.5 rounded-xl bg-[#FAFDF2] border border-[#324E90]/20 text-xs focus:border-[#324E90] focus:outline-none"
                      />
                      <input
                        type="password"
                        value={newPass}
                        onChange={(e) => setNewPass(e.target.value)}
                        placeholder="New passcode (min 6 chars)"
                        aria-label="New passcode"
                        className="w-full h-10 px-3.5 rounded-xl bg-[#FAFDF2] border border-[#324E90]/20 text-xs focus:border-[#324E90] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={rotatingPass}
                        className="min-h-[40px] px-4 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold disabled:opacity-50"
                      >
                        {rotatingPass ? 'Updating...' : 'Update Passcode'}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      <DriveMediaLightbox
        file={previewFile}
        allFiles={driveItems}
        accessToken={accessToken}
        onSelectFile={setPreviewFile}
        onClose={() => setPreviewFile(null)}
        onAuthExpired={() => markTokenExpired()}
        connectedPeerCount={liveRoomPeers.length}
        onSendToConnectedDevices={
          liveRoomPeers.length > 0
            ? (f) => sendFiles([f], liveRoomPeers.map((p) => p.id))
            : undefined
        }
      />
    </div>
  );
}

export function AdminCmsPage() {
  return (
    <VaultLockGate
      title="SHAREX Admin CMS"
      subtitle="Unified management console for all connected devices, Google Drive files, photos, and videos."
    >
      <AdminCmsInner />
    </VaultLockGate>
  );
}
