import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Cloud,
  Database,
  Eye,
  EyeOff,
  Laptop,
  LayoutGrid,
  LogOut,
  Power,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Tablet,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSharex } from '../../contexts/SharexContext';
import { useGoogleAuth } from '../../contexts/GoogleAuthContext';
import { useUserSync } from '../../contexts/UserSyncContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { mediaCache, type CacheStats } from '../../utils/mediaCache';
import { formatBytes } from '../../utils/protocol';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  onSessionEnded: () => void;
}

export function SettingsDrawer({ open, onClose, onSessionEnded }: SettingsDrawerProps) {
  const {
    identity,
    room,
    selfPeerId,
    isHost,
    peerLinks,
    trustedDevices,
    settings,
    hasTurnConfigured,
    updateSettings,
    revokeTrustedDevice,
    disconnectAllPeers,
    endRoom,
    leaveRoom,
  } = useSharex();

  const navigate = useNavigate();
  const { user, accessToken, isAdmin, isLoggingIn, signIn, signOut } = useGoogleAuth();
  const { syncState, lastSyncedAt, recentHistory, syncNow } = useUserSync();
  const { isInstalled } = usePWAInstall();
  const [nameDraft, setNameDraft] = useState(settings.deviceName);
  const [savingName, setSavingName] = useState(false);
  const [revealKeys, setRevealKeys] = useState(false);
  const [cacheStats, setCacheStats] = useState<CacheStats>(() => mediaCache.getStats());
  const [clearingCache, setClearingCache] = useState(false);

  useEffect(() => {
    setNameDraft(settings.deviceName);
    if (!open) {
      setRevealKeys(false);
    } else {
      void mediaCache.refreshPersistentStats().then(setCacheStats);
    }
  }, [settings.deviceName, open]);

  const handleClearMediaCache = async () => {
    setClearingCache(true);
    try {
      await mediaCache.clearAll();
      setCacheStats(mediaCache.getStats());
      toast.success('Local media cache cleared');
    } finally {
      setClearingCache(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned || cleaned === settings.deviceName) return;
    setSavingName(true);
    try {
      await updateSettings({ deviceName: cleaned });
    } finally {
      setSavingName(false);
    }
  };

  const remotePeers = room ? room.peers.filter((p) => p.id !== selfPeerId) : [];

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-drawer-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#1B2D5B]/55 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-md bg-white border-l border-[#324E90]/20 h-full flex flex-col shadow-2xl text-[#1B2D5B]"
          >
            <div className="px-6 h-16 border-b border-[#324E90]/15 flex items-center justify-between shrink-0 bg-[#FBFDD8]/65">
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className="w-4 h-4 text-[#324E90]" />
                <h2 id="settings-drawer-title" className="font-display text-base font-semibold text-[#1B2D5B]">
                  Session &amp; Security Settings
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="min-h-[42px] min-w-[42px] -mr-2 rounded-xl text-[#4A628A] hover:text-[#1B2D5B] hover:bg-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-7">
              {/* Install as Desktop / Mobile App */}
              {!isInstalled && (
                <div className="rounded-xl bg-[#CFD661]/30 border border-[#324E90]/20 p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1B2D5B]">
                      Use SHAREX as an App
                    </h3>
                    <p className="text-xs text-[#324E90]/90 mt-0.5 leading-relaxed">
                      Install directly on your PC desktop or phone home screen for one-tap sharing.
                    </p>
                  </div>
                  <PWAInstallButton variant="settings" label="Install SHAREX App" />
                </div>
              )}

              {/* Rename Device */}
              <form onSubmit={handleRenameSubmit} className="space-y-2.5">
                <label
                  htmlFor="sharex-device-name-input"
                  className="block text-xs font-semibold text-[#4A628A]"
                >
                  Current device name
                </label>
                <div className="flex gap-2">
                  <input
                    id="sharex-device-name-input"
                    type="text"
                    maxLength={40}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="flex-1 h-11 px-3.5 rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/25 text-sm text-[#1B2D5B] focus:border-[#324E90] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingName || !nameDraft.trim() || nameDraft.trim() === settings.deviceName}
                    className="min-h-[44px] px-4 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-45 shrink-0"
                  >
                    <Check className="w-4 h-4 text-[#CFD661]" />
                    Save
                  </button>
                </div>
              </form>

              {/* Trusted Devices (Direct Auto-Connect) */}
              <div className="space-y-3 pt-5 border-t border-[#324E90]/15">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#4A628A]">
                    Trusted Devices ({trustedDevices.length})
                  </h3>
                  <span className="text-[11px] text-[#53A2C7] font-medium">Auto-connect enabled</span>
                </div>

                {trustedDevices.length === 0 ? (
                  <div className="rounded-xl bg-[#FBFDD8]/65 border border-dashed border-[#324E90]/20 p-3.5 text-xs text-[#4A628A] leading-relaxed">
                    No trusted devices saved yet. When a new device joins, choose{' '}
                    <strong className="text-[#1B2D5B]">Approve &amp; Trust</strong> so it connects directly next time without asking again.
                  </div>
                ) : (
                  <ul className="divide-y divide-[#324E90]/12 rounded-xl bg-[#FBFDD8]/65 border border-[#324E90]/18 px-3">
                    {trustedDevices.map((dev) => {
                      const Icon =
                        dev.deviceType === 'mobile'
                          ? Smartphone
                          : dev.deviceType === 'tablet'
                          ? Tablet
                          : Laptop;
                      return (
                        <li
                          key={dev.deviceId}
                          data-testid="trusted-device-item"
                          className="py-2.5 flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon className="w-4 h-4 text-[#324E90] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#1B2D5B] truncate">
                                {dev.deviceName}
                              </p>
                              <p className="text-[11px] text-[#4A628A]">
                                Trusted {new Date(dev.trustedAt).toLocaleDateString()}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void revokeTrustedDevice(dev.deviceId)}
                            aria-label={`Revoke trust for ${dev.deviceName}`}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white border border-[#324E90]/20 text-xs font-semibold text-red-700 hover:border-red-300 inline-flex items-center gap-1 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Revoke
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Transfer & Room Preferences */}
              <div className="space-y-3 pt-5 border-t border-[#324E90]/15">
                <h3 className="text-xs font-semibold text-[#4A628A]">Preferences</h3>

                <label className="flex items-start justify-between gap-4 cursor-pointer py-1.5">
                  <div>
                    <span className="block text-sm font-semibold text-[#1B2D5B]">
                      Auto-accept incoming files
                    </span>
                    <span className="block text-xs text-[#4A628A] mt-0.5">
                      Turn off to approve or decline every incoming file manually.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoAcceptTransfers}
                    onChange={(e) => void updateSettings({ autoAcceptTransfers: e.target.checked })}
                    className="mt-1 h-5 w-5 accent-[#324E90] rounded cursor-pointer shrink-0"
                  />
                </label>

                <label className="flex items-start justify-between gap-4 cursor-pointer py-1.5">
                  <div>
                    <span className="block text-sm font-semibold text-[#1B2D5B]">
                      Allow remote sandboxed console commands
                    </span>
                    <span className="block text-xs text-[#4A628A] mt-0.5">
                      Let connected peers run safe folder &amp; session commands (ls, cat, pull, ping) on this device.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.allowRemoteCommands}
                    onChange={(e) => void updateSettings({ allowRemoteCommands: e.target.checked })}
                    className="mt-1 h-5 w-5 accent-[#324E90] rounded cursor-pointer shrink-0"
                  />
                </label>

                {isHost && (
                  <>
                    <label className="flex items-start justify-between gap-4 cursor-pointer py-1.5">
                      <div>
                        <span className="block text-sm font-semibold text-[#1B2D5B]">
                          Require authorization for new devices
                        </span>
                        <span className="block text-xs text-[#4A628A] mt-0.5">
                          Unknown devices must be approved first; already trusted devices connect directly.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.requireHostApproval}
                        onChange={(e) =>
                          void updateSettings({ requireHostApproval: e.target.checked })
                        }
                        className="mt-1 h-5 w-5 accent-[#324E90] rounded cursor-pointer shrink-0"
                      />
                    </label>

                    <label className="flex items-start justify-between gap-4 cursor-pointer py-1.5">
                      <div>
                        <span className="block text-sm font-semibold text-[#1B2D5B]">
                          Discoverable on same Wi-Fi
                        </span>
                        <span className="block text-xs text-[#4A628A] mt-0.5">
                          Let devices on the same network spot this room for faster pairing.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.discoverableOnNetwork}
                        onChange={(e) =>
                          void updateSettings({ discoverableOnNetwork: e.target.checked })
                        }
                        className="mt-1 h-5 w-5 accent-[#324E90] rounded cursor-pointer shrink-0"
                      />
                    </label>
                  </>
                )}

                <label className="flex items-start justify-between gap-4 cursor-pointer py-1.5">
                  <div>
                    <span className="block text-sm font-semibold text-[#1B2D5B]">
                      Show technical connection details
                    </span>
                    <span className="block text-xs text-[#4A628A] mt-0.5">
                      Display WebRTC transport mode and ICE candidate state on device rows.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.showTechnicalDetails}
                    onChange={(e) =>
                      void updateSettings({ showTechnicalDetails: e.target.checked })
                    }
                    className="mt-1 h-5 w-5 accent-[#324E90] rounded cursor-pointer shrink-0"
                  />
                </label>
              </div>

              {/* Google Account, Cloud/Local Sync & Media Cache */}
              <div className="space-y-3 pt-5 border-t border-[#324E90]/15">
                <h3 className="text-xs font-semibold text-[#4A628A]">
                  Google Account, Cloud Sync &amp; Local Cache
                </h3>

                <div className="rounded-xl bg-[#FBFDD8]/65 border border-[#324E90]/18 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Cloud className="w-4 h-4 text-[#53A2C7] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1B2D5B] truncate">
                          {user?.email || 'Not signed in (localStorage only)'}
                        </p>
                        <p className="text-[11px] text-[#4A628A]">
                          {user
                            ? syncState === 'syncing'
                              ? 'Syncing settings & devices with Google...'
                              : lastSyncedAt
                              ? `Synced with Google + local (${new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
                              : accessToken
                              ? 'Google account & Drive read-only active'
                              : 'Google account signed in'
                            : 'Sign in with Google to sync across devices'}
                        </p>
                      </div>
                    </div>
                    {user ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate('/connect');
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-white border border-[#324E90]/20 text-xs font-semibold text-[#324E90] hover:border-[#324E90] shrink-0"
                      >
                        Drive Sync
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isLoggingIn}
                        onClick={() => void signIn({ enableCmsConsent: true })}
                        className="min-h-[34px] px-3 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73] disabled:opacity-55 shrink-0"
                      >
                        {isLoggingIn ? 'Signing in...' : 'Sign in'}
                      </button>
                    )}
                  </div>

                  {user && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#324E90]/12">
                      <span className="text-[11px] text-[#4A628A]">
                        Cloud + Local: {trustedDevices.length} trusted · {recentHistory.length} transfers
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={syncState === 'syncing'}
                          onClick={() => void syncNow()}
                          className="min-h-[30px] px-2.5 rounded-lg bg-white border border-[#324E90]/20 text-[11px] font-semibold text-[#324E90] hover:border-[#324E90] inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
                          <span>Sync Now</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void signOut()}
                          className="min-h-[30px] px-2.5 rounded-lg bg-white border border-red-200 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                        >
                          Sign out
                        </button>
                      </div>
                    </div>
                  )}

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate('/cms/devices');
                      }}
                      className="w-full min-h-[36px] px-3 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#263D73]"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 text-[#CFD661]" />
                      <span>Open Admin Device CMS</span>
                    </button>
                  )}

                  <div className="pt-2.5 border-t border-[#324E90]/12 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 text-xs text-[#4A628A]">
                      <Database className="w-3.5 h-3.5 text-[#53A2C7] shrink-0" />
                      <span className="truncate">
                        Cached:{' '}
                        <strong className="font-mono text-[#1B2D5B]">
                          {formatBytes(cacheStats.memoryBytes + cacheStats.persistentBytes)}
                        </strong>{' '}
                        ({cacheStats.memoryEntries + cacheStats.persistentEntries} items)
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={clearingCache}
                      onClick={() => void handleClearMediaCache()}
                      className="min-h-[32px] px-2.5 rounded-lg bg-white border border-[#324E90]/20 text-[11px] font-semibold text-[#1B2D5B] hover:border-[#324E90] disabled:opacity-50 shrink-0"
                    >
                      {clearingCache ? 'Clearing...' : 'Clear Cache'}
                    </button>
                  </div>
                </div>
              </div>

              {/* End-to-End Encryption Status (keys & codes hidden by default) */}
              <div className="space-y-3 pt-5 border-t border-[#324E90]/15">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#324E90]">
                    <ShieldCheck className="w-4 h-4 text-[#53A2C7]" />
                    <span>End-to-End Encryption</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRevealKeys((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4A628A] hover:text-[#324E90] transition-colors"
                  >
                    {revealKeys ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{revealKeys ? 'Hide verification' : 'Verify connection'}</span>
                  </button>
                </div>

                <div className="rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/18 p-4 space-y-3 text-xs">
                  <div>
                    <span className="block text-[#4A628A] mb-1">Key Privacy</span>
                    <span className="text-[#1B2D5B]">
                      Private keys stay strictly in browser memory and are never transmitted or displayed.
                    </span>
                  </div>

                  <div>
                    <span className="block text-[#4A628A] mb-1">Cipher Suite</span>
                    <span className="font-mono font-semibold text-[#1B2D5B]">
                      ECDH P-256 · HKDF-SHA-256 · AES-256-GCM
                    </span>
                  </div>

                  <div>
                    <span className="block text-[#4A628A] mb-1">NAT Traversal</span>
                    <span className="text-[#1B2D5B]">
                      {hasTurnConfigured
                        ? 'STUN + TURN relay configured'
                        : 'Public STUN + encrypted fallback relay'}
                    </span>
                  </div>

                  {revealKeys && (
                    <div className="pt-2 border-t border-[#324E90]/15 space-y-2.5">
                      <div>
                        <span className="block text-[#4A628A] mb-1">Public Key Fingerprint</span>
                        <span className="font-mono text-[#1B2D5B] break-all">
                          {identity?.fingerprint || 'Generating...'}
                        </span>
                      </div>

                      {remotePeers.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <span className="block text-[#4A628A]">Peer Verification Codes:</span>
                          {remotePeers.map((peer) => {
                            const link = peerLinks[peer.id];
                            return (
                              <div
                                key={peer.id}
                                className="flex items-center justify-between gap-2 py-1"
                              >
                                <span className="text-[#1B2D5B] font-medium truncate">{peer.deviceName}</span>
                                <span className="font-mono font-bold text-[#324E90] tabular-nums shrink-0">
                                  {link?.safetyCode || 'Negotiating...'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Session Controls */}
              <div className="space-y-2.5 pt-5 border-t border-[#324E90]/15">
                <h3 className="text-xs font-semibold text-[#4A628A] mb-2">Session Actions</h3>

                {isHost && remotePeers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void disconnectAllPeers()}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FBFDD8] border border-[#324E90]/25 text-[#1B2D5B] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:border-[#324E90] transition-colors"
                  >
                    <UserX className="w-4 h-4 text-[#324E90]" />
                    Disconnect All Devices
                  </button>
                )}

                {isHost ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await endRoom();
                      onClose();
                      onSessionEnded();
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-red-100 transition-colors"
                  >
                    <Power className="w-4 h-4" />
                    End Session
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      await leaveRoom();
                      onClose();
                      onSessionEnded();
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FBFDD8] border border-[#324E90]/25 text-[#1B2D5B] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:border-red-300 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    Leave Room
                  </button>
                )}
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
