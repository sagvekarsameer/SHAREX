import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  Clock,
  FolderOpen,
  Laptop,
  Loader2,
  QrCode,
  Settings,
  ShieldCheck,
  Smartphone,
  Tablet,
  Terminal,
  Upload,
  Users,
} from 'lucide-react';
import { SharexLogo } from '../components/common/SharexLogo';
import { RoomConnectionPanel } from '../components/connection/RoomConnectionPanel';
import { QrScannerModal } from '../components/connection/QrScannerModal';
import { ConnectedDevicesPanel } from '../components/devices/ConnectedDevicesPanel';
import { FileUploadZone } from '../components/upload/FileUploadZone';
import { TransfersPanel } from '../components/transfers/TransfersPanel';
import { EncryptedNotesPanel } from '../components/transfers/EncryptedNotesPanel';
import { SharedFilesystemPanel } from '../components/filesystem/SharedFilesystemPanel';
import { CommandConsolePanel } from '../components/console/CommandConsolePanel';
import { MediaPreviewModal } from '../components/preview/MediaPreviewModal';
import { SettingsDrawer } from '../components/layout/SettingsDrawer';
import { useSharex } from '../contexts/SharexContext';
import type { TransferItem } from '../types/sharex';
import { detectDeviceType, formatRoomCode, isValidRoomCode, normalizeRoomCode } from '../utils/protocol';

