import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Copy,
  FolderOpen,
  Link2,
  Loader2,
  Plus,
  QrCode,
  Settings,
  Terminal,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { SharexLogo } from '../components/common/SharexLogo';
import { ConnectDeviceModal } from '../components/connection/ConnectDeviceModal';
import { QrScannerModal } from '../components/connection/QrScannerModal';
import { ConnectedDevicesPanel } from '../components/devices/ConnectedDevicesPanel';
import { FileUploadZone } from '../components/upload/FileUploadZone';
import { TransferQueuePanel } from '../components/transfers/TransferQueuePanel';
import { TransfersPanel } from '../components/transfers/TransfersPanel';
import { EncryptedNotesPanel } from '../components/transfers/EncryptedNotesPanel';
import { SharedFilesystemPanel } from '../components/filesystem/SharedFilesystemPanel';
import { CommandConsolePanel } from '../components/console/CommandConsolePanel';
import { MediaPreviewModal } from '../components/preview/MediaPreviewModal';
import { SettingsDrawer } from '../components/layout/SettingsDrawer';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';
import { AccountHeaderControl } from '../components/auth/AccountHeaderControl';
import { useSharex } from '../contexts/SharexContext';
import { AppBackForwardControls, useAppNavigation } from '../contexts/AppNavigationContext';
import type { TransferItem } from '../types/sharex';
import { formatRoomCode, isValidRoomCode, normalizeRoomCode } from '../utils/protocol';
import { getRoomRoute, parseRoomTab, type RoomTabId } from '../utils/routeHistory';

type MobileTab = 'share' | 'files' | 'transfers' | 'console';

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return isDesktop;
}

