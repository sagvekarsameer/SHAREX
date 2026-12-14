import type {
  FileCategory,
  SharexSettings,
  TransferDirection,
  TransferItem,
  TransferStatus,
  TrustedDeviceRecord,
} from '../types/sharex';

export const RECENT_TRANSFERS_STORAGE_KEY = 'sharex:recent-transfers:v1';
export const SYNC_META_STORAGE_KEY = 'sharex:sync-meta:v1';

export const MAX_SYNCED_TRUSTED_DEVICES = 50;
export const MAX_SYNCED_RECENT_TRANSFERS = 30;
export const MAX_JSON_FIELD_CHARS = 16000;

export type SyncedBehavioralSettings = Omit<SharexSettings, 'deviceName'>;

export interface SyncedTransferSummary {
  id: string;
  fileName: string;
  fileSize: number;
  category: FileCategory;
  direction: TransferDirection;
  peerName: string;
  status: TransferStatus;
  timestamp: number;
}

export interface LocalSyncMeta {
  clientUpdatedAt: number;
  lastSyncedAt: number | null;
  lastSyncedEmail: string | null;
}

export interface CloudSyncSnapshot {
  settings: SyncedBehavioralSettings;
  trustedDevices: TrustedDeviceRecord[];
  recentTransfers: SyncedTransferSummary[];
  clientUpdatedAt: number;
}

export function extractBehavioralSettings(settings: SharexSettings): SyncedBehavioralSettings {
  return {
    autoAcceptTransfers: Boolean(settings.autoAcceptTransfers),
    requireHostApproval: Boolean(settings.requireHostApproval),
    discoverableOnNetwork: Boolean(settings.discoverableOnNetwork),
    allowRemoteCommands: Boolean(settings.allowRemoteCommands),
    showTechnicalDetails: Boolean(settings.showTechnicalDetails),
  };
}

/**
 * Merges synced behavioral settings with local settings while always keeping
 * the local deviceName intact (so a phone never inherits a laptop's name).
 */
export function mergeSettingsWithCloud(
  local: SharexSettings,
  localUpdatedAt: number,
  cloud: SyncedBehavioralSettings | null,
  cloudUpdatedAt: number
): SharexSettings {
  if (!cloud) return local;
  if (cloudUpdatedAt > localUpdatedAt) {
    return {
      ...local,
      autoAcceptTransfers: Boolean(cloud.autoAcceptTransfers),
      requireHostApproval: Boolean(cloud.requireHostApproval),
      discoverableOnNetwork: Boolean(cloud.discoverableOnNetwork),
      allowRemoteCommands: Boolean(cloud.allowRemoteCommands),
      showTechnicalDetails: Boolean(cloud.showTechnicalDetails),
    };
  }
  return local;
}

/**
 * Union-merges trusted devices from localStorage and Google Firestore,
 * deduplicated by deviceId (keeping the freshest trustedAt) and capped at 50.
 */
export function mergeTrustedDevices(
  localList: TrustedDeviceRecord[],
  cloudList: TrustedDeviceRecord[]
): TrustedDeviceRecord[] {
  const byId = new Map<string, TrustedDeviceRecord>();

  const upsert = (item: TrustedDeviceRecord) => {
    if (!item || typeof item.deviceId !== 'string' || !item.deviceId.trim()) return;
    const prev = byId.get(item.deviceId);
    if (!prev || (item.trustedAt || 0) >= (prev.trustedAt || 0)) {
      byId.set(item.deviceId, {
        deviceId: item.deviceId.trim().slice(0, 64),
        deviceName: String(item.deviceName || 'Device').trim().slice(0, 48),
        deviceType:
          item.deviceType === 'mobile' || item.deviceType === 'tablet'
            ? item.deviceType
            : 'desktop',
        trustedAt: Number.isFinite(item.trustedAt) ? item.trustedAt : Date.now(),
      });
    }
  };

  for (const item of localList) upsert(item);
  for (const item of cloudList) upsert(item);

  return Array.from(byId.values())
    .sort((a, b) => b.trustedAt - a.trustedAt)
    .slice(0, MAX_SYNCED_TRUSTED_DEVICES);
}

/**
 * Converts a live TransferItem into a strictly metadata-only summary safe for
 * both localStorage and Google Firestore (never includes blobs, URLs, or secrets).
 */
export function sanitizeTransferSummary(tx: TransferItem): SyncedTransferSummary {
  const peerName = tx.direction === 'incoming' ? tx.senderName : tx.receiverName;
  return {
    id: String(tx.id).slice(0, 80),
    fileName: String(tx.fileName || 'file').slice(0, 180),
    fileSize: Math.max(0, Math.floor(Number(tx.fileSize) || 0)),
    category: tx.category || 'other',
    direction: tx.direction === 'incoming' ? 'incoming' : 'outgoing',
    peerName: String(peerName || 'Device').slice(0, 48),
    status: tx.status,
    timestamp: Number.isFinite(tx.completedAt)
      ? (tx.completedAt as number)
      : Number.isFinite(tx.startedAt)
      ? tx.startedAt
      : Date.now(),
  };
}

