import type { SharedFsEntry, SharedFsIndex, TransferItem } from '../types/sharex';
import type { DriveFileItem } from '../services/googleDriveClient';
import type { CmsCatalogItem } from '../services/cmsFirestoreService';
import { getFileCategory } from './protocol';

export const CONTINUOUS_SYNC_PREF_KEY = 'sharex:continuous-sync:v1';
export const LOCAL_CATALOG_CACHE_KEY = 'sharex:local-catalog-index:v1';
export const LOCAL_DIRECT_BLOB_PREFIX = 'local-direct:';
export const MAX_CMS_CATALOG_ITEMS = 45;
export const DEFAULT_SYNC_INTERVAL_MS = 120_000; // 2 minutes (quota-safe)
export const MIN_SYNC_COOLDOWN_MS = 20_000; // Prevent burst retries on rapid focus/reconnect

export interface NormalizedCatalogDraft {
  itemId: string;
  source: 'google_drive' | 'google_photos' | 'local_folder';
  externalFileId: string;
  name: string;
  mimeType: string;
  category: 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'other';
  sizeBytes: number;
  thumbnailUrl: string;
  webViewLink: string;
}

export interface LocalCatalogSnapshot {
  updatedAt: number;
  deviceId: string;
  driveCount: number;
  photosCount: number;
  videosCount: number;
  localFolderCount: number;
  items: NormalizedCatalogDraft[];
}

export interface CatalogDiffPlan {
  toCreate: NormalizedCatalogDraft[];
  toUpdate: NormalizedCatalogDraft[];
  toDeleteLocalIds: string[];
  unchangedCount: number;
}

export function sanitizeCatalogId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length >= 4 ? cleaned : `${fallbackPrefix}_${cleaned || 'entry'}`;
}

export function getLocalDirectBlobKey(itemId: string): string {
  return `${LOCAL_DIRECT_BLOB_PREFIX}${itemId}`;
}