export function RoomDashboardPage() {
  const { code: routeCode, tab: routeTab } = useParams<{ code: string; tab?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { registerLogoSecretTap } = useAppNavigation();
  const isDesktop = useIsDesktop();

  const {
    room,
    selfPeerId,
    isHost,
    pendingApprovalCode,
    peerLinks,
    transfers,
    localSharedFs,
    remoteSharedFs,
    wakeLockActive,
    getShareUrl,
    joinRoom,
    createRoom,
    leaveRoom,
  } = useSharex();

  const [joiningError, setJoiningError] = useState<string | null>(null);
  const [attemptingJoin, setAttemptingJoin] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [copiedHeaderCode, setCopiedHeaderCode] = useState(false);
  const [sidebarQrUrl, setSidebarQrUrl] = useState<string | null>(null);

  const desktopTab: RoomTabId = parseRoomTab(routeTab);
  const mobileTab: MobileTab =
    desktopTab === 'files'
      ? 'files'
      : desktopTab === 'console'
      ? 'console'
      : searchParams.get('view') === 'transfers'
      ? 'transfers'
      : 'share';

  const normalizedRouteCode = routeCode ? normalizeRoomCode(routeCode) : '';
  const shareUrl = getShareUrl();

  useEffect(() => {
    if (!room) return;
    let active = true;
    void QRCode.toDataURL(shareUrl, {
      width: 200,
      margin: 2,
      color: { dark: '#324E90', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setSidebarQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [room, shareUrl]);

  useEffect(() => {
    if (!normalizedRouteCode) return;
    if (room && room.code === normalizedRouteCode) return;
    if (pendingApprovalCode === normalizedRouteCode) return;
    if (!isValidRoomCode(normalizedRouteCode)) {
      setJoiningError('That room code is invalid. Ask the host for a fresh SHAREX link or code.');
      return;
    }

    let active = true;
    const token = searchParams.get('t') || undefined;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const fp = hashParams.get('fp') || undefined;

    setAttemptingJoin(true);
    setJoiningError(null);

    void joinRoom({
      roomCode: normalizedRouteCode,
      joinToken: token,
      expectedHostFingerprint: fp,
    })
      .catch((err) => {
        if (active) {
          setJoiningError(
            err instanceof Error ? err.message : 'Unable to connect to this room.'
          );
        }
      })
      .finally(() => {
        if (active) setAttemptingJoin(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedRouteCode]);

  const remotePeers = useMemo(
    () => (room ? room.peers.filter((p) => p.id !== selfPeerId) : []),
    [room, selfPeerId]
  );

  const pendingPeers = isHost && room ? room.pendingPeers : [];

  const connectedCount = useMemo(() => {
    return remotePeers.filter((p) => {
      const st = peerLinks[p.id]?.status;
      return st === 'connected' || st === 'relay';
    }).length;
  }, [remotePeers, peerLinks]);

  const activeTransferCount = useMemo(
    () =>
      transfers.filter((t) =>
        ['awaiting_approval', 'queued', 'transferring', 'paused', 'verifying'].includes(t.status)
      ).length,
    [transfers]
  );

  const sharedFolderCount = useMemo(() => {
    let count = localSharedFs ? 1 : 0;
    for (const peer of remotePeers) {
      if (remoteSharedFs[peer.id]) count += 1;
    }
    return count;
  }, [localSharedFs, remoteSharedFs, remotePeers]);

  const previewItem: TransferItem | null = useMemo(
    () => transfers.find((t) => t.id === previewItemId) || null,
    [transfers, previewItemId]
  );

  const headerStatusText = useMemo(() => {
    if (activeTransferCount > 0) return 'Transferring...';
    if (connectedCount > 0) {
      return `${connectedCount} ${connectedCount === 1 ? 'device' : 'devices'} connected`;
    }
    if (remotePeers.length > 0) return 'Connecting...';
    return 'Waiting for device';
  }, [activeTransferCount, connectedCount, remotePeers.length]);

  const handleCopyHeaderCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(formatRoomCode(room.code));
      setCopiedHeaderCode(true);
      toast.success(`Room code ${formatRoomCode(room.code)} copied`);
      window.setTimeout(() => setCopiedHeaderCode(false), 1600);
    } catch {
      toast.error('Unable to copy room code.');
    }
  };

  const handleCopyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Invite link copied');
    } catch {
      toast.error('Unable to copy link.');
    }
  };

  const handleJoinAnother = async (params: {
    roomCode: string;
    joinToken?: string;
    hostFingerprint?: string;
  }) => {
    const res = await joinRoom({
      roomCode: params.roomCode,
      joinToken: params.joinToken,
      expectedHostFingerprint: params.hostFingerprint,
    });
    setScannerOpen(false);
    const nextCode = res.status === 'joined' ? res.room.code : res.roomCode;
    navigate(getRoomRoute(nextCode, 'transfers'));
  };

  // Waiting for Host Approval State
  if (pendingApprovalCode) {
    return (
      <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col items-center justify-center p-5">
        <div className="max-w-md w-full rounded-2xl bg-white border border-[#324E90]/15 p-7 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#CFD661]/40 flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6 text-[#324E90]" />
          </div>
          <h1 className="font-display text-xl font-semibold text-[#1B2D5B]">
            Waiting for approval
          </h1>
          <p className="text-sm text-[#4A628A] leading-relaxed">
            Accept this device on the host for room{' '}
            <span className="font-mono font-semibold text-[#324E90]">
              {formatRoomCode(pendingApprovalCode)}
            </span>
            . Once trusted, it connects automatically next time.
          </p>
          <button
            type="button"
            onClick={async () => {
              await leaveRoom();
              navigate('/');
            }}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#FAFDF2] border border-[#324E90]/20 text-sm font-semibold text-[#1B2D5B] hover:border-[#324E90]"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // Joining / Error Fallback State
  if (!room) {
    return (
      <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col items-center justify-center p-5">
        <div className="max-w-md w-full rounded-2xl bg-white border border-[#324E90]/15 p-7 text-center space-y-4 shadow-sm">
          {attemptingJoin ? (
            <>
              <Loader2 className="w-8 h-8 text-[#324E90] animate-spin mx-auto" />
              <h1 className="font-display text-lg font-semibold text-[#1B2D5B]">
                Joining {formatRoomCode(normalizedRouteCode)}...
              </h1>
              <p className="text-sm text-[#4A628A]">Setting up encrypted connection.</p>
            </>
          ) : (
            <>
              <SharexLogo compact className="justify-center" />
              <h1 className="font-display text-xl font-semibold text-[#1B2D5B]">
                {joiningError ? 'Could not connect' : 'Session ended'}
              </h1>
              <p className="text-sm text-[#4A628A] leading-relaxed">
                {joiningError || 'This room is no longer active.'}
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={async () => {
                    const created = await createRoom();
                    navigate(getRoomRoute(created.code, 'transfers'));
                  }}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm hover:bg-[#263D73]"
                >
                  Start New Room
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAFDF2] border border-[#324E90]/20 text-[#1B2D5B] text-sm font-semibold"
                >
                  Back Home
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const formattedCode = formatRoomCode(room.code);
  const deviceBadgeCount = remotePeers.length + pendingPeers.length;

  return (
    <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col">
      {/* Clean Minimal Sticky Top Bar (52px mobile / 56px desktop) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#324E90]/12">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-[52px] lg:h-14 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: In-App Back/Forward + Brand + Quick Room Code */}
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
            <AppBackForwardControls />

            <button
              type="button"
              onClick={() => {
                registerLogoSecretTap();
              }}
              aria-label="SHAREX"
              className="shrink-0"
            >
              <SharexLogo compact hideWordmarkOnMobile />
            </button>

            <span aria-hidden="true" className="hidden sm:block h-4 w-px bg-[#324E90]/15 shrink-0" />

            <button
              type="button"
              onClick={() => void handleCopyHeaderCode()}
              aria-label={`Copy room code ${formattedCode}`}
              data-testid="room-code-value"
              className="min-h-[34px] px-2 sm:px-2.5 py-1 rounded-lg bg-[#FAFDF2] border border-[#324E90]/16 hover:border-[#324E90] inline-flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-mono font-bold text-[#324E90] transition-colors whitespace-nowrap shrink-0"
            >
              <span>{formattedCode}</span>
              {copiedHeaderCode ? (
                <Check className="w-3.5 h-3.5 text-[#324E90]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#53A2C7]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setConnectModalOpen(true)}
              className="hidden lg:inline-flex min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold text-[#4A628A] hover:text-[#324E90] hover:bg-[#FAFDF2] items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <QrCode className="w-3.5 h-3.5 text-[#53A2C7]" />
              <span>QR &amp; Pair</span>
            </button>
          </div>

          {/* Right: Quiet Status + Connect (Mobile) + Install (Desktop) + Account + Settings */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-xs mr-1">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  connectedCount > 0 ? 'bg-[#324E90]' : 'bg-[#53A2C7]/55'
                }`}
                aria-hidden="true"
              />
              <span
                data-testid="room-connection-status"
                className={`font-medium whitespace-nowrap ${
                  connectedCount > 0 ? 'text-[#1B2D5B]' : 'text-[#4A628A]'
                }`}
              >
                {headerStatusText}
              </span>
            </div>

            {/* Mobile QR / Devices quick sheet button */}
            {!isDesktop && (
              <button
                type="button"
                onClick={() => setConnectModalOpen(true)}
                aria-label="Connect device or show QR code"
                className="relative min-h-[38px] min-w-[38px] px-2 sm:px-2.5 rounded-xl bg-[#FAFDF2] border border-[#324E90]/18 text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <QrCode className="w-4 h-4 text-[#324E90]" />
                <span className="hidden sm:inline">Pair</span>
                {deviceBadgeCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#CFD661] text-[#1B2D5B] font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {deviceBadgeCount}
                  </span>
                )}
              </button>
            )}

            <div className="hidden md:block shrink-0">
              <PWAInstallButton variant="header" label="Install App" />
            </div>

            <AccountHeaderControl compact />

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open session settings"
              className="min-h-[38px] min-w-[38px] sm:px-3 rounded-xl bg-white border border-[#324E90]/16 text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
            >
              <Settings className="w-4 h-4 text-[#324E90]" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          </div>
        </div>
      </header>

      {/* Subtle Wake Lock notice during active transfers */}
      {wakeLockActive && (
        <div className="bg-[#CFD661]/40 border-b border-[#324E90]/12 px-4 py-1 text-center text-xs font-medium text-[#1B2D5B]">
          Keeping screen awake until transfers finish.
        </div>
      )}

      {/* Single-Mount Responsive Workspace */}
      {isDesktop ? (
        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-7 flex gap-7 items-start">
          {/* Calm Fixed Left Sidebar Rail */}
          <aside className="w-[272px] shrink-0 space-y-6">
            {/* Primary Workspace Navigation */}
            <div
              role="tablist"
              aria-label="Workspace mode"
              className="space-y-1"
            >
              {[
                {
                  id: 'transfers' as const,
                  label: 'Send & Transfers',
                  icon: ArrowLeftRight,
                  count: transfers.length,
                },
                {
                  id: 'files' as const,
                  label: 'Shared Folders',
                  icon: FolderOpen,
                  count: sharedFolderCount,
                },
                {
                  id: 'console' as const,
                  label: 'Command Console',
                  icon: Terminal,
                  count: 0,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = desktopTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => navigate(getRoomRoute(room.code, tab.id))}
                    className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-semibold flex items-center justify-between gap-2 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#324E90] text-[#FBFDD8]'
                        : 'text-[#4A628A] hover:bg-white hover:text-[#1B2D5B]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${active ? 'text-[#CFD661]' : 'text-[#53A2C7]'}`} />
                      <span>{tab.label}</span>
                    </span>
                    {tab.count > 0 && (
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          active ? 'text-[#CFD661]' : 'text-[#53A2C7]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <hr className="border-[#324E90]/12" />

            {/* Connected Devices & Compact QR Pairing */}
            <div className="space-y-4">
              <ConnectedDevicesPanel
                compact
                onOpenSecurityInfo={() => setSettingsOpen(true)}
              />

              {remotePeers.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#324E90]/14 p-4 space-y-3 text-center">
                  {sidebarQrUrl ? (
                    <img
                      src={sidebarQrUrl}
                      alt={`QR code for room ${formattedCode}`}
                      width={132}
                      height={132}
                      className="mx-auto rounded-lg"
                    />
                  ) : (
                    <div className="w-[132px] h-[132px] mx-auto rounded-lg bg-[#FAFDF2] flex items-center justify-center">
                      <QrCode className="w-7 h-7 text-[#324E90]/35" />
                    </div>
                  )}
                  <p className="text-xs text-[#4A628A]">
                    Scan on phone or enter{' '}
                    <span className="font-mono font-bold text-[#324E90]">{formattedCode}</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyInviteLink()}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#FAFDF2] border border-[#324E90]/16 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center gap-1 whitespace-nowrap"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#53A2C7]" />
                      <span>Copy Link</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#FAFDF2] border border-[#324E90]/16 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center gap-1 whitespace-nowrap"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#324E90]" />
                      <span>Join Room</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-white border border-[#324E90]/15 text-xs font-semibold text-[#324E90] hover:border-[#324E90] inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Pair another device</span>
                </button>
              )}
            </div>

            <hr className="border-[#324E90]/12" />

            {/* Compact Quick Clipboard */}
            <EncryptedNotesPanel compact />
          </aside>

          {/* Spacious Single-Focus Main Workspace */}
          <div className="flex-1 min-w-0">
            {desktopTab === 'transfers' && (
              <div className="space-y-6">
                <FileUploadZone />
                <TransferQueuePanel />
                <TransfersPanel onPreviewItem={(tx) => setPreviewItemId(tx.id)} />
              </div>
            )}

            {desktopTab === 'files' && <SharedFilesystemPanel />}

            {desktopTab === 'console' && <CommandConsolePanel />}
          </div>
        </main>
      ) : (
        <>
          {/* Mobile Main Area — Focused & Un-Overloaded */}
          <main className="flex-1 w-full max-w-xl mx-auto px-4 pt-4 pb-24 space-y-4">
            {/* Show incoming connection approval immediately on any mobile tab */}
            {pendingPeers.length > 0 && (
              <div className="rounded-2xl bg-white border border-[#324E90]/18 p-4">
                <ConnectedDevicesPanel compact />
              </div>
            )}

            {mobileTab === 'share' && (
              <div className="space-y-4">
                <FileUploadZone />
                <TransferQueuePanel />

                {/* Clean 1-Tap Pairing Prompt (replaces giant stacked QR wall) */}
                {remotePeers.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setConnectModalOpen(true)}
                    className="w-full rounded-2xl bg-white border border-[#324E90]/14 p-4 flex items-center justify-between gap-3 text-left hover:border-[#324E90] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#CFD661]/45 text-[#324E90] flex items-center justify-center shrink-0">
                        <QrCode className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1B2D5B]">
                          Connect a PC or phone
                        </p>
                        <p className="text-xs text-[#4A628A] truncate">
                          Tap to show QR code or scan another device
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#324E90] shrink-0">
                      {formattedCode}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConnectModalOpen(true)}
                    className="w-full rounded-xl bg-white border border-[#324E90]/12 px-4 py-3 flex items-center justify-between text-xs font-semibold text-[#1B2D5B]"
                  >
                    <span>
                      Connected to {remotePeers.map((p) => p.deviceName).join(', ')}
                    </span>
                    <span className="text-[#324E90] shrink-0 ml-2">Manage</span>
                  </button>
                )}
              </div>
            )}

            {mobileTab === 'files' && <SharedFilesystemPanel />}

            {mobileTab === 'transfers' && (
              <div className="space-y-5">
                <TransferQueuePanel />
                <TransfersPanel onPreviewItem={(tx) => setPreviewItemId(tx.id)} />
                <div className="pt-4 border-t border-[#324E90]/12">
                  <EncryptedNotesPanel compact />
                </div>
              </div>
            )}

            {mobileTab === 'console' && <CommandConsolePanel />}
          </main>

          {/* Clean 4-Tab Mobile Thumb Navigation (52 + 58 = 110px = 13% <= 15% cap) */}
          <nav
            aria-label="Mobile dashboard navigation"
            className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#324E90]/14 pb-safe"
          >
            <div className="grid grid-cols-4 h-[58px] max-w-xl mx-auto">
              {[
                { id: 'share' as const, label: 'Send', icon: Upload, badge: 0 },
                {
                  id: 'files' as const,
                  label: 'Files',
                  icon: FolderOpen,
                  badge: sharedFolderCount,
                },
                {
                  id: 'transfers' as const,
                  label: 'Transfers',
                  icon: ArrowLeftRight,
                  badge: transfers.length,
                },
                {
                  id: 'console' as const,
                  label: 'Console',
                  icon: Terminal,
                  badge: 0,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = mobileTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      if (tab.id === 'share') {
                        navigate(getRoomRoute(room.code, 'transfers'));
                      } else if (tab.id === 'transfers') {
                        navigate(`${getRoomRoute(room.code, 'transfers')}?view=transfers`);
                      } else {
                        navigate(getRoomRoute(room.code, tab.id));
                      }
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors ${
                      active ? 'text-[#324E90]' : 'text-[#4A628A]'
                    }`}
                  >
                    <span className="relative">
                      <Icon className="w-5 h-5" />
                      {tab.badge > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#CFD661] text-[#1B2D5B] text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
                          {tab.badge > 9 ? '9+' : tab.badge}
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] font-semibold leading-none">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      )}

      {/* Modals & Drawers */}
      <ConnectDeviceModal
        open={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        onOpenScanner={() => setScannerOpen(true)}
        onOpenSecurityInfo={() => setSettingsOpen(true)}
      />

      <MediaPreviewModal
        item={previewItem}
        allItems={transfers}
        onSelectItem={(tx) => setPreviewItemId(tx.id)}
        onClose={() => setPreviewItemId(null)}
      />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSessionEnded={() => navigate('/')}
      />

      <QrScannerModal
        open={scannerOpen}
        initialMode="scan"
        onClose={() => setScannerOpen(false)}
        onJoinSubmitted={handleJoinAnother}
      />
    </div>
  );
}