/**
 * Union-merges metadata-only transfer histories deduplicated by id,
 * newest first, capped at 30 items.
 */
export function mergeTransferHistory(
  localHistory: SyncedTransferSummary[],
  cloudHistory: SyncedTransferSummary[]
): SyncedTransferSummary[] {
  const byId = new Map<string, SyncedTransferSummary>();

  const upsert = (item: SyncedTransferSummary) => {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) return;
    const prev = byId.get(item.id);
    if (!prev || (item.timestamp || 0) >= (prev.timestamp || 0)) {
      byId.set(item.id, {
        id: item.id.slice(0, 80),
        fileName: String(item.fileName || 'file').slice(0, 180),
        fileSize: Math.max(0, Math.floor(Number(item.fileSize) || 0)),
        category: item.category || 'other',
        direction: item.direction === 'incoming' ? 'incoming' : 'outgoing',
        peerName: String(item.peerName || 'Device').slice(0, 48),
        status: item.status,
        timestamp: Number.isFinite(item.timestamp) ? item.timestamp : Date.now(),
      });
    }
  };

  for (const item of localHistory) upsert(item);
  for (const item of cloudHistory) upsert(item);

  return Array.from(byId.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_SYNCED_RECENT_TRANSFERS);
}

/**
 * Serializes a bounded JSON array so Firestore payload never exceeds blueprint maxLength.
 */
export function serializeBoundedJsonArray<T>(items: T[], maxChars = MAX_JSON_FIELD_CHARS): string {
  const copy = [...items];
  let json = JSON.stringify(copy);
  while (json.length > maxChars && copy.length > 0) {
    copy.pop();
    json = JSON.stringify(copy);
  }
  return json.length <= maxChars ? json : '[]';
}

export function parseTrustedDevicesJson(raw: unknown): TrustedDeviceRecord[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return mergeTrustedDevices(parsed as TrustedDeviceRecord[], []);
  } catch {
    return [];
  }
}

export function parseRecentTransfersJson(raw: unknown): SyncedTransferSummary[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return mergeTransferHistory(parsed as SyncedTransferSummary[], []);
  } catch {
    return [];
  }
}

/**
 * Deterministic signature used to skip redundant no-op Firestore writes.
 */
export function computeSyncSignature(snapshot: {
  settings: SyncedBehavioralSettings;
  trustedDevices: TrustedDeviceRecord[];
  recentTransfers: SyncedTransferSummary[];
}): string {
  return JSON.stringify({
    s: [
      snapshot.settings.autoAcceptTransfers,
      snapshot.settings.requireHostApproval,
      snapshot.settings.discoverableOnNetwork,
      snapshot.settings.allowRemoteCommands,
      snapshot.settings.showTechnicalDetails,
    ],
    t: snapshot.trustedDevices.map((d) => `${d.deviceId}:${d.deviceName}:${d.trustedAt}`),
    h: snapshot.recentTransfers.map((r) => `${r.id}:${r.status}:${r.timestamp}`),
  });
}

// LocalStorage persistence helpers (safe offline-first, zero secrets)
export function loadRecentTransferHistory(): SyncedTransferSummary[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    return parseRecentTransfersJson(localStorage.getItem(RECENT_TRANSFERS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveRecentTransferHistory(items: SyncedTransferSummary[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const bounded = serializeBoundedJsonArray(items.slice(0, MAX_SYNCED_RECENT_TRANSFERS));
    localStorage.setItem(RECENT_TRANSFERS_STORAGE_KEY, bounded);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalSyncMeta(): LocalSyncMeta {
  const fallback: LocalSyncMeta = {
    clientUpdatedAt: 0,
    lastSyncedAt: null,
    lastSyncedEmail: null,
  };
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(SYNC_META_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LocalSyncMeta>;
    return {
      clientUpdatedAt:
        typeof parsed.clientUpdatedAt === 'number' && Number.isFinite(parsed.clientUpdatedAt)
          ? parsed.clientUpdatedAt
          : 0,
      lastSyncedAt:
        typeof parsed.lastSyncedAt === 'number' && Number.isFinite(parsed.lastSyncedAt)
          ? parsed.lastSyncedAt
          : null,
      lastSyncedEmail:
        typeof parsed.lastSyncedEmail === 'string' && parsed.lastSyncedEmail.includes('@')
          ? parsed.lastSyncedEmail
          : null,
    };
  } catch {
    return fallback;
  }
}

export function saveLocalSyncMeta(meta: LocalSyncMeta): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SYNC_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}