function clampString(val: string, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

export function mapAnyFileCategory(name: string, mimeType: string): NormalizedCatalogDraft['category'] {
  const cat = getFileCategory(mimeType, name);
  if (cat === 'image' || cat === 'video' || cat === 'audio' || cat === 'pdf' || cat === 'document') {
    return cat;
  }
  if (cat === 'text' || cat === 'code' || cat === 'spreadsheet') return 'document';
  return 'other';
}

export function normalizeDriveItemToCatalogDraft(file: DriveFileItem): NormalizedCatalogDraft {
  const source: NormalizedCatalogDraft['source'] =
    file.category === 'image' || file.category === 'video' ? 'google_photos' : 'google_drive';
  return {
    itemId: sanitizeCatalogId(`gd_${file.id}`, 'gd'),
    source,
    externalFileId: clampString(file.id, 256) || 'unknown',
    name: clampString(file.name || 'Untitled', 260) || 'Untitled',
    mimeType: clampString(file.mimeType || 'application/octet-stream', 128) || 'application/octet-stream',
    category: file.category,
    sizeBytes: Math.max(0, Number(file.size || 0)),
    thumbnailUrl: clampString(file.thumbnailLink || '', 1024),
    webViewLink: clampString(file.webViewLink || '', 1024),
  };
}

export function normalizeLocalFsEntryToCatalogDraft(
  rootName: string,
  entry: SharedFsEntry
): NormalizedCatalogDraft {
  const stableKey = `${rootName}/${entry.path}`;
  return {
    itemId: sanitizeCatalogId(`lf_${stableKey}`, 'lf'),
    source: 'local_folder',
    externalFileId: clampString(entry.path || entry.name, 256) || 'local_file',
    name: clampString(entry.name || 'Local File', 260) || 'Local File',
    mimeType: clampString(entry.mimeType || 'application/octet-stream', 128) || 'application/octet-stream',
    category: mapAnyFileCategory(entry.name, entry.mimeType || ''),
    sizeBytes: Math.max(0, Number(entry.size || 0)),
    thumbnailUrl: '',
    webViewLink: '',
  };
}

export function normalizeTransferToCatalogDraft(
  transfer: Pick<TransferItem, 'id' | 'fileName' | 'fileType' | 'fileSize'>
): NormalizedCatalogDraft {
  return {
    itemId: sanitizeCatalogId(`lf_tx_${transfer.id}`, 'ltx'),
    source: 'local_folder',
    externalFileId: clampString(`direct/${transfer.id}/${transfer.fileName}`, 256) || 'direct_file',
    name: clampString(transfer.fileName || 'Shared File', 260) || 'Shared File',
    mimeType: clampString(transfer.fileType || 'application/octet-stream', 128) || 'application/octet-stream',
    category: mapAnyFileCategory(transfer.fileName, transfer.fileType || ''),
    sizeBytes: Math.max(0, Number(transfer.fileSize || 0)),
    thumbnailUrl: '',
    webViewLink: '',
  };
}

/**
 * Merges Direct P2P transfers (all file types), Local Shared Folder files (all file types),
 * and optional Google Drive / Photos / Videos into one deduplicated, bounded catalog.
 * Works directly even when there is NO cloud connection or Drive token.
 */
export function buildUnifiedCatalogDrafts(params: {
  driveFiles?: DriveFileItem[];
  photoFiles?: DriveFileItem[];
  videoFiles?: DriveFileItem[];
  localSharedFs?: SharedFsIndex | null;
  completedTransfers?: Pick<TransferItem, 'id' | 'fileName' | 'fileType' | 'fileSize' | 'status'>[];
  maxItems?: number;
}): {
  items: NormalizedCatalogDraft[];
  driveCount: number;
  photosCount: number;
  videosCount: number;
  localFolderCount: number;
} {
  const maxItems = Math.max(1, Math.min(100, params.maxItems ?? MAX_CMS_CATALOG_ITEMS));
  const byId = new Map<string, NormalizedCatalogDraft>();

  let localFolderCount = 0;

  // 1. Direct P2P transferred files of ALL types (images, videos, docs, zips, PDFs, code, audio, etc.)
  const completed = (params.completedTransfers || []).filter((t) => t.status === 'completed');
  for (const transfer of completed) {
    if (byId.size >= maxItems) break;
    const draft = normalizeTransferToCatalogDraft(transfer);
    if (!byId.has(draft.itemId)) {
      byId.set(draft.itemId, draft);
      localFolderCount += 1;
    }
  }

  // 2. Local Shared Folder files of ALL types (no cloud required)
  if (params.localSharedFs) {
    const localFiles = params.localSharedFs.entries.filter((e) => e.kind === 'file');
    for (const entry of localFiles) {
      if (byId.size >= maxItems) break;
      const draft = normalizeLocalFsEntryToCatalogDraft(params.localSharedFs.rootName, entry);
      if (!byId.has(draft.itemId)) {
        byId.set(draft.itemId, draft);
        localFolderCount += 1;
      }
    }
  }

  // 3. Interleave Google Photos, Videos, and Google Drive (ALL file types) when cloud is active
  const cloudCandidates: DriveFileItem[] = [];
  const photos = (params.photoFiles || []).filter((f) => !f.isFolder);
  const videos = (params.videoFiles || []).filter((f) => !f.isFolder);
  const drive = (params.driveFiles || []).filter((f) => !f.isFolder);

  const maxLen = Math.max(photos.length, videos.length, drive.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (photos[i]) cloudCandidates.push(photos[i]);
    if (videos[i]) cloudCandidates.push(videos[i]);
    if (drive[i]) cloudCandidates.push(drive[i]);
  }

  let driveCount = 0;
  let photosCount = 0;
  let videosCount = 0;

  for (const file of cloudCandidates) {
    if (byId.size >= maxItems) break;
    const draft = normalizeDriveItemToCatalogDraft(file);
    if (!byId.has(draft.itemId)) {
      byId.set(draft.itemId, draft);
      if (draft.category === 'image') photosCount += 1;
      else if (draft.category === 'video') videosCount += 1;
      else driveCount += 1;
    }
  }

  return {
    items: Array.from(byId.values()),
    driveCount,
    photosCount,
    videosCount,
    localFolderCount,
  };
}

/**
 * Computes exact create/update/skip/delete operations against existing Firestore catalog docs.
 * Guarantees we never overwrite immutable createdAt fields on repeat syncs and never waste
 * Firestore write units on unchanged metadata.
 */
export function diffCatalogChanges(
  existingItems: Pick<
    CmsCatalogItem,
    'itemId' | 'source' | 'name' | 'mimeType' | 'category' | 'sizeBytes' | 'thumbnailUrl' | 'webViewLink'
  >[],
  incomingItems: NormalizedCatalogDraft[],
  opts?: { pruneStaleLocalFolder?: boolean }
): CatalogDiffPlan {
  const existingMap = new Map(existingItems.map((item) => [item.itemId, item]));
  const incomingIds = new Set(incomingItems.map((item) => item.itemId));

  const toCreate: NormalizedCatalogDraft[] = [];
  const toUpdate: NormalizedCatalogDraft[] = [];
  let unchangedCount = 0;

  for (const draft of incomingItems) {
    const prev = existingMap.get(draft.itemId);
    if (!prev) {
      toCreate.push(draft);
      continue;
    }
    const changed =
      prev.name !== draft.name ||
      prev.mimeType !== draft.mimeType ||
      prev.category !== draft.category ||
      prev.sizeBytes !== draft.sizeBytes ||
      (prev.thumbnailUrl || '') !== draft.thumbnailUrl ||
      (prev.webViewLink || '') !== draft.webViewLink;

    if (changed) {
      toUpdate.push(draft);
    } else {
      unchangedCount += 1;
    }
  }

  const toDeleteLocalIds: string[] = [];
  if (opts?.pruneStaleLocalFolder) {
    for (const prev of existingItems) {
      if (prev.source === 'local_folder' && !incomingIds.has(prev.itemId)) {
        toDeleteLocalIds.push(prev.itemId);
      }
    }
  }

  return {
    toCreate,
    toUpdate,
    toDeleteLocalIds,
    unchangedCount,
  };
}

export function shouldRunContinuousSync(params: {
  enabled: boolean;
  isOnline: boolean;
  isDocumentVisible: boolean;
  isSyncing: boolean;
  lastRunAt: number | null;
  now: number;
  minIntervalMs?: number;
  force?: boolean;
  allowLocalDirectOffline?: boolean;
}): boolean {
  if (params.isSyncing) return false;
  if (!params.isOnline && !params.allowLocalDirectOffline) return false;
  if (params.force) return true;
  if (!params.enabled || !params.isDocumentVisible) return false;
  const cooldown = params.minIntervalMs ?? MIN_SYNC_COOLDOWN_MS;
  if (params.lastRunAt !== null && params.now - params.lastRunAt < cooldown) {
    return false;
  }
  return true;
}

export function loadContinuousSyncEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CONTINUOUS_SYNC_PREF_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function saveContinuousSyncEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(CONTINUOUS_SYNC_PREF_KEY, String(enabled));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalCatalogSnapshot(): LocalCatalogSnapshot | null {
  try {
    const raw = localStorage.getItem(LOCAL_CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalCatalogSnapshot;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalCatalogSnapshot(snapshot: LocalCatalogSnapshot): void {
  try {
    localStorage.setItem(LOCAL_CATALOG_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}
