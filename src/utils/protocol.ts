import type { DeviceType, FileCategory } from '../types/sharex';

export const CHUNK_SIZE_BYTES = 64 * 1024; // 64 KB high-throughput SCTP-safe chunk size across modern browsers
export const OPFS_THRESHOLD_BYTES = 50 * 1024 * 1024; // Use OPFS streaming storage above 50 MB when available

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatRoomCode(raw: string): string {
  const clean = normalizeRoomCode(raw).slice(0, 6);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)}-${clean.slice(3)}`;
}

export function isValidRoomCode(raw: string): boolean {
  const clean = normalizeRoomCode(raw);
  return /^[A-HJ-NP-TV-Z2-9]{6}$/.test(clean);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 100 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 1) return '< 1s';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function formatCountdown(expiresAt: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((expiresAt - now) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  return cleaned.slice(0, 180) || 'shared-file';
}

export function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

export function getFileCategory(mimeType: string, fileName: string): FileCategory {
  const mime = (mimeType || '').toLowerCase();
  const ext = getFileExtension(fileName);

  if (
    mime.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp', 'avif', 'heic', 'heif', 'ico'].includes(ext)
  ) {
    return 'image';
  }
  if (
    mime.startsWith('video/') ||
    ['mp4', 'webm', 'mov', 'mkv', 'avi', 'ogv', 'm4v', 'wmv', 'flv', '3gp', 'mpeg', 'mpg', 'mts'].includes(ext)
  ) {
    return 'video';
  }
  if (
    mime.startsWith('audio/') ||
    ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'wma', 'opus'].includes(ext)
  ) {
    return 'audio';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    mime === 'text/csv' ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    ['csv', 'xls', 'xlsx', 'ods', 'numbers', 'tsv'].includes(ext)
  ) {
    return 'spreadsheet';
  }
  if (
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'text/javascript' ||
    mime === 'application/javascript' ||
    [
      'ts',
      'tsx',
      'js',
      'jsx',
      'mjs',
      'cjs',
      'css',
      'scss',
      'html',
      'xml',
      'json',
      'yaml',
      'yml',
      'py',
      'go',
      'rs',
      'java',
      'kt',
      'swift',
      'c',
      'cpp',
      'h',
      'cs',
      'php',
      'rb',
      'sh',
      'bat',
      'ps1',
      'sql',
      'toml',
      'ini',
      'env',
    ].includes(ext)
  ) {
    return 'code';
  }
  if (mime.startsWith('text/') || ['txt', 'md', 'markdown', 'log', 'rtf'].includes(ext)) {
    return 'text';
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'dmg', 'iso'].includes(ext)) {
    return 'archive';
  }
  if (['doc', 'docx', 'ppt', 'pptx', 'odt', 'pages', 'key', 'epub'].includes(ext)) {
    return 'document';
  }
  return 'other';
}

export function isSvgFile(mimeType: string, fileName: string): boolean {
  return mimeType.toLowerCase() === 'image/svg+xml' || getFileExtension(fileName) === 'svg';
}

/**
 * Compact binary framing for encrypted chunks sent over WebRTC DataChannel:
 * [0..1]   uint16: transferId byte length (L)
 * [2..2+L] utf8:   transferId
 * [+0..4]  uint32: chunkIndex
 * [+4..8]  uint32: totalChunks
 * [+8..20] 12B:    AES-GCM IV
 * [+20..]  bytes:  AES-GCM ciphertext + 16B auth tag
 */
export function packBinaryChunk(params: {
  transferId: string;
  chunkIndex: number;
  totalChunks: number;
  iv: Uint8Array;
  ciphertext: Uint8Array;
}): ArrayBuffer {
  const idBytes = new TextEncoder().encode(params.transferId);
  if (params.iv.byteLength !== 12) {
    throw new Error('AES-GCM IV must be 12 bytes.');
  }
  const totalLen = 2 + idBytes.byteLength + 4 + 4 + 12 + params.ciphertext.byteLength;
  const buffer = new ArrayBuffer(totalLen);
  const view = new DataView(buffer);
  const out = new Uint8Array(buffer);

  let offset = 0;
  view.setUint16(offset, idBytes.byteLength, false);
  offset += 2;

  out.set(idBytes, offset);
  offset += idBytes.byteLength;

  view.setUint32(offset, params.chunkIndex, false);
  offset += 4;

  view.setUint32(offset, params.totalChunks, false);
  offset += 4;

  out.set(params.iv, offset);
  offset += 12;

  out.set(params.ciphertext, offset);
  return buffer;
}

export function unpackBinaryChunk(buffer: ArrayBuffer): {
  transferId: string;
  chunkIndex: number;
  totalChunks: number;
  iv: Uint8Array;
  ciphertext: Uint8Array;
} {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength < 2 + 4 + 4 + 12 + 16) {
    throw new Error('Encrypted chunk frame is truncated.');
  }

  let offset = 0;
  const idLen = view.getUint16(offset, false);
  offset += 2;
  if (offset + idLen + 20 > bytes.byteLength) {
    throw new Error('Invalid chunk header length.');
  }

  const transferId = new TextDecoder().decode(bytes.subarray(offset, offset + idLen));
  offset += idLen;

  const chunkIndex = view.getUint32(offset, false);
  offset += 4;

  const totalChunks = view.getUint32(offset, false);
  offset += 4;

  const iv = bytes.slice(offset, offset + 12);
  offset += 12;

  const ciphertext = bytes.slice(offset);
  return { transferId, chunkIndex, totalChunks, iv, ciphertext };
}

export function parseShareUrl(input: string): {
  roomCode: string | null;
  joinToken?: string;
  hostFingerprint?: string;
} {
  const trimmed = input.trim();
  if (isValidRoomCode(trimmed)) {
    return { roomCode: normalizeRoomCode(trimmed) };
  }

  try {
    const url = new URL(trimmed);
    const match = url.pathname.match(/\/(?:room|join)\/([A-Za-z0-9-]+)/i);
    const rawCode = match?.[1] || url.searchParams.get('code') || '';
    const roomCode = isValidRoomCode(rawCode) ? normalizeRoomCode(rawCode) : null;
    const joinToken = url.searchParams.get('t') || undefined;
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    const hostFingerprint = hashParams.get('fp') || undefined;
    return { roomCode, joinToken, hostFingerprint };
  } catch {
    return { roomCode: null };
  }
}

export function detectDeviceType(): DeviceType {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent;
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua)) return 'tablet';
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return 'mobile';
  if (typeof window !== 'undefined' && window.innerWidth <= 768) return 'mobile';
  return 'desktop';
}

export function generateDefaultDeviceName(): string {
  if (typeof navigator === 'undefined') return 'My Device';
  const ua = navigator.userAgent;
  let os = 'Desktop';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android Phone';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
  else if (/Windows/i.test(ua)) os = 'Windows PC';
  else if (/Linux/i.test(ua)) os = 'Linux PC';

  let browser = '';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';

  return browser ? `${os} (${browser})` : os;
}