type DesktopWorkspaceTab = 'transfers' | 'files' | 'console';
type MobileTab = 'share' | 'transfers' | 'files' | 'console' | 'devices';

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
  const { code: routeCode } = useParams<{ code: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();

  const {
    room,
    selfPeerId,
    pendingApprovalCode,
    peerLinks,
    transfers,
    localSharedFs,
    remoteSharedFs,
    settings,
    wakeLockActive,
    joinRoom,
    createRoom,
    leaveRoom,
  } = useSharex();

  const [joiningError, setJoiningError] = useState<string | null>(null);
  const [attemptingJoin, setAttemptingJoin] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [desktopTab, setDesktopTab] = useState<DesktopWorkspaceTab>('transfers');
  const [mobileTab, setMobileTab] = useState<MobileTab>('share');

  const normalizedRouteCode = routeCode ? normalizeRoomCode(routeCode) : '';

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
    if (connectedCount > 0) return 'Ready to share';
    if (remotePeers.length > 0) return 'Connecting...';
    return 'Waiting for device';
  }, [activeTransferCount, connectedCount, remotePeers.length]);

  const deviceType = detectDeviceType();
  const SelfDeviceIcon =
    deviceType === 'mobile' ? Smartphone : deviceType === 'tablet' ? Tablet : Laptop;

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
    navigate(`/room/${res.status === 'joined' ? res.room.code : res.roomCode}`, {
      replace: true,
    });
  };

  // Waiting for Host Approval State
  if (pendingApprovalCode) {
    return (
      <div className="min-h-dvh bg-[#FBFDD8] text-[#1B2D5B] flex flex-col items-center justify-center p-5">
        <div className="max-w-md w-full rounded-2xl bg-white border border-[#324E90]/20 p-7 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#CFD661]/45 border border-[#324E90]/25 flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6 text-[#324E90]" />
          </div>
          <h1 className="font-display text-xl font-semibold text-[#1B2D5B]">
            Waiting for host approval
          </h1>
          <p className="text-sm text-[#4A628A] leading-relaxed">
            Room{' '}
            <span className="font-mono font-semibold text-[#324E90]">
              {formatRoomCode(pendingApprovalCode)}
            </span>{' '}
            requires authorization for new devices. Once approved and trusted, future connections will open automatically.
          </p>
          <button
            type="button"
            onClick={async () => {
              await leaveRoom();
              navigate('/');
            }}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#FBFDD8] border border-[#324E90]/25 text-sm font-semibold text-[#1B2D5B] hover:border-[#324E90]"
          >
            Cancel Request
          </button>
        </div>
      </div>
    );
  }

  // Joining / Error Fallback State
  if (!room) {
    return (
      <div className="min-h-dvh bg-[#FBFDD8] text-[#1B2D5B] flex flex-col items-center justify-center p-5">
        <div className="max-w-md w-full rounded-2xl bg-white border border-[#324E90]/20 p-7 text-center space-y-4 shadow-sm">
          {attemptingJoin ? (
            <>
              <Loader2 className="w-8 h-8 text-[#324E90] animate-spin mx-auto" />
              <h1 className="font-display text-lg font-semibold text-[#1B2D5B]">
                Joining room {formatRoomCode(normalizedRouteCode)}...
              </h1>
              <p className="text-sm text-[#4A628A]">
                Exchanging encryption keys and establishing connection.
              </p>
            </>
          ) : (
            <>
              <SharexLogo compact className="justify-center" />
              <h1 className="font-display text-xl font-semibold text-[#1B2D5B]">
                {joiningError ? 'Could not connect to room' : 'Session closed'}
              </h1>
              <p className="text-sm text-[#4A628A] leading-relaxed">
                {joiningError || 'This transfer room is no longer active.'}
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={async () => {
                    const created = await createRoom();
                    navigate(`/room/${created.code}`, { replace: true });
                  }}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm hover:bg-[#263D73]"
                >
                  Start New Room
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FBFDD8] border border-[#324E90]/25 text-[#1B2D5B] text-sm font-semibold"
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

  return (
    <div className="min-h-dvh bg-[#FBFDD8] text-[#1B2D5B] flex flex-col">
      {/* Unified Responsive Top Header (52px on mobile to honor <=15% sticky cap) */}
      <header className="sticky top-0 z-30 bg-[#FBFDD8]/94 backdrop-blur-md border-b border-[#324E90]/15">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-[52px] lg:h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              aria-label="SHAREX Home"
              className="shrink-0"
            >
              <SharexLogo compact />
            </button>
            <span
              aria-hidden="true"
              className="hidden sm:inline-block h-4 w-px bg-[#324E90]/20"
            />
            <span className="hidden sm:inline-flex items-center gap-1.5 text-sm text-[#4A628A] truncate">
              <SelfDeviceIcon className="w-4 h-4 text-[#53A2C7] shrink-0" />
              <span className="truncate max-w-[200px] font-medium">{settings.deviceName}</span>
            </span>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div className="flex items-center gap-2 text-xs sm:text-sm">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  connectedCount > 0 ? 'bg-[#324E90]' : 'bg-[#53A2C7]/50'
                }`}
                aria-hidden="true"
              />
              <span
                data-testid="room-connection-status"
                className={`font-semibold whitespace-nowrap ${
                  connectedCount > 0 ? 'text-[#1B2D5B]' : 'text-[#4A628A]'
                }`}
              >
                {headerStatusText}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open session settings"
              className="min-h-[40px] min-w-[40px] sm:px-3.5 rounded-xl bg-white border border-[#324E90]/20 text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center gap-2 text-xs font-semibold transition-colors"
            >
              <Settings className="w-4 h-4 text-[#324E90]" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          </div>
        </div>
      </header>

      {/* Subtle Wake Lock notice during active transfers */}
      {wakeLockActive && (
        <div className="bg-[#CFD661]/45 border-b border-[#324E90]/15 px-4 py-1.5 text-center text-xs font-medium text-[#1B2D5B]">
          Screen wake lock active — keep this tab open until transfers complete.
        </div>
      )}

      {/* Single-Mount Responsive Layout (eliminates duplicate DOM nodes between desktop & mobile) */}
      {isDesktop ? (
        <main className="flex-1 max-w-7xl w-full mx-auto px-8 py-8">
          <div className="grid grid-cols-12 gap-6 items-start">
            {/* Left Column: Connection + Devices + Encrypted Clipboard */}
            <div className="col-span-5 space-y-6">
              <RoomConnectionPanel onOpenScanner={() => setScannerOpen(true)} />
              <ConnectedDevicesPanel onOpenSecurityInfo={() => setSettingsOpen(true)} />
              <EncryptedNotesPanel />
            </div>

            {/* Right Column: Workspace Switcher + Active Tool Surface */}
            <div className="col-span-7 space-y-5">
              <div
                role="tablist"
                aria-label="Workspace mode"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-[#324E90]/18"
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
                      onClick={() => setDesktopTab(tab.id)}
                      className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#324E90] text-[#FBFDD8]'
                          : 'text-[#4A628A] hover:text-[#1B2D5B]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{tab.label}</span>
                      {tab.count > 0 && (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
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

              {desktopTab === 'transfers' && (
                <div className="space-y-6">
                  <FileUploadZone />
                  <TransfersPanel onPreviewItem={(tx) => setPreviewItemId(tx.id)} />
                </div>
              )}

              {desktopTab === 'files' && <SharedFilesystemPanel />}

              {desktopTab === 'console' && <CommandConsolePanel />}
            </div>
          </div>
        </main>
      ) : (
        <>
          <main className="flex-1 w-full max-w-xl mx-auto px-4 pt-4 pb-24 space-y-4">
            {mobileTab === 'share' && (
              <>
                <FileUploadZone />
                <RoomConnectionPanel compact onOpenScanner={() => setScannerOpen(true)} />
                <EncryptedNotesPanel />
              </>
            )}

            {mobileTab === 'transfers' && (
              <TransfersPanel onPreviewItem={(tx) => setPreviewItemId(tx.id)} />
            )}

            {mobileTab === 'files' && <SharedFilesystemPanel />}

            {mobileTab === 'console' && <CommandConsolePanel />}

            {mobileTab === 'devices' && (
              <>
                <ConnectedDevicesPanel onOpenSecurityInfo={() => setSettingsOpen(true)} />
                <div className="rounded-2xl bg-white border border-[#324E90]/18 p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs text-[#4A628A]">
                    <ShieldCheck className="w-4 h-4 text-[#53A2C7] shrink-0" />
                    <span>Room {formatRoomCode(room.code)} · E2EE active</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5 text-[#CFD661]" />
                    Scan QR
                  </button>
                </div>
              </>
            )}
          </main>

          {/* Mobile Ergonomic Bottom Navigation Bar (52+60 = 112px <= 15% of 844px) */}
          <nav
            aria-label="Mobile dashboard navigation"
            className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#324E90]/18 pb-safe"
          >
            <div className="grid grid-cols-5 h-[60px] max-w-xl mx-auto">
              {[
                { id: 'share' as const, label: 'Share', icon: Upload, badge: 0 },
                {
                  id: 'transfers' as const,
                  label: 'Transfers',
                  icon: ArrowLeftRight,
                  badge: transfers.length,
                },
                {
                  id: 'files' as const,
                  label: 'Files',
                  icon: FolderOpen,
                  badge: sharedFolderCount,
                },
                {
                  id: 'console' as const,
                  label: 'Console',
                  icon: Terminal,
                  badge: 0,
                },
                {
                  id: 'devices' as const,
                  label: 'Devices',
                  icon: Users,
                  badge: remotePeers.length + (room.pendingPeers?.length || 0),
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = mobileTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMobileTab(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors ${
                      active ? 'text-[#324E90]' : 'text-[#4A628A]'
                    }`}
                  >
                    <span className="relative">
                      <Icon className="w-5 h-5" />
                      {tab.badge > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#CFD661] text-[#1B2D5B] border border-[#324E90]/30 text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
                          {tab.badge > 9 ? '9+' : tab.badge}
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] font-semibold leading-none">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      )}

      {/* Modals & Drawers */}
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
