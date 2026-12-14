import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ChevronRight,
  Database,
  Download,
  Eye,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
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
import { useContinuousSync } from '../contexts/ContinuousSyncContext';
import { useSharex } from '../contexts/SharexContext';
import {
  GoogleAuthExpiredError,
  fetchDriveMediaBlob,
  listDriveFiles,
  type DriveFileItem,
} from '../services/googleDriveClient';
import { mediaCache, type CacheStats } from '../utils/mediaCache';
import { formatBytes } from '../utils/protocol';
import {
  getHiddenCmsRoute,
  getHiddenVaultRoute,
  parseVaultSection,
  type VaultSectionId,
} from '../utils/routeHistory';

interface FolderCrumb {
  id: string;
  name: string;
}

function SecretChamberInner() {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const activeSection: VaultSectionId = parseVaultSection(section);

  const {
    isCheckingAuth,
    user,
    accessToken,
    isLoggingIn,
    authNotice,
    authErrorCode,
    unauthorizedHostname,
    isAdmin,
    isVaultEmailAllowed,
    primaryAdminEmail,
    signIn,
    signOut,
    markTokenExpired,
    lockVault,
  } = useGoogleAuth();
  const { runSyncCycle } = useContinuousSync();

  const { room, selfPeerId, sendFiles } = useSharex();

  const [folderTrail, setFolderTrail] = useState<FolderCrumb[]>([{ id: 'root', name: 'My Drive' }]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadedFromCache, setLoadedFromCache] = useState(false);
  const [cacheStats, setCacheStats] = useState<CacheStats>(() => mediaCache.getStats());
  const [previewFile, setPreviewFile] = useState<DriveFileItem | null>(null);
  const [syncingCms, setSyncingCms] = useState(false);

  const currentFolder = folderTrail[folderTrail.length - 1] || { id: 'root', name: 'My Drive' };

  const remotePeerIds = useMemo(
    () => (room ? room.peers.filter((p) => p.id !== selfPeerId).map((p) => p.id) : []),
    [room, selfPeerId]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery), 260);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadFiles = useCallback(
    async (bypassCache = false) => {
      if (!accessToken || !user || !isVaultEmailAllowed) return;
      setLoadingFiles(true);
      setLoadError(null);
      try {
        const res = await listDriveFiles({
          accessToken,
          mode: activeSection,
          folderId: currentFolder.id,
          searchQuery: debouncedSearch,
          bypassCache,
        });
        setFiles(res.files);
        setLoadedFromCache(res.fromCache);
        const stats = await mediaCache.refreshPersistentStats();
        setCacheStats(stats);
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          markTokenExpired(err.message);
          return;
        }
        setLoadError(err instanceof Error ? err.message : 'Unable to load Google Drive files.');
      } finally {
        setLoadingFiles(false);
      }
    },
    [accessToken, user, isVaultEmailAllowed, activeSection, currentFolder.id, debouncedSearch, markTokenExpired]
  );

  useEffect(() => {
    void loadFiles(false);
  }, [loadFiles]);

  const handleLockAndHide = async () => {
    await lockVault();
    toast.info('Secret Chamber locked and hidden');
    navigate('/', { replace: true });
  };

  const handleClearCache = async () => {
    await mediaCache.clearAll();
    setCacheStats(mediaCache.getStats());
    toast.success('Local Drive & media cache cleared');
  };

  const handleDirectDownload = async (file: DriveFileItem) => {
    if (!accessToken) return;
    try {
      toast.info(`Preparing ${file.name}...`);
      const res = await fetchDriveMediaBlob({ accessToken, file });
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
      toast.error(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleSyncToCms = async () => {
    if (!user) return;
    setSyncingCms(true);
    try {
      await runSyncCycle({ force: true, silent: false });
    } finally {
      setSyncingCms(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col">
      {/* Compact Chamber Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#324E90]/14">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AppBackForwardControls />
            <button type="button" onClick={() => navigate('/')} aria-label="SHAREX Home" className="shrink-0">
              <SharexLogo compact />
            </button>
            <span aria-hidden="true" className="h-4 w-px bg-[#324E90]/18 hidden sm:inline-block" />
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#324E90] whitespace-nowrap">
              <Lock className="w-3.5 h-3.5 text-[#53A2C7]" />
              Secret Chamber
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => navigate(getHiddenCmsRoute('devices'))}
                className="min-h-[36px] px-3 rounded-lg bg-[#CFD661] text-[#1B2D5B] border border-[#324E90]/20 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#c4cc50] whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Admin CMS</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLockAndHide()}
              className="min-h-[36px] px-3 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73] whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-[#CFD661]" />
              <span>Lock &amp; Hide</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {isCheckingAuth ? (
          <div className="py-16 flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-7 h-7 animate-spin text-[#324E90]" />
            <p className="text-sm text-[#4A628A]">Verifying Google authorization...</p>
          </div>
        ) : !user || !accessToken ? (
          /* Signed-Out Google Connect Gate (Zero fake/mocked data!) */
          <div className="max-w-lg mx-auto my-8 rounded-2xl bg-white border border-[#324E90]/18 p-7 sm:p-8 text-center space-y-5 shadow-xs">
            <div className="w-12 h-12 rounded-2xl bg-[#CFD661]/45 text-[#324E90] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-xl font-bold text-[#1B2D5B]">
                Connect Google Drive &amp; Photos
              </h1>
              <p className="text-sm text-[#4A628A] leading-relaxed">
                Chamber passcode verified. Sign in with{' '}
                <span className="font-mono font-semibold text-[#324E90]">{primaryAdminEmail}</span>{' '}
                (or an admin-invited Google account) to browse, cache, preview, and download private Google Drive files, photos, and videos.
              </p>
            </div>

            {authNotice && (
              <div className="text-left">
                <UnauthorizedDomainNotice
                  authNotice={authNotice}
                  authErrorCode={authErrorCode}
                  hostname={unauthorizedHostname}
                />
              </div>
            )}

            <div className="flex justify-center pt-1">
              <GoogleSignInButton
                onClick={() => void signIn({ enableCmsConsent: true })}
                loading={isLoggingIn}
                label={user ? 'Re-authorize Google Drive' : 'Sign in with Google'}
              />
            </div>

            <p className="text-xs text-[#4A628A]">
              Read-only access · Tokens stay strictly in browser memory
            </p>
          </div>
        ) : !isVaultEmailAllowed ? (
          /* Strict Allowlist Enforcement */
          <div className="max-w-lg mx-auto my-8 rounded-2xl bg-white border border-red-200 p-7 text-center space-y-4 shadow-xs">
            <ShieldAlert className="w-10 h-10 text-red-700 mx-auto" />
            <h1 className="font-display text-xl font-bold text-[#1B2D5B]">
              Account Not Invited to Secret Chamber
            </h1>
            <p className="text-sm text-[#4A628A] leading-relaxed">
              Signed in as <span className="font-mono text-[#1B2D5B]">{user.email}</span>. Only{' '}
              <span className="font-mono font-semibold text-[#324E90]">{primaryAdminEmail}</span> or accounts explicitly invited in Admin CMS can open this private filesystem.
            </p>
            <div className="flex items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void signOut()}
                className="min-h-[42px] px-4 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <LogOut className="w-4 h-4" />
                Switch Google Account
              </button>
              <button
                type="button"
                onClick={() => void handleLockAndHide()}
                className="min-h-[42px] px-4 rounded-xl bg-[#FAFDF2] border border-[#324E90]/20 text-xs font-semibold text-[#1B2D5B]"
              >
                Exit
              </button>
            </div>
          </div>
        ) : (
          /* Authenticated & Authorized Secret Chamber Workspace */
          <div className="space-y-6">
            {/* Top Workspace Header & Cache Controls */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#1B2D5B] tracking-tight">
                  Private Google Drive &amp; Media Vault
                </h1>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#4A628A] mt-1">
                  <span className="font-mono text-[#324E90] font-semibold">{user.email}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Cache: {cacheStats.hits} hits · {formatBytes(cacheStats.memoryBytes + cacheStats.persistentBytes)}
                  </span>
                  {loadedFromCache && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#324E90] font-medium">Served from cache</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loadingFiles}
                  onClick={() => void loadFiles(true)}
                  className="min-h-[38px] px-3 rounded-xl bg-white border border-[#324E90]/18 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#53A2C7] ${loadingFiles ? 'animate-spin' : ''}`} />
                  Refresh Live
                </button>
                <button
                  type="button"
                  disabled={syncingCms}
                  onClick={() => void handleSyncToCms()}
                  className="min-h-[38px] px-3 rounded-xl bg-white border border-[#324E90]/18 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <Database className="w-3.5 h-3.5 text-[#324E90]" />
                  {syncingCms ? 'Syncing...' : 'Sync to CMS'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearCache()}
                  aria-label="Clear local media cache"
                  className="min-h-[38px] px-3 rounded-xl bg-white border border-[#324E90]/18 text-xs font-semibold text-[#4A628A] hover:text-red-700 hover:border-red-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Cache
                </button>
              </div>
            </div>

            {/* Section Tabs + Live Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Secret Chamber sections"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#FBFDD8] border border-[#324E90]/18 self-start"
              >
                {(
                  [
                    { id: 'drive', label: 'Drive Files', icon: HardDrive },
                    { id: 'photos', label: 'Photos', icon: ImageIcon },
                    { id: 'videos', label: 'Videos', icon: Film },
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
                      onClick={() => {
                        setFolderTrail([{ id: 'root', name: 'My Drive' }]);
                        navigate(getHiddenVaultRoute(tab.id));
                      }}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#324E90] text-[#FBFDD8]'
                          : 'text-[#4A628A] hover:text-[#1B2D5B]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-[#4A628A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Drive files, photos, videos..."
                  aria-label="Search private Google Drive files"
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-[#324E90]/18 text-xs text-[#1B2D5B] placeholder:text-[#4A628A]/60 focus:border-[#324E90] focus:outline-none"
                />
              </div>
            </div>

            {/* Drive Folder Breadcrumbs */}
            {activeSection === 'drive' && !debouncedSearch && (
              <nav aria-label="Google Drive breadcrumbs" className="flex flex-wrap items-center gap-1 text-xs">
                {folderTrail.map((crumb, idx) => (
                  <React.Fragment key={crumb.id}>
                    {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[#53A2C7]" />}
                    <button
                      type="button"
                      onClick={() => setFolderTrail((prev) => prev.slice(0, idx + 1))}
                      className={`px-2 py-1 rounded-md font-semibold transition-colors ${
                        idx === folderTrail.length - 1
                          ? 'bg-[#CFD661]/45 text-[#1B2D5B]'
                          : 'text-[#4A628A] hover:text-[#324E90]'
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                ))}
              </nav>
            )}

            {/* Loading Skeleton / Error / Empty / Real Drive Items */}
            {loadingFiles ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-24 rounded-2xl bg-white border border-[#324E90]/12 p-4 animate-pulse flex items-center gap-3"
                  >
                    <div className="w-12 h-12 rounded-xl bg-[#324E90]/10 shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-3/4 rounded bg-[#324E90]/12" />
                      <div className="h-3 w-1/2 rounded bg-[#324E90]/8" />
                    </div>
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div
                role="alert"
                className="rounded-2xl bg-white border border-red-200 p-6 text-center space-y-3"
              >
                <p className="text-sm font-semibold text-red-700">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void loadFiles(true)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold"
                >
                  Retry
                </button>
              </div>
            ) : files.length === 0 ? (
              <div className="rounded-2xl bg-white border border-dashed border-[#324E90]/22 py-14 px-6 text-center space-y-2">
                <FolderOpen className="w-8 h-8 text-[#53A2C7] mx-auto" />
                <p className="text-sm font-semibold text-[#1B2D5B]">No matching files found</p>
                <p className="text-xs text-[#4A628A]">
                  {debouncedSearch
                    ? `No items in Google Drive matched "${debouncedSearch}".`
                    : 'This section has no files in the connected Google account.'}
                </p>
              </div>
            ) : activeSection === 'photos' || activeSection === 'videos' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {files.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-white border border-[#324E90]/16 hover:border-[#324E90] p-2.5 flex flex-col justify-between gap-2.5 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewFile(item)}
                      className="w-full text-left space-y-2 group"
                    >
                      <div className="relative aspect-video rounded-xl bg-[#FAFDF2] border border-[#324E90]/10 overflow-hidden flex items-center justify-center">
                        {item.thumbnailLink ? (
                          <img
                            src={item.thumbnailLink}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        ) : (
                          <FileTypeBadge
                            category={item.category === 'document' ? 'text' : item.category}
                            mimeType={item.mimeType}
                            fileName={item.name}
                            size="md"
                          />
                        )}
                        {item.category === 'video' && (
                          <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                            <span className="w-9 h-9 rounded-full bg-[#324E90]/90 text-[#CFD661] flex items-center justify-center">
                              <Play className="w-4 h-4 ml-0.5" />
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1B2D5B] truncate">{item.name}</p>
                        <p className="text-[11px] font-mono text-[#4A628A] tabular-nums">
                          {item.size > 0 ? formatBytes(item.size) : 'Media'}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewFile(item)}
                        className="flex-1 min-h-[34px] px-2 rounded-lg bg-[#324E90] text-[#FBFDD8] text-[11px] font-semibold inline-flex items-center justify-center gap-1 hover:bg-[#263D73]"
                      >
                        {item.category === 'video' ? (
                          <Play className="w-3 h-3 text-[#CFD661]" />
                        ) : (
                          <Eye className="w-3 h-3 text-[#CFD661]" />
                        )}
                        {item.category === 'video' ? 'Watch' : 'View'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDirectDownload(item)}
                        aria-label={`Download ${item.name}`}
                        className="min-h-[34px] w-9 rounded-lg bg-[#FAFDF2] border border-[#324E90]/18 text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center"
                      >
                        <Download className="w-3.5 h-3.5 text-[#53A2C7]" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <ul className="divide-y divide-[#324E90]/12 rounded-2xl bg-white border border-[#324E90]/16 px-4">
                {files.map((item) => (
                  <li key={item.id} className="py-3 flex items-center justify-between gap-3">
                    {item.isFolder ? (
                      <button
                        type="button"
                        onClick={() =>
                          setFolderTrail((prev) => [...prev, { id: item.id, name: item.name }])
                        }
                        className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                      >
                        <FileTypeBadge isDirectory fileName={item.name} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1B2D5B] group-hover:text-[#324E90] truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-[#4A628A]">Google Drive Folder</p>
                        </div>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewFile(item)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                        >
                          <FileTypeBadge
                            category={item.category === 'document' ? 'text' : item.category}
                            mimeType={item.mimeType}
                            fileName={item.name}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#1B2D5B] group-hover:text-[#324E90] truncate">
                              {item.name}
                            </p>
                            <p className="text-[11px] text-[#4A628A] font-mono tabular-nums truncate">
                              {item.size > 0 ? formatBytes(item.size) : 'Google Doc'}
                              {item.modifiedTime
                                ? ` · ${new Date(item.modifiedTime).toLocaleDateString()}`
                                : ''}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewFile(item)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73] whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#CFD661]" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDirectDownload(item)}
                            aria-label={`Download ${item.name}`}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#FAFDF2] border border-[#324E90]/18 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5 text-[#53A2C7]" />
                            <span className="hidden sm:inline">Download</span>
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </main>

      <DriveMediaLightbox
        file={previewFile}
        allFiles={files}
        accessToken={accessToken}
        onSelectFile={setPreviewFile}
        onClose={() => setPreviewFile(null)}
        onAuthExpired={() => markTokenExpired()}
        connectedPeerCount={remotePeerIds.length}
        onSendToConnectedDevices={
          remotePeerIds.length > 0 ? (f) => sendFiles([f], remotePeerIds) : undefined
        }
      />
    </div>
  );
}

export function SecretChamberPage() {
  return (
    <VaultLockGate
      title="Hidden Secret Chamber"
      subtitle="Restricted private Google Drive, photos, and videos workspace. Only authorized people who know the secret access method and passcode may enter."
    >
      <SecretChamberInner />
    </VaultLockGate>
  );
}
