import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Laptop,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useSharex } from '../../contexts/SharexContext';
import type { DeviceType, PeerLinkState } from '../../types/sharex';

function DeviceIcon({ type, className = 'w-4 h-4' }: { type: DeviceType; className?: string }) {
  if (type === 'mobile') return <Smartphone className={className} />;
  if (type === 'tablet') return <Tablet className={className} />;
  return <Laptop className={className} />;
}

function getReadableLinkLabel(link?: PeerLinkState): { text: string; tone: 'brand' | 'muted' | 'warn' } {
  if (!link || link.status === 'connecting') {
    return { text: 'Connecting...', tone: 'muted' };
  }
  if (link.status === 'connected') {
    return { text: 'Device connected', tone: 'brand' };
  }
  if (link.status === 'relay') {
    return { text: 'Connected (Encrypted relay)', tone: 'brand' };
  }
  if (link.status === 'reconnecting') {
    return { text: 'Reconnecting...', tone: 'warn' };
  }
  return { text: 'Connection interrupted', tone: 'warn' };
}

function formatConnectedTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function ConnectedDevicesPanel({
  compact = false,
  onOpenSecurityInfo,
}: {
  compact?: boolean;
  onOpenSecurityInfo?: () => void;
}) {
  const {
    room,
    selfPeerId,
    isHost,
    peerLinks,
    approvePendingPeer,
    rejectPendingPeer,
    kickPeer,
    settings,
  } = useSharex();

  if (!room) return null;

  const remotePeers = room.peers.filter((p) => p.id !== selfPeerId);
  const pendingPeers = isHost ? room.pendingPeers : [];

  return (
    <section
      aria-label="Connected Devices"
      className={
        compact
          ? 'space-y-3'
          : 'rounded-2xl bg-white border border-[#324E90]/14 p-5 sm:p-6'
      }
    >
      <div className={`flex items-center justify-between gap-3 ${compact ? '' : 'mb-4'}`}>
        <div>
          <h2
            className={`font-display font-semibold ${
              compact ? 'text-xs text-[#4A628A]' : 'text-base text-[#1B2D5B]'
            }`}
          >
            {compact
              ? `Devices${remotePeers.length > 0 ? ` (${remotePeers.length})` : ''}`
              : 'Connected Devices'}
          </h2>
          {!compact && (
            <p className="text-xs text-[#4A628A] mt-0.5 tabular-nums">
              {remotePeers.length === 0
                ? 'Waiting for another device'
                : `${remotePeers.length} ${remotePeers.length === 1 ? 'device' : 'devices'} ready`}
            </p>
          )}
        </div>
        {onOpenSecurityInfo && (
          <button
            type="button"
            onClick={onOpenSecurityInfo}
            className="text-xs font-semibold text-[#324E90] hover:underline whitespace-nowrap shrink-0"
          >
            Trusted
          </button>
        )}
      </div>

      {/* Host Connection Authorization Queue */}
      <AnimatePresence>
        {pendingPeers.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="space-y-2.5"
          >
            {pendingPeers.map((req) => (
              <div
                key={req.id}
                data-testid="pending-auth-card"
                className="rounded-xl bg-[#CFD661]/30 border border-[#324E90]/25 p-3 space-y-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#324E90] text-[#CFD661] flex items-center justify-center shrink-0">
                    <DeviceIcon type={req.deviceType} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1B2D5B] truncate">
                      {req.deviceName}
                    </p>
                    <p className="text-[11px] text-[#324E90] font-medium">
                      Wants to connect
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void approvePendingPeer(req.id, true)}
                    aria-label={`Approve and trust ${req.deviceName}`}
                    className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#263D73] whitespace-nowrap"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[#CFD661]" />
                    <span>Approve &amp; Trust</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void approvePendingPeer(req.id, false)}
                    aria-label={`Approve ${req.deviceName} once`}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white border border-[#324E90]/20 text-[#1B2D5B] text-xs font-semibold inline-flex items-center justify-center gap-1 hover:border-[#324E90] whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5 text-[#324E90]" />
                    <span>Once</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void rejectPendingPeer(req.id)}
                    aria-label={`Decline ${req.deviceName}`}
                    className="min-h-[38px] min-w-[38px] rounded-lg bg-white border border-[#324E90]/20 text-[#4A628A] hover:text-red-600 hover:border-red-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Connected Remote Devices List */}
      {remotePeers.length === 0 ? (
        compact ? (
          <p className="text-xs text-[#4A628A]">No other devices connected yet.</p>
        ) : (
          <div className="py-6 text-center">
            <Users className="w-5 h-5 text-[#53A2C7] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#1B2D5B]">No devices connected yet</p>
            <p className="text-xs text-[#4A628A] mt-0.5">
              Scan the QR code or share the room code to pair.
            </p>
          </div>
        )
      ) : (
        <ul className="divide-y divide-[#324E90]/10">
          {remotePeers.map((peer) => {
            const link = peerLinks[peer.id];
            const status = getReadableLinkLabel(link);
            const fpMismatch = link?.fingerprintVerified === false;

            return (
              <li
                key={peer.id}
                data-testid="connected-peer-item"
                className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#FBFDD8] border border-[#324E90]/20 flex items-center justify-center shrink-0">
                    <DeviceIcon type={peer.deviceType} className="w-5 h-5 text-[#324E90]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-[#1B2D5B] truncate">{peer.deviceName}</p>
                      {peer.isHost && (
                        <span className="text-[11px] font-medium text-[#4A628A]">· Host</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5">
                      <span
                        className={
                          status.tone === 'brand'
                            ? 'text-[#324E90] font-semibold'
                            : status.tone === 'warn'
                            ? 'text-amber-700 font-medium'
                            : 'text-[#4A628A]'
                        }
                      >
                        {status.text}
                      </span>
                      <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                      <span className="text-[#4A628A] capitalize">{peer.deviceType}</span>
                      <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                      <span className="text-[#4A628A] font-mono tabular-nums">
                        {formatConnectedTime(peer.connectedAt)}
                      </span>
                    </div>

                    {link?.encryptionReady && (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-[#4A628A]">
                        {fpMismatch ? (
                          <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Encryption verification warning
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#4A628A]">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#53A2C7]" />
                            End-to-end encrypted
                          </span>
                        )}
                        {peer.isTrusted && (
                          <>
                            <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                            <span className="text-[#324E90] font-semibold">Trusted device</span>
                          </>
                        )}
                        {settings.showTechnicalDetails && (
                          <>
                            <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                            <span className="font-mono text-[11px]">
                              {link.transport.toUpperCase()} / ICE: {link.iceConnectionState}
                              {link.iceCandidateType ? ` (${link.iceCandidateType})` : ''}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {isHost && (
                  <button
                    type="button"
                    onClick={() => void kickPeer(peer.id)}
                    aria-label={`Disconnect ${peer.deviceName}`}
                    title={`Disconnect ${peer.deviceName}`}
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/20 text-[#4A628A] hover:text-red-600 hover:border-red-300 flex items-center justify-center transition-colors shrink-0"
                  >
                    <UserMinus className="w-4 h-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
