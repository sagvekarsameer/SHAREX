import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  FolderSync,
  KeyRound,
  QrCode,
  ShieldCheck,
  Terminal,
  Wifi,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { SharexLogo } from '../components/common/SharexLogo';
import { HeroTransferVisual } from '../components/landing/HeroTransferVisual';
import { QrScannerModal } from '../components/connection/QrScannerModal';
import { useSharex } from '../contexts/SharexContext';
import { formatRoomCode } from '../utils/protocol';

export function LandingPage() {
  const navigate = useNavigate();
  const { socketConnected, createRoom, joinRoom, nearbyRooms, refreshNearbyRooms } = useSharex();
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
      navigate(`/room/${created.code}`);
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
      navigate(`/room/${res.room.code}`);
    } else {
      navigate(`/room/${res.roomCode}`);
    }
  };

  return (
    <div className="min-h-dvh bg-[#FBFDD8] text-[#1B2D5B] flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#FBFDD8]/92 backdrop-blur-md border-b border-[#324E90]/15">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a href="#top" aria-label="SHAREX Home" className="shrink-0">
            <SharexLogo />
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4A628A]"
          >
            <a href="#features" className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#security" className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0">
              Security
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

          <div className="shrink-0">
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
        {/* HERO SECTION */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-10 pb-16 sm:pt-16 sm:pb-24 lg:pt-20 lg:pb-28">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex flex-col justify-center"
            >
              <div className="flex items-center gap-2 text-sm text-[#324E90] font-semibold mb-4">
                <ShieldCheck className="w-4 h-4 text-[#53A2C7] shrink-0" />
                <span>End-to-end encrypted</span>
                <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                <span className="text-[#4A628A] font-medium">Trusted device auto-connect</span>
              </div>

              <h1 className="font-display text-[clamp(2.25rem,4.4vw,3.75rem)] font-bold tracking-tight leading-[1.08] text-[#1B2D5B] text-balance mb-5">
                Your files. Your devices. One connection.
              </h1>

              <p className="text-base sm:text-lg text-[#4A628A] leading-relaxed max-w-xl mb-8">
                Transfer videos and files at full speed between PC and mobile, browse shared folders both ways, and run sandboxed remote commands—no cables or accounts required.
              </p>

              {/* Desktop Action Row */}
              <div className="hidden sm:flex flex-wrap items-center gap-3.5 mb-8">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void handleStartSharing()}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#263D73] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <span>{creating ? 'Creating Room...' : 'Start Sharing'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <a
                  href="#how-it-works"
                  className="min-h-[48px] px-5 py-3 rounded-xl bg-white border border-[#324E90]/25 text-[#1B2D5B] font-semibold text-sm inline-flex items-center justify-center hover:border-[#324E90] transition-colors whitespace-nowrap shrink-0"
                >
                  How It Works
                </a>

                <button
                  type="button"
                  onClick={() => {
                    setJoinModalMode('code');
                    setJoinModalOpen(true);
                  }}
                  className="min-h-[48px] px-4 py-3 text-sm font-semibold text-[#324E90] hover:text-[#1B2D5B] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-4 h-4 text-[#53A2C7]" />
                  Join with Code
                </button>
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
                    Join with Code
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
                    Scan QR
                  </button>
                </div>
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
                        <span className="font-mono text-[#324E90]">{formatRoomCode(nearbyRooms[0].code)}</span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleJoinSubmitted({ roomCode: nearbyRooms[0].code })
                    }
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#CFD661] text-[#1B2D5B] border border-[#324E90]/25 text-xs font-bold whitespace-nowrap shrink-0 hover:bg-[#c4cc50]"
                  >
                    Connect
                  </button>
                </div>
              )}

              {/* Quiet trust metadata */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#4A628A]">
                <span>PC ↔ Mobile</span>
                <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                <span>Two-Way Shared Folders</span>
                <span aria-hidden="true" className="hidden sm:inline text-[#53A2C7]">·</span>
                <span className="w-full sm:w-auto">AES-256-GCM + Pipelined WebRTC</span>
              </div>
            </motion.div>

            {/* Right Interactive Transfer Illustration */}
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

        {/* FEATURE HIGHLIGHTS — Asymmetric Bento Grid */}
        <section
          id="features"
          className="border-t border-[#324E90]/15 py-16 sm:py-24"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl mb-12">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1B2D5B] tracking-tight mb-3 text-balance">
                Built for fast transfers, trusted access, and cross-device control
              </h2>
              <p className="text-sm sm:text-base text-[#4A628A] leading-relaxed">
                Every part of SHAREX removes friction between your laptop, desktop, phone, and tablet.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Marquee Card 1 */}
              <div className="md:col-span-2 rounded-2xl bg-white border border-[#324E90]/16 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="flex items-start justify-between gap-4">
                  <span className="font-mono text-xs font-semibold text-[#53A2C7]">01</span>
                  <Zap className="w-5 h-5 text-[#324E90]" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#1B2D5B] mb-2">
                    Pipelined High-Speed WebRTC Streams
                  </h3>
                  <p className="text-sm text-[#4A628A] leading-relaxed max-w-xl">
                    Files stream in parallel-encrypted 64 KB chunks over a 4 MB backpressure window so large videos, photos, and archives move at LAN speed without uploading plaintext to the cloud.
                  </p>
                </div>
              </div>

              {/* Card 2 */}
              <div className="rounded-2xl bg-[#CFD661]/35 border border-[#324E90]/20 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="flex items-start justify-between gap-4">
                  <span className="font-mono text-xs font-semibold text-[#324E90]">02</span>
                  <ShieldCheck className="w-5 h-5 text-[#324E90]" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#1B2D5B] mb-2">
                    Approve Once, Connect Automatically
                  </h3>
                  <p className="text-sm text-[#324E90]/90 leading-relaxed">
                    New devices request authorization before entering. Once trusted, your own phone or PC reconnects directly without repeated prompts.
                  </p>
                </div>
              </div>

              {/* Card 3 */}
              <div className="rounded-2xl bg-white border border-[#324E90]/16 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="flex items-start justify-between gap-4">
                  <span className="font-mono text-xs font-semibold text-[#53A2C7]">03</span>
                  <FolderSync className="w-5 h-5 text-[#324E90]" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#1B2D5B] mb-2">
                    Two-Way Shared Folders
                  </h3>
                  <p className="text-sm text-[#4A628A] leading-relaxed">
                    Mount a folder on either side, browse subfolders from any connected device, and pull videos or documents on demand.
                  </p>
                </div>
              </div>

              {/* Marquee Card 4 */}
              <div className="md:col-span-2 rounded-2xl bg-[#324E90] text-[#FBFDD8] border border-[#1B2D5B] p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="flex items-start justify-between gap-4">
                  <span className="font-mono text-xs font-semibold text-[#CFD661]">04</span>
                  <Terminal className="w-5 h-5 text-[#CFD661]" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-white mb-2">
                    Sandboxed Cross-Device Command Console
                  </h3>
                  <p className="text-sm text-[#FBFDD8]/85 leading-relaxed max-w-xl">
                    Run encrypted file and session commands—ls, dir, tree, find, cat, pull, ping, and clip—from PC or mobile against your connected device, safely confined to your shared workspace.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section
          id="how-it-works"
          className="border-t border-[#324E90]/15 py-16 sm:py-24"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl mb-12">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1B2D5B] tracking-tight mb-3">
                Three steps from open tab to completed transfer
              </h2>
              <p className="text-sm sm:text-base text-[#4A628A]">
                No sign-up screens, no driver installs, and no email verification links.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {[
                {
                  step: '01',
                  title: 'Start a private room',
                  body: 'Click Start Sharing to generate a temporary 6-character room code, QR code, and browser-local ECDH keypair.',
                },
                {
                  step: '02',
                  title: 'Approve & trust your device',
                  body: 'Scan the QR code or enter the room code. Approve the device once to let it reconnect directly next time without asking again.',
                },
                {
                  step: '03',
                  title: 'Transfer, browse, or run commands',
                  body: 'Drop videos and files for fast streaming, browse shared folders on both sides, or run commands in the encrypted console.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="pt-6 border-t border-[#324E90]/25 flex flex-col gap-3"
                >
                  <span className="font-mono text-sm font-bold text-[#53A2C7]">
                    {item.step}.
                  </span>
                  <h3 className="font-display text-lg font-semibold text-[#1B2D5B]">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#4A628A] leading-relaxed">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECURITY SECTION */}
        <section
          id="security"
          className="border-t border-[#324E90]/15 py-16 sm:py-24"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8">
            <div className="rounded-2xl bg-white border border-[#324E90]/18 p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-4">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#324E90]">
                  <ShieldCheck className="w-4 h-4 text-[#53A2C7]" />
                  <span>Protected with end-to-end encryption</span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1B2D5B] tracking-tight text-balance">
                  Your private keys never leave your browser
                </h2>
                <p className="text-sm sm:text-base text-[#4A628A] leading-relaxed">
                  SHAREX uses the browser-native Web Crypto API for every file, folder index, and console command. Devices perform ECDH P-256 key agreement, derive a fresh AES-256-GCM key per transfer via HKDF-SHA-256, and authenticate every chunk index.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => void handleStartSharing()}
                    className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#263D73] transition-colors"
                  >
                    <span>Open an Encrypted Room</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { label: 'Key Exchange', value: 'ECDH P-256 + HKDF' },
                  { label: 'Cipher', value: 'AES-256-GCM' },
                  { label: 'Key Privacy', value: 'Hidden & Local' },
                  { label: 'Console Scope', value: 'Sandboxed Only' },
                ].map((spec) => (
                  <div
                    key={spec.label}
                    className="rounded-xl bg-[#FBFDD8] border border-[#324E90]/18 p-4"
                  >
                    <p className="text-xs text-[#4A628A] mb-1">{spec.label}</p>
                    <p className="font-mono text-sm font-semibold text-[#1B2D5B]">{spec.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#324E90]/15 py-8">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#4A628A]">
          <div className="flex items-center gap-3">
            <SharexLogo compact />
            <span aria-hidden="true" className="text-[#53A2C7]">·</span>
            <span>End-to-end encrypted cross-device sharing</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#features" className="hover:text-[#324E90] transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-[#324E90] transition-colors">
              How It Works
            </a>
            <a href="#security" className="hover:text-[#324E90] transition-colors">
              Security
            </a>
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
