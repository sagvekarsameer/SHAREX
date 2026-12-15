import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Laptop,
  Loader2,
  Radar,
  Smartphone,
  Tablet,
  Upload,
} from 'lucide-react';
import type { DeviceType } from '../../types/sharex';
import {
  computeRadarPeerPositions,
  type EasyShareNearbyPeer,
} from '../../utils/easyShareLayout';

export interface PeerTransferVisualState {
  status: 'waiting' | 'sending' | 'receiving' | 'completed';
  progressPct: number;
}

interface TapRipple {
  id: number;
  xPct: number;
  yPct: number;
}

interface WavePoolRadarProps {
  selfDeviceName: string;
  selfDeviceType: DeviceType;
  visible: boolean;
  socketConnected: boolean;
  peers: EasyShareNearbyPeer[];
  stagedFileCount: number;
  peerVisualState: Record<string, PeerTransferVisualState | undefined>;
  onSelectPeer: (peer: EasyShareNearbyPeer) => void;
  onDropFilesOnPeer: (peer: EasyShareNearbyPeer, files: File[]) => void;
  onDropFilesOnPool: (files: File[]) => void;
  onPing: () => void;
}

function DeviceIcon({ type, className }: { type: DeviceType; className?: string }) {
  if (type === 'mobile') return <Smartphone className={className} />;
  if (type === 'tablet') return <Tablet className={className} />;
  return <Laptop className={className} />;
}

