import type { DeviceType } from '../types/sharex';

export interface EasyShareNearbyPeer {
  socketId: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  sameNetwork: boolean;
  sameWaveGroup: boolean;
  joinedAt: number;
}

export interface EasyShareFileSummary {
  name: string;
  size: number;
  mimeType: string;
}

export interface EasyShareIncomingRequest {
  requestId: string;
  fromSocketId: string;
  fromDeviceName: string;
  fromDeviceType: DeviceType;
  files: EasyShareFileSummary[];
  totalBytes: number;
  createdAt: number;
  expiresAt: number;
}

export interface RadarPeerPlacement {
  peer: EasyShareNearbyPeer;
  /** Percentage from left edge of square radar container (12..88) */
  xPct: number;
  /** Percentage from top edge of square radar container (12..88) */
  yPct: number;
  ring: 1 | 2;
  angleDeg: number;
}

const WAVE_PIN_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

/**
 * Computes deterministic, non-overlapping orbital coordinates for nearby devices
 * on the Easy Share wave-pool radar.
 * - Up to 4 peers orbit on the inner wave ring (radius 31%).
 * - Additional peers (5..12) orbit cleanly on the outer wave ring (radius 42%).
 */
export function computeRadarPeerPositions(peers: EasyShareNearbyPeer[]): RadarPeerPlacement[] {
  if (peers.length === 0) return [];

  const innerPeers = peers.slice(0, 4);
  const outerPeers = peers.slice(4, 12);

  const placements: RadarPeerPlacement[] = [];

  const placeRing = (
    group: EasyShareNearbyPeer[],
    radiusPct: number,
    ring: 1 | 2,
    startAngleDeg: number
  ) => {
    const count = group.length;
    if (count === 0) return;
    const stepDeg = 360 / count;

    for (let i = 0; i < count; i++) {
      const peer = group[i];
      const angleDeg = (startAngleDeg + i * stepDeg) % 360;
      const rad = ((angleDeg - 90) * Math.PI) / 180;
      const xPct = Number((50 + Math.cos(rad) * radiusPct).toFixed(2));
      const yPct = Number((50 + Math.sin(rad) * radiusPct).toFixed(2));
      placements.push({
        peer,
        xPct: Math.min(88, Math.max(12, xPct)),
        yPct: Math.min(88, Math.max(12, yPct)),
        ring,
        angleDeg,
      });
    }
  };

  // Start at top-right (-35deg offset from 12 o'clock => 325deg or 35deg) so single peer feels dynamic
  const innerStart = innerPeers.length === 1 ? 32 : innerPeers.length === 2 ? 315 : 0;
  placeRing(innerPeers, 31, 1, innerStart);
  placeRing(outerPeers, 42, 2, 22.5);

  return placements;
}

export function normalizeClientWavePin(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function generateWavePin(length = 4): string {
  let result = '';
  const randomVals = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randomVals);
  } else {
    for (let i = 0; i < length; i++) {
      randomVals[i] = Math.floor(Math.random() * 256);
    }
  }
  for (let i = 0; i < length; i++) {
    result += WAVE_PIN_ALPHABET[randomVals[i] % WAVE_PIN_ALPHABET.length];
  }
  return result;
}
