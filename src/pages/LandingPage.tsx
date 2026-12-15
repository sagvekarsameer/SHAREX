import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Globe,
  KeyRound,
  Laptop,
  QrCode,
  ShieldCheck,
  Smartphone,
  Waves,
  Wifi,
} from 'lucide-react';
import { toast } from 'sonner';
import { SharexLogo } from '../components/common/SharexLogo';
import { SilentClockTrigger } from '../components/common/SilentClockTrigger';
import { HeroTransferVisual } from '../components/landing/HeroTransferVisual';
import { QrScannerModal } from '../components/connection/QrScannerModal';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';
import { AccountHeaderControl } from '../components/auth/AccountHeaderControl';
import { useSharex } from '../contexts/SharexContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { detectDeviceType, formatRoomCode } from '../utils/protocol';
import { getRoomRoute } from '../utils/routeHistory';
import {
  CREATOR_NAME,
  CREATOR_WEBSITE_LABEL,
  CREATOR_WEBSITE_URL,
  PRIVACY_POLICY_PATH,
  TERMS_OF_SERVICE_PATH,
} from '../utils/legalLinks';

export function LandingPage() {
  const navigate = useNavigate();
  const {
    socketConnected,
    createRoom,
    joinRoom,
    nearbyRooms,
    refreshNearbyRooms,
    settings,
    trustedDevices,
  } = useSharex();
  const { isInstalled } = usePWAInstall();

  const [creating, setCreating] = useState(false);
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinModalMode, setJoinModalMode] = useState<'code' | 'scan'>('code');

  useEffect(() => {
    if (!socketConnected) return;
    void refreshNearbyRooms();
    const timer = window.setInterval(() => {
      void refreshNearbyRooms();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [socketConnected, refreshNearbyRooms]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      void handleStartSharing();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartSharing = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const created = await createRoom();
      navigate(getRoomRoute(created.code, 'transfers'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to start a sharing room.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinSubmitted = async (params: {
    roomCode: string;
    joinToken?: string;
    hostFingerprint?: string;
  }) => {
    const res = await joinRoom({
      roomCode: params.roomCode,
      joinToken: params.joinToken,
      expectedHostFingerprint: params.hostFingerprint,
    });
    setJoinModalOpen(false);
    if (res.status === 'joined') {
      navigate(getRoomRoute(res.room.code, 'transfers'));
    } else {
      navigate(getRoomRoute(res.roomCode, 'transfers'));
    }
  };

  const deviceType = detectDeviceType();
  const SelfDeviceIcon = deviceType === 'mobile' ? Smartphone : Laptop;

  // Installed Desktop / Mobile Standalone App Launcher (clean, zero-marketing direct UI)
  if (isInstalled) {
    return (
      <div
        data-testid="standalone-app-launcher"
        className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col"
      >
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#324E90]/12">
          <div className="max-w-xl mx-auto px-5 h-14 flex items-center justify-between gap-4">
            <div className="shrink-0">
              <SharexLogo compact />
            </div>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-xs font-medium text-[#4A628A] min-w-0">
                <SelfDeviceIcon className="w-4 h-4 text-[#53A2C7] shrink-0" />
                <span className="truncate max-w-[140px]">{settings.deviceName}</span>
              </div>
              <AccountHeaderControl compact />
            </div>
          </div>
        </header>

        <main className="flex-1 flex flex-col justify-center max-w-xl w-full mx-auto px-5 py-8 space-y-6">
          <div className="rounded-2xl bg-white border border-[#324E90]/18 p-6 sm:p-8 shadow-sm space-y-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#324E90]">
                <ShieldCheck className="w-4 h-4 text-[#53A2C7]" />
                <span>Encrypted · Ready to connect</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1B2D5B]">
                Share across your devices
              </h1>
              <p className="text-sm text-[#4A628A] leading-relaxed">
                Start a room to send files, watch videos directly, browse shared folders, or run remote commands.
              </p>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleStartSharing()}
                className="w-full min-h-[52px] px-5 py-3.5 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-base inline-flex items-center justify-center gap-2 hover:bg-[#263D73] active:scale-[0.98] transition-all disabled:opacity-60"
              >
                <span>{creating ? 'Opening Room...' : 'Start Sharing'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <Link
                to="/easy-share"
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#CFD661]/55 border border-[#324E90]/22 text-[#1B2D5B] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[#CFD661]/75 transition-colors whitespace-nowrap"
              >
                <Waves className="w-4 h-4 text-[#324E90] shrink-0" />
                <span>Easy Share Radar (No Sign-In)</span>
              </Link>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setJoinModalMode('code');
                    setJoinModalOpen(true);
                  }}
                  className="min-h-[48px] px-3 py-3 rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/22 text-[#1B2D5B] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:border-[#324E90] transition-colors whitespace-nowrap"
                >
                  <KeyRound className="w-4 h-4 text-[#53A2C7] shrink-0" />
                  <span>Join with Code</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setJoinModalMode('scan');
                    setJoinModalOpen(true);
                  }}
                  className="min-h-[48px] px-3 py-3 rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/22 text-[#1B2D5B] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:border-[#324E90] transition-colors whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4 text-[#53A2C7] shrink-0" />
                  <span>Scan QR</span>
                </button>
              </div>
            </div>

            {nearbyRooms.length > 0 && (
              <div className="pt-4 border-t border-[#324E90]/15 space-y-2.5">
                <p className="text-xs font-semibold text-[#4A628A] flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-[#53A2C7]" />
                  <span>Nearby on this Wi-Fi</span>
                </p>
                <div className="space-y-2">
                  {nearbyRooms.slice(0, 3).map((near) => (
                    <div
                      key={near.code}
                      className="p-3 rounded-xl bg-[#FBFDD8]/75 border border-[#53A2C7]/60 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1B2D5B] truncate">
                          {near.hostDeviceName}
                        </p>
                        <p className="font-mono text-xs text-[#324E90]">
                          {formatRoomCode(near.code)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleJoinSubmitted({ roomCode: near.code })}
                        className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#CFD661] text-[#1B2D5B] border border-[#324E90]/25 text-xs font-bold whitespace-nowrap shrink-0 hover:bg-[#c4cc50]"
                      >
                        Connect
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <p className="text-center text-xs text-[#4A628A]">
            {trustedDevices.length > 0
              ? `${trustedDevices.length} trusted ${trustedDevices.length === 1 ? 'device' : 'devices'} saved for direct auto-connect`
              : 'Approve your phone or PC once to auto-connect next time'}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-[#4A628A]">
            <Link to={PRIVACY_POLICY_PATH} className="hover:text-[#324E90] transition-colors">
              Privacy Policy
            </Link>
            <span aria-hidden="true" className="text-[#53A2C7]">
              ·
            </span>
            <Link to={TERMS_OF_SERVICE_PATH} className="hover:text-[#324E90] transition-colors">
              Terms of Service
            </Link>
            <span aria-hidden="true" className="text-[#53A2C7]">
              ·
            </span>
            <span>
              Made by{' '}
              <a
                href={CREATOR_WEBSITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[#324E90] hover:text-[#1B2D5B] underline underline-offset-2"
              >
                {CREATOR_NAME} ({CREATOR_WEBSITE_LABEL})
              </a>
            </span>
          </div>
        </main>

        <QrScannerModal
          open={joinModalOpen}
          initialMode={joinModalMode}
          onClose={() => setJoinModalOpen(false)}
          onJoinSubmitted={handleJoinSubmitted}
        />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/94 backdrop-blur-md border-b border-[#324E90]/12">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a href="#top" aria-label="SHAREX Home" className="shrink-0">
            <SharexLogo />
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4A628A]"
          >
            <Link
              to="/easy-share"
              className="text-[#324E90] font-semibold hover:text-[#1B2D5B] transition-colors whitespace-nowrap shrink-0"
            >
              Easy Share
            </Link>
            <a
              href="#get-app"
              className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0"
            >
              PC &amp; Mobile App
            </a>
            <a
              href="#how-it-works"
              className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <button
              type="button"
              onClick={() => {
                setJoinModalMode('code');
                setJoinModalOpen(true);
              }}
              className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0"
            >
              Join Room
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <AccountHeaderControl />
            <button
              type="button"
              disabled={creating}
              onClick={() => void handleStartSharing()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#324E90] text-[#FBFDD8] text-sm font-semibold hover:bg-[#263D73] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {creating ? 'Starting...' : 'Start Sharing'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* SIMPLIFIED HERO SECTION */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-10 pb-14 sm:pt-16 sm:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex flex-col justify-center"
            >
              <div className="flex items-center gap-2 text-sm text-[#324E90] font-semibold mb-4">
                <ShieldCheck className="w-4 h-4 text-[#53A2C7] shrink-0" />
                <span>PC · Mobile App · Web</span>
                <span aria-hidden="true" className="text-[#53A2C7]">
                  ·
                </span>
                <span className="text-[#4A628A] font-medium">End-to-end encrypted</span>
              </div>

              <h1 className="font-display text-[clamp(2.25rem,4.3vw,3.65rem)] font-bold tracking-tight leading-[1.08] text-[#1B2D5B] text-balance mb-5">
                Share files between PC and mobile in seconds.
              </h1>

              <p className="text-base sm:text-lg text-[#4A628A] leading-relaxed max-w-xl mb-8">
                Send files fast, watch videos and photos directly without waiting, browse shared folders both ways, and install SHAREX as a clean desktop or mobile app.
              </p>

              {/* Desktop Action Row */}
              <div className="hidden sm:flex flex-wrap items-center gap-3 mb-7">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void handleStartSharing()}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#263D73] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <span>{creating ? 'Creating Room...' : 'Start Sharing'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <Link
                  to="/easy-share"
                  className="min-h-[48px] px-5 py-3 rounded-xl bg-[#CFD661]/55 border border-[#324E90]/25 text-[#1B2D5B] font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#CFD661]/80 transition-colors whitespace-nowrap shrink-0"
                >
                  <Waves className="w-4 h-4 text-[#324E90]" />
                  <span>Easy Share</span>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    setJoinModalMode('code');
                    setJoinModalOpen(true);
                  }}
                  className="min-h-[48px] px-5 py-3 rounded-xl bg-white border border-[#324E90]/25 text-[#1B2D5B] font-semibold text-sm inline-flex items-center gap-2 hover:border-[#324E90] transition-colors whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-4 h-4 text-[#53A2C7]" />
                  <span>Join with Code</span>
                </button>

                <PWAInstallButton variant="inline" label="Install App" className="min-h-[48px]" />
              </div>

              {/* Mobile-First Action Stack */}
              <div className="flex sm:hidden flex-col gap-3 mb-7">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void handleStartSharing()}
                  className="w-full min-h-[52px] px-5 py-3.5 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-base inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60"
                >
                  <span>{creating ? 'Creating Room...' : 'Start Sharing'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <Link
                  to="/easy-share"
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#CFD661]/55 border border-[#324E90]/25 text-[#1B2D5B] font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Waves className="w-4 h-4 text-[#324E90]" />
                  <span>Easy Share Radar (No Sign-In)</span>
                </Link>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setJoinModalMode('code');
                      setJoinModalOpen(true);
                    }}
                    className="min-h-[48px] px-4 py-3 rounded-xl bg-white border border-[#324E90]/25 text-[#1B2D5B] font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <KeyRound className="w-4 h-4 text-[#53A2C7]" />
                    <span>Join with Code</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setJoinModalMode('scan');
                      setJoinModalOpen(true);
                    }}
                    className="min-h-[48px] px-4 py-3 rounded-xl bg-white border border-[#324E90]/25 text-[#1B2D5B] font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <QrCode className="w-4 h-4 text-[#53A2C7]" />
                    <span>Scan QR</span>
                  </button>
                </div>

                <PWAInstallButton
                  variant="inline"
                  label="Install Mobile App"
                  className="w-full min-h-[48px]"
                />
              </div>

              {/* Same-network quick connect banner */}
              {nearbyRooms.length > 0 && (
                <div className="mb-6 p-3.5 rounded-xl bg-white border border-[#53A2C7] flex items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <Wifi className="w-4 h-4 text-[#53A2C7] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs text-[#4A628A]">Nearby room on this Wi-Fi</p>
                      <p className="text-sm font-semibold text-[#1B2D5B] truncate">
                        {nearbyRooms[0].hostDeviceName} ·{' '}
                        <span className="font-mono text-[#324E90]">
                          {formatRoomCode(nearbyRooms[0].code)}
                        </span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleJoinSubmitted({ roomCode: nearbyRooms[0].code })}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#CFD661] text-[#1B2D5B] border border-[#324E90]/25 text-xs font-bold whitespace-nowrap shrink-0 hover:bg-[#c4cc50]"
                  >
                    Connect
                  </button>
                </div>
              )}

              {/* Quiet capability line */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#4A628A]">
                <span>No sign-up required</span>
                <span aria-hidden="true" className="text-[#53A2C7]">
                  ·
                </span>
                <span>Direct video &amp; photo viewer</span>
                <span aria-hidden="true" className="hidden sm:inline text-[#53A2C7]">
                  ·
                </span>
                <span className="w-full sm:w-auto">Approve once to auto-connect</span>
              </div>
            </motion.div>

            {/* Right Interactive Transfer Visual */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex"
            >
              <HeroTransferVisual />
            </motion.div>
          </div>
        </section>

        {/* USE EVERYWHERE: PC, MOBILE APP & WEB */}
        <section id="get-app" className="border-t border-[#324E90]/15 py-14 sm:py-20">
          <div className="max-w-7xl mx-auto px-5 sm:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
              <div className="max-w-xl">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1B2D5B] tracking-tight mb-2">
                  One simple app for PC, Mobile, and Web
                </h2>
                <p className="text-sm sm:text-base text-[#4A628A]">
                  Use SHAREX right in your browser or install it directly onto your computer or phone home screen.
                </p>
              </div>
              <PWAInstallButton variant="inline" label="Install on This Device" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="rounded-2xl bg-white border border-[#324E90]/16 p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#324E90] text-[#CFD661] flex items-center justify-center">
                  <Laptop className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#1B2D5B]">
                  PC &amp; Mac Desktop App
                </h3>
                <p className="text-sm text-[#4A628A] leading-relaxed">
                  Install to your Start Menu, Desktop, or Dock to launch in its own distraction-free window with drag-and-drop sharing and folders.
                </p>
              </div>

              <div className="rounded-2xl bg-[#CFD661]/35 border border-[#324E90]/20 p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#324E90] text-[#FBFDD8] flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#1B2D5B]">
                  Android &amp; iPhone App
                </h3>
                <p className="text-sm text-[#324E90]/90 leading-relaxed">
                  Add to your phone Home Screen for full-screen mobile controls, instant QR scanning, and direct video &amp; photo playback.
                </p>
              </div>

              <div className="rounded-2xl bg-white border border-[#324E90]/16 p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#53A2C7]/20 text-[#324E90] flex items-center justify-center">
                  <Globe className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#1B2D5B]">
                  Instant Web Access
                </h3>
                <p className="text-sm text-[#4A628A] leading-relaxed">
                  Open SHAREX on any guest laptop or phone browser with zero installs—trusted devices reconnect automatically without extra prompts.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* SIMPLE 3-STEP HOW IT WORKS */}
        <section id="how-it-works" className="border-t border-[#324E90]/15 py-14 sm:py-20">
          <div className="max-w-7xl mx-auto px-5 sm:px-8">
            <div className="max-w-xl mb-10">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1B2D5B] tracking-tight mb-2">
                Simple three-step sharing
              </h2>
              <p className="text-sm sm:text-base text-[#4A628A]">
                Private ECDH + AES-256-GCM encryption runs automatically in the background.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  step: '01',
                  title: 'Open a room',
                  body: 'Tap Start Sharing on your PC or phone to get a 6-character code and QR code.',
                },
                {
                  step: '02',
                  title: 'Connect once',
                  body: 'Scan the QR or enter the code. Trust your device once so it connects automatically next time.',
                },
                {
                  step: '03',
                  title: 'Send, watch, or browse',
                  body: 'Drop files to send fast, open shared folders to watch videos directly, or run console commands.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="pt-5 border-t border-[#324E90]/25 flex flex-col gap-2.5"
                >
                  <span className="font-mono text-sm font-bold text-[#53A2C7]">{item.step}.</span>
                  <h3 className="font-display text-lg font-semibold text-[#1B2D5B]">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#4A628A] leading-relaxed">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#324E90]/15 py-7">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#4A628A]">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1">
            <SharexLogo compact />
            <span aria-hidden="true" className="text-[#53A2C7]">
              ·
            </span>
            <span>
              Made by{' '}
              <a
                href={CREATOR_WEBSITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[#324E90] hover:text-[#1B2D5B] underline underline-offset-2"
              >
                {CREATOR_NAME} · {CREATOR_WEBSITE_LABEL}
              </a>
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <a href="#get-app" className="hover:text-[#324E90] transition-colors whitespace-nowrap">
              PC &amp; Mobile App
            </a>
            <a href="#how-it-works" className="hover:text-[#324E90] transition-colors whitespace-nowrap">
              How It Works
            </a>
            <Link
              to={PRIVACY_POLICY_PATH}
              className="hover:text-[#324E90] transition-colors whitespace-nowrap"
            >
              Privacy Policy
            </Link>
            <Link
              to={TERMS_OF_SERVICE_PATH}
              className="hover:text-[#324E90] transition-colors whitespace-nowrap"
            >
              Terms of Service
            </Link>
            <SilentClockTrigger />
          </div>
        </div>
      </footer>

      <QrScannerModal
        open={joinModalOpen}
        initialMode={joinModalMode}
        onClose={() => setJoinModalOpen(false)}
        onJoinSubmitted={handleJoinSubmitted}
      />
    </div>
  );
}
