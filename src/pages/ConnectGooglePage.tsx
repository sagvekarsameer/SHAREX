import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Cloud,
  Database,
  FolderSync,
  Image as ImageIcon,
  Loader2,
  LogOut,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { toast } from 'sonner';
import { SharexLogo } from '../components/common/SharexLogo';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { AppBackForwardControls } from '../contexts/AppNavigationContext';
import { useGoogleAuth } from '../contexts/GoogleAuthContext';
import { useSharex } from '../contexts/SharexContext';
import { listDriveFiles } from '../services/googleDriveClient';
import { syncDeviceDriveCatalog } from '../services/cmsFirestoreService';

export function ConnectGooglePage() {
  const navigate = useNavigate();
  const { deviceId, settings } = useSharex();
  const {
    isCheckingAuth,
    user,
    accessToken,
    isLoggingIn,
    authNotice,
    isAdmin,
    cmsSyncConsent,
    primaryAdminEmail,
    signIn,
    signOut,
    setCmsSyncConsent,
  } = useGoogleAuth();

  const [consentChecked, setConsentChecked] = useState<boolean>(true);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [lastSyncedCount, setLastSyncedCount] = useState<number | null>(null);

  const handleConnectGoogle = async () => {
    const res = await signIn({ enableCmsConsent: consentChecked });
    if (res) {
      toast.success(`Connected Google account ${res.user.email || ''}`);
      if (consentChecked) {
        setSyncingCatalog(true);
        try {
          const driveRes = await listDriveFiles({
            accessToken: res.accessToken,
            mode: 'drive',
            folderId: 'root',
            pageSize: 35,
            bypassCache: true,
          });
          const count = await syncDeviceDriveCatalog({
            user: res.user,
            deviceId,
            files: driveRes.files,
          });
          setLastSyncedCount(count);
          toast.success(`Device enrolled & ${count} files indexed into cache`);
        } catch {
          // Non-fatal; device record is already enrolled
        } finally {
          setSyncingCatalog(false);
        }
      }
    }
  };

  const handleManualSync = async () => {
    if (!user || !accessToken) {
      await handleConnectGoogle();
      return;
    }
    setSyncingCatalog(true);
    try {
      const [driveRes, photoRes] = await Promise.all([
        listDriveFiles({
          accessToken,
          mode: 'drive',
          folderId: 'root',
          pageSize: 25,
          bypassCache: true,
        }),
        listDriveFiles({
          accessToken,
          mode: 'photos',
          pageSize: 20,
          bypassCache: true,
        }),
      ]);
      const dedup = new Map<string, (typeof driveRes.files)[number]>();
      for (const f of [...photoRes.files, ...driveRes.files]) {
        if (!f.isFolder) dedup.set(f.id, f);
      }
      const count = await syncDeviceDriveCatalog({
        user,
        deviceId,
        files: Array.from(dedup.values()),
      });
      setLastSyncedCount(count);
      toast.success(`Synced ${count} Drive & Photos items to your device registry`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to sync right now.');
    } finally {
      setSyncingCatalog(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#324E90]/12">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AppBackForwardControls />
            <button type="button" onClick={() => navigate('/')} aria-label="SHAREX Home">
              <SharexLogo compact />
            </button>
          </div>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[36px] px-3 rounded-lg bg-[#FAFDF2] border border-[#324E90]/18 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] whitespace-nowrap"
          >
            Back to Sharing
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-5 py-8 sm:py-12 space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#324E90]">
            <ShieldCheck className="w-4 h-4 text-[#53A2C7]" />
            <span>Device Permissions &amp; Google Account Sync</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1B2D5B] text-balance">
            Connect Google Drive &amp; Photos on {settings.deviceName}
          </h1>
          <p className="text-sm text-[#4A628A] leading-relaxed">
            Grant read-only Google Drive and Google Photos permission on this device so your own connected devices can cache, view, and download files securely. Recommended account:{' '}
            <span className="font-mono font-semibold text-[#324E90]">{primaryAdminEmail}</span>.
          </p>
        </div>

        {isCheckingAuth ? (
          <div className="rounded-2xl bg-white border border-[#324E90]/16 p-8 flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-7 h-7 animate-spin text-[#324E90]" />
            <p className="text-sm text-[#4A628A]">Checking Google connection status...</p>
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-[#324E90]/18 p-6 sm:p-7 space-y-6 shadow-xs">
            {/* Permission Scope Transparency */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#FAFDF2] border border-[#324E90]/12 p-3.5 space-y-1">
                <Cloud className="w-4 h-4 text-[#324E90]" />
                <p className="text-xs font-semibold text-[#1B2D5B]">Google Drive (Read-Only)</p>
                <p className="text-[11px] text-[#4A628A] leading-relaxed">
                  Browse folders, preview documents, and download files without modifying Drive.
                </p>
              </div>
              <div className="rounded-xl bg-[#FAFDF2] border border-[#324E90]/12 p-3.5 space-y-1">
                <ImageIcon className="w-4 h-4 text-[#53A2C7]" />
                <p className="text-xs font-semibold text-[#1B2D5B]">Photos &amp; Videos</p>
                <p className="text-[11px] text-[#4A628A] leading-relaxed">
                  Stream photos and videos with local IndexedDB caching for instant reopen.
                </p>
              </div>
              <div className="rounded-xl bg-[#FAFDF2] border border-[#324E90]/12 p-3.5 space-y-1">
                <Smartphone className="w-4 h-4 text-[#324E90]" />
                <p className="text-xs font-semibold text-[#1B2D5B]">Device Registry</p>
                <p className="text-[11px] text-[#4A628A] leading-relaxed">
                  Enroll this phone or PC into your private Admin CMS with explicit consent.
                </p>
              </div>
            </div>

            {/* Explicit Opt-in Consent Toggle */}
            <label className="flex items-start justify-between gap-4 p-4 rounded-xl bg-[#FBFDD8]/60 border border-[#324E90]/18 cursor-pointer">
              <div>
                <span className="block text-sm font-semibold text-[#1B2D5B]">
                  Allow Admin CMS device registration &amp; catalog sync
                </span>
                <span className="block text-xs text-[#4A628A] mt-0.5 leading-relaxed">
                  Records this device&apos;s name, online status, and file metadata in Firebase so the verified admin ({primaryAdminEmail}) can view and download media from one place. Access tokens stay strictly in browser memory.
                </span>
              </div>
              <input
                type="checkbox"
                checked={user ? cmsSyncConsent : consentChecked}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setConsentChecked(checked);
                  if (user) {
                    void setCmsSyncConsent(checked);
                  }
                }}
                className="mt-1 h-5 w-5 accent-[#324E90] rounded cursor-pointer shrink-0"
              />
            </label>

            {authNotice && (
              <p
                role="alert"
                className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3"
              >
                {authNotice}
              </p>
            )}

            {user && accessToken ? (
              <div className="space-y-4 pt-2 border-t border-[#324E90]/12">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#324E90] text-[#CFD661] flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1B2D5B] truncate">
                        {user.displayName || user.email}
                      </p>
                      <p className="text-xs text-[#4A628A] font-mono truncate">
                        {user.email} · Drive &amp; Photos active
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="min-h-[38px] px-3 rounded-lg bg-white border border-[#324E90]/20 text-xs font-semibold text-red-700 hover:border-red-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Disconnect
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={syncingCatalog}
                    onClick={() => void handleManualSync()}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-sm font-semibold hover:bg-[#263D73] inline-flex items-center gap-2 disabled:opacity-60 whitespace-nowrap"
                  >
                    {syncingCatalog ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FolderSync className="w-4 h-4 text-[#CFD661]" />
                    )}
                    <span>{syncingCatalog ? 'Syncing Catalog...' : 'Sync Drive & Photos Now'}</span>
                  </button>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => navigate('/cms/devices')}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#CFD661] text-[#1B2D5B] border border-[#324E90]/20 text-sm font-bold inline-flex items-center gap-2 hover:bg-[#c4cc50] whitespace-nowrap"
                    >
                      <Database className="w-4 h-4" />
                      <span>Open Admin CMS</span>
                    </button>
                  )}
                </div>

                {lastSyncedCount !== null && (
                  <p className="text-xs text-[#4A628A]">
                    Last synced <strong className="text-[#1B2D5B]">{lastSyncedCount}</strong> files and media items for this device.
                  </p>
                )}
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t border-[#324E90]/12">
                <p className="text-xs text-[#4A628A]">
                  {user && !accessToken
                    ? `Signed in as ${user.email}. Re-confirm Google sign-in to refresh Drive & Photos access in memory.`
                    : 'Sign in with Google to grant Drive & Photos permission on this device.'}
                </p>
                <GoogleSignInButton
                  onClick={() => void handleConnectGoogle()}
                  loading={isLoggingIn}
                  label={user ? 'Refresh Google Drive Access' : 'Sign in with Google'}
                />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