export function WavePoolRadar({
  selfDeviceName,
  selfDeviceType,
  visible,
  socketConnected,
  peers,
  stagedFileCount,
  peerVisualState,
  onSelectPeer,
  onDropFilesOnPeer,
  onDropFilesOnPool,
  onPing,
}: WavePoolRadarProps) {
  const poolRef = useRef<HTMLDivElement | null>(null);
  const [tapRipples, setTapRipples] = useState<TapRipple[]>([]);
  const [isPoolDragOver, setIsPoolDragOver] = useState(false);
  const [hoveredDropPeerId, setHoveredDropPeerId] = useState<string | null>(null);
  const nextRippleIdRef = useRef(1);

  const placements = useMemo(() => computeRadarPeerPositions(peers), [peers]);

  const spawnTapRipple = (clientX: number, clientY: number) => {
    const rect = poolRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const xPct = Math.min(94, Math.max(6, ((clientX - rect.left) / rect.width) * 100));
    const yPct = Math.min(94, Math.max(6, ((clientY - rect.top) / rect.height) * 100));
    const id = nextRippleIdRef.current++;
    setTapRipples((prev) => [...prev.slice(-4), { id, xPct, yPct }]);
    window.setTimeout(() => {
      setTapRipples((prev) => prev.filter((r) => r.id !== id));
    }, 1000);
  };

  const handlePoolClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only trigger pool ripple when clicking the water surface (not peer buttons)
    if ((e.target as HTMLElement).closest('button')) return;
    spawnTapRipple(e.clientX, e.clientY);
    onPing();
  };

  const handlePoolDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isPoolDragOver) setIsPoolDragOver(true);
  };

  const handlePoolDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsPoolDragOver(false);
      setHoveredDropPeerId(null);
    }
  };

  const handlePoolDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsPoolDragOver(false);
    setHoveredDropPeerId(null);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      spawnTapRipple(e.clientX, e.clientY);
      onDropFilesOnPool(files);
    }
  };

  const ringDelays = ['0s', '0.95s', '1.9s', '2.85s'];

  return (
    <div
      ref={poolRef}
      data-testid="wave-pool-radar"
      data-peer-count={peers.length}
      data-visible={visible ? 'true' : 'false'}
      onClick={handlePoolClick}
      onDragOver={handlePoolDragOver}
      onDragLeave={handlePoolDragLeave}
      onDrop={handlePoolDrop}
      className={`relative w-full h-[380px] sm:h-[490px] lg:h-[540px] rounded-3xl overflow-hidden select-none border transition-colors duration-200 ${
        isPoolDragOver
          ? 'border-[#324E90] ring-2 ring-[#CFD661]/80'
          : 'border-[#324E90]/18'
      }`}
      style={{
        background:
          'radial-gradient(circle at 50% 50%, #1F376D 0%, #274380 24%, #324E90 46%, #3B6C9E 68%, #53A2C7 88%, #7EC2DA 100%)',
      }}
    >
      {/* Perfect Square Concentric Sonar & Orbital Stage */}
      <div className="absolute inset-0 flex items-center justify-center p-2 sm:p-3">
        <div className="relative h-full aspect-square max-w-full max-h-full">
          {/* Subtle concentric bathymetry / sonar grid circles */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="w-[34%] h-[34%] rounded-full border border-[#FBFDD8]/24" />
            <div className="absolute w-[62%] h-[62%] rounded-full border border-[#FBFDD8]/22" />
            <div className="absolute w-[90%] h-[90%] rounded-full border border-[#FBFDD8]/18" />
            {/* Hairline crosshairs */}
            <div className="absolute inset-x-4 top-1/2 h-px bg-gradient-to-r from-transparent via-[#FBFDD8]/18 to-transparent" />
            <div className="absolute inset-y-4 left-1/2 w-px bg-gradient-to-b from-transparent via-[#FBFDD8]/18 to-transparent" />
          </div>

          {/* Rotating Sonar Radar Sweep Arc */}
          {visible && socketConnected && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className="w-[92%] h-[92%] rounded-full animate-wave-pool-sweep"
                style={{
                  background:
                    'conic-gradient(from 0deg, rgba(207, 214, 97, 0.36) 0deg, rgba(83, 162, 199, 0.14) 38deg, rgba(83, 162, 199, 0) 78deg, rgba(83, 162, 199, 0) 360deg)',
                }}
              />
            </div>
          )}

          {/* Continuous Expanding Wave-Pool Sonar Ripples */}
          {visible && socketConnected && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              {ringDelays.map((delay, idx) => (
                <span
                  key={delay}
                  style={{ animationDelay: delay }}
                  className={`absolute w-[92%] h-[92%] rounded-full border-2 animate-wave-pool-ring ${
                    idx % 2 === 0
                      ? 'border-[#CFD661]/65 bg-[#53A2C7]/6'
                      : 'border-[#FBFDD8]/55 bg-[#FBFDD8]/4'
                  }`}
                />
              ))}
            </div>
          )}

          {/* Active Transfer Energy Lines (SVG overlay from center to active peers) */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full"
          >
            {placements.map((item) => {
              const state = peerVisualState[item.peer.socketId];
              const isActive =
                state &&
                (state.status === 'sending' ||
                  state.status === 'receiving' ||
                  state.status === 'waiting');
              if (!isActive) return null;
              return (
                <line
                  key={item.peer.socketId}
                  x1="50"
                  y1="50"
                  x2={item.xPct}
                  y2={item.yPct}
                  stroke="#CFD661"
                  strokeWidth="0.6"
                  strokeDasharray="2 1.5"
                  strokeLinecap="round"
                  opacity="0.9"
                />
              );
            })}
          </svg>

          {/* Center Device Hub ("You") */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
            <div className="flex flex-col items-center gap-2 text-center">
              <div className="relative">
                <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full bg-[#FBFDD8] text-[#1B2D5B] border-[3px] border-[#CFD661] shadow-lg flex items-center justify-center">
                  <DeviceIcon
                    type={selfDeviceType}
                    className="w-7 h-7 sm:w-8 sm:h-8 text-[#324E90]"
                  />
                </div>
                {stagedFileCount > 0 && (
                  <span
                    aria-label={`${stagedFileCount} files ready to send`}
                    className="absolute -top-1 -right-1 min-w-[24px] h-6 px-1.5 rounded-full bg-[#CFD661] text-[#1B2D5B] border-2 border-[#1B2D5B] font-mono text-xs font-bold tabular-nums flex items-center justify-center"
                  >
                    {stagedFileCount}
                  </span>
                )}
              </div>
              <div className="px-3 py-1 rounded-xl bg-[#1B2D5B]/80 backdrop-blur-sm border border-[#FBFDD8]/20 max-w-[160px]">
                <p className="text-xs font-semibold text-[#FBFDD8] truncate">{selfDeviceName}</p>
                <p className="text-[11px] text-[#CFD661] font-medium">You · No sign-in</p>
              </div>
            </div>
          </div>

          {/* Orbiting Nearby Peer Nodes */}
          <AnimatePresence>
            {placements.map(({ peer, xPct, yPct }) => {
              const visual = peerVisualState[peer.socketId];
              const isDropTarget = hoveredDropPeerId === peer.socketId;
              const progress = visual?.progressPct ?? 0;
              const circumference = 2 * Math.PI * 28;
              const dashOffset =
                circumference * (1 - Math.min(100, Math.max(0, progress)) / 100);

              return (
                <motion.div
                  key={peer.socketId}
                  initial={{ opacity: 0, scale: 0.55 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.6 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  style={{ left: `${xPct}%`, top: `${yPct}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
                >
                  <button
                    type="button"
                    data-testid={`easy-peer-${peer.socketId}`}
                    aria-label={
                      stagedFileCount > 0
                        ? `Send ${stagedFileCount} files to ${peer.deviceName}`
                        : `Select files to send to ${peer.deviceName}`
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      spawnTapRipple(e.clientX, e.clientY);
                      onSelectPeer(peer);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = 'copy';
                      setHoveredDropPeerId(peer.socketId);
                    }}
                    onDragLeave={(e) => {
                      e.stopPropagation();
                      if (hoveredDropPeerId === peer.socketId) {
                        setHoveredDropPeerId(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsPoolDragOver(false);
                      setHoveredDropPeerId(null);
                      const files = Array.from(e.dataTransfer.files || []);
                      if (files.length > 0) {
                        spawnTapRipple(e.clientX, e.clientY);
                        onDropFilesOnPeer(peer, files);
                      }
                    }}
                    className="group flex flex-col items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-[#CFD661] rounded-2xl p-1"
                  >
                    <div className="relative w-16 h-16 flex items-center justify-center">
                      {/* SVG circular progress ring */}
                      <svg
                        viewBox="0 0 64 64"
                        aria-hidden="true"
                        className="absolute inset-0 w-full h-full -rotate-90"
                      >
                        <circle
                          cx="32"
                          cy="32"
                          r="28"
                          fill="none"
                          stroke="rgba(251, 253, 216, 0.25)"
                          strokeWidth="3"
                        />
                        {visual &&
                          (visual.status === 'sending' ||
                            visual.status === 'receiving' ||
                            visual.status === 'completed') && (
                            <circle
                              cx="32"
                              cy="32"
                              r="28"
                              fill="none"
                              stroke="#CFD661"
                              strokeWidth="3.5"
                              strokeLinecap="round"
                              strokeDasharray={circumference}
                              strokeDashoffset={visual.status === 'completed' ? 0 : dashOffset}
                              className="transition-[stroke-dashoffset] duration-150"
                            />
                          )}
                      </svg>

                      {/* Node Circle */}
                      <div
                        className={`w-12 h-12 rounded-full flex items-center justify-center shadow-md transition-transform duration-150 group-hover:scale-105 group-active:scale-95 ${
                          isDropTarget
                            ? 'bg-[#CFD661] text-[#1B2D5B] scale-110 ring-4 ring-[#FBFDD8]/70'
                            : visual?.status === 'completed'
                              ? 'bg-[#CFD661] text-[#1B2D5B]'
                              : 'bg-white text-[#324E90] group-hover:bg-[#FBFDD8]'
                        }`}
                      >
                        {visual?.status === 'waiting' ? (
                          <Loader2 className="w-5 h-5 text-[#324E90] animate-spin" />
                        ) : visual?.status === 'completed' ? (
                          <Check className="w-5 h-5 text-[#1B2D5B]" />
                        ) : (
                          <DeviceIcon type={peer.deviceType} className="w-5 h-5" />
                        )}
                      </div>
                    </div>

                    {/* Label */}
                    <div className="px-2.5 py-1 rounded-xl bg-[#1B2D5B]/85 backdrop-blur-sm border border-[#FBFDD8]/22 text-center max-w-[136px] shadow-sm">
                      <p className="text-xs font-semibold text-[#FBFDD8] truncate leading-tight">
                        {peer.deviceName}
                      </p>
                      <p className="text-[11px] font-medium text-[#CFD661] leading-tight mt-0.5 tabular-nums">
                        {visual?.status === 'waiting'
                          ? 'Waiting...'
                          : visual?.status === 'sending'
                            ? `Sending ${visual.progressPct}%`
                            : visual?.status === 'receiving'
                              ? `Receiving ${visual.progressPct}%`
                              : visual?.status === 'completed'
                                ? 'Sent'
                                : isDropTarget
                                  ? 'Drop to send'
                                  : peer.sameWaveGroup && !peer.sameNetwork
                                    ? 'Wave Pin'
                                    : 'Tap to send'}
                      </p>
                    </div>
                  </button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>

      {/* Interactive Tap-to-Ripple Water Bursts */}
      {tapRipples.map((ripple) => (
        <span
          key={ripple.id}
          style={{ left: `${ripple.xPct}%`, top: `${ripple.yPct}%` }}
          className="pointer-events-none absolute w-28 h-28 rounded-full border-2 border-[#CFD661] bg-[#FBFDD8]/12 animate-wave-tap-burst z-20"
        />
      ))}

      {/* Top Radar Header Overlay (Quiet unboxed metadata) */}
      <div className="pointer-events-none absolute top-4 left-5 right-5 flex items-center justify-between gap-3 text-xs text-[#FBFDD8]/90 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              !socketConnected
                ? 'bg-amber-300'
                : visible
                  ? 'bg-[#CFD661]'
                  : 'bg-[#FBFDD8]/45'
            }`}
          />
          <span className="font-medium truncate">
            {!socketConnected
              ? 'Connecting to wave pool...'
              : visible
                ? peers.length > 0
                  ? `${peers.length} ${peers.length === 1 ? 'device' : 'devices'} nearby`
                  : 'Scanning wave pool for nearby devices...'
                : 'Radar hidden · Others cannot see you'}
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const rect = poolRef.current?.getBoundingClientRect();
            if (rect) {
              spawnTapRipple(rect.left + rect.width / 2, rect.top + rect.height / 2);
            }
            onPing();
          }}
          className="pointer-events-auto min-h-[36px] px-3 py-1.5 rounded-xl bg-[#1B2D5B]/65 hover:bg-[#1B2D5B]/85 border border-[#FBFDD8]/25 text-[#FBFDD8] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 backdrop-blur-sm"
        >
          <Radar className="w-3.5 h-3.5 text-[#CFD661]" />
          <span>Ping Radar</span>
        </button>
      </div>

      {/* Drag Overlay Hint */}
      {isPoolDragOver && !hoveredDropPeerId && (
        <div className="pointer-events-none absolute inset-4 rounded-2xl border-2 border-dashed border-[#CFD661] bg-[#1B2D5B]/55 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 z-30 text-center px-6">
          <Upload className="w-8 h-8 text-[#CFD661]" />
          <p className="font-display text-base font-bold text-[#FBFDD8]">
            Drop files onto the wave pool
          </p>
          <p className="text-xs text-[#FBFDD8]/80">
            Drop directly onto a device to send immediately, or drop anywhere to queue
          </p>
        </div>
      )}

      {/* Bottom Whisper Tip */}
      <div className="pointer-events-none absolute bottom-4 inset-x-5 flex items-center justify-center">
        <p className="px-3.5 py-1.5 rounded-xl bg-[#1B2D5B]/70 backdrop-blur-sm text-[11px] sm:text-xs text-[#FBFDD8]/90 text-center">
          {peers.length === 0
            ? 'Open Easy Share on another device on this Wi-Fi — or share a Wave Pin below'
            : stagedFileCount > 0
              ? `Tap any device above to beam ${stagedFileCount} ${stagedFileCount === 1 ? 'file' : 'files'} instantly`
              : 'Tap any nearby device or drop files right onto its bubble to send'}
        </p>
      </div>
    </div>
  );
}
