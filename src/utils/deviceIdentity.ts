import type { SharedFsEntry, SharedFsIndex, TrustedDeviceRecord } from '../types/sharex';
import { sanitizeFilename } from './protocol';

const DEVICE_ID_STORAGE_KEY = 'sharex:device-id:v1';
const TRUSTED_DEVICES_STORAGE_KEY = 'sharex:trusted-devices:v1';

export function getOrCreatePersistentDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
      return existing;
    }
  } catch {
    // Fallback if storage unavailable
  }

  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const generated = `dev_${hex}`;

  try {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
  } catch {
    // Ignore storage errors
  }
  return generated;
}

export function loadTrustedDevices(): TrustedDeviceRecord[] {
  try {
    const raw = localStorage.getItem(TRUSTED_DEVICES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TrustedDeviceRecord =>
        item &&
        typeof item.deviceId === 'string' &&
        typeof item.deviceName === 'string' &&
        typeof item.trustedAt === 'number'
    );
  } catch {
    return [];
  }
}

export function saveTrustedDevices(list: TrustedDeviceRecord[]): void {
  try {
    localStorage.setItem(TRUSTED_DEVICES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeRelativeFsPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .map((seg) => sanitizeFilename(seg))
    .join('/');
}

/**
 * Builds a structured SharedFsIndex and an opaque entryId -> File lookup map
 * from a list of File objects (supports both webkitRelativePath folders and flat file lists).
 */
export function buildSharedFsFromFiles(
  files: Array<{
    name: string;
    size: number;
    type: string;
    lastModified: number;
    webkitRelativePath?: string;
  }>,
  fallbackRootName = 'Shared Folder'
): { index: SharedFsIndex; pathById: Map<string, number> } {
  const dirPaths = new Set<string>();
  const entries: SharedFsEntry[] = [];
  const pathById = new Map<string, number>();

  let detectedRootName = fallbackRootName;
  const hasRelativeRoot = files.some(
    (f) => typeof f.webkitRelativePath === 'string' && f.webkitRelativePath.includes('/')
  );

  if (hasRelativeRoot) {
    const firstWithRel = files.find((f) => f.webkitRelativePath?.includes('/'));
    if (firstWithRel?.webkitRelativePath) {
      const topSegment = firstWithRel.webkitRelativePath.split('/')[0]?.trim();
      if (topSegment) detectedRootName = sanitizeFilename(topSegment);
    }
  }

  files.forEach((file, idx) => {
    const rawRel =
      hasRelativeRoot && file.webkitRelativePath
        ? file.webkitRelativePath.split('/').slice(1).join('/')
        : file.name;

    const cleanPath = normalizeRelativeFsPath(rawRel || file.name);
    if (!cleanPath) return;

    const parts = cleanPath.split('/');
    // Ensure all intermediate directories exist in index
    for (let depth = 1; depth < parts.length; depth++) {
      const folderPath = parts.slice(0, depth).join('/');
      dirPaths.add(folderPath);
    }

    const id = `fsf_${idx}_${cleanPath.length}`;
    entries.push({
      id,
      name: parts[parts.length - 1],
      path: cleanPath,
      kind: 'file',
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      lastModified: file.lastModified || Date.now(),
    });
    pathById.set(id, idx);
  });

  const dirEntries: SharedFsEntry[] = Array.from(dirPaths)
    .sort()
    .map((dirPath, idx) => {
      const parts = dirPath.split('/');
      return {
        id: `fsd_${idx}_${dirPath.length}`,
        name: parts[parts.length - 1],
        path: dirPath,
        kind: 'directory',
        size: 0,
        mimeType: 'inode/directory',
        lastModified: Date.now(),
      };
    });

  entries.sort((a, b) => a.path.localeCompare(b.path));

  return {
    index: {
      rootName: detectedRootName,
      updatedAt: Date.now(),
      writable: false,
      entries: [...dirEntries, ...entries],
    },
    pathById,
  };
}

/**
 * Returns direct child directories and files inside `currentPath` ("" for root).
 */
export function getEntriesAtFolder(
  entries: SharedFsEntry[],
  currentPath: string
): SharedFsEntry[] {
  const prefix = currentPath ? `${currentPath}/` : '';
  const direct = entries.filter((entry) => {
    if (!entry.path.startsWith(prefix)) return false;
    const remainder = entry.path.slice(prefix.length);
    return remainder.length > 0 && !remainder.includes('/');
  });

  return direct.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function getBreadcrumbSegments(
  currentPath: string
): Array<{ label: string; path: string }> {
  if (!currentPath) return [];
  const parts = currentPath.split('/').filter(Boolean);
  return parts.map((label, idx) => ({
    label,
    path: parts.slice(0, idx + 1).join('/'),
  }));
}
