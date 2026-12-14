import { clearAccessToken } from '../firebase/firebase';
import { mediaCache } from '../utils/mediaCache';

export class GoogleAuthExpiredError extends Error {
  constructor(message = 'Your Google Drive session expired. Please sign in again to refresh access.') {
    super(message);
    this.name = 'GoogleAuthExpiredError';
  }
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
  thumbnailLink?: string;
  webViewLink?: string;
  iconLink?: string;
  isFolder: boolean;
  category: 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'other';
  parents?: string[];
}

export interface DriveListResult {
  files: DriveFileItem[];
  nextPageToken?: string;
  fromCache: boolean;
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export function classifyDriveCategory(mimeType: string, fileName: string): DriveFileItem['category'] {
  const mime = (mimeType || '').toLowerCase();
  const ext = fileName.toLowerCase().split('.').pop() || '';
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'avif'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'm4v'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) {
    return 'audio';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    mime.startsWith('application/vnd.google-apps.') ||
    mime.includes('document') ||
    mime.includes('spreadsheet') ||
    mime.includes('presentation') ||
    mime.startsWith('text/')
  ) {
    return 'document';
  }
  return 'other';
}

function mapRawDriveFile(raw: Record<string, unknown>): DriveFileItem {
  const mimeType = String(raw.mimeType || 'application/octet-stream');
  const name = String(raw.name || 'Untitled');
  const isFolder = mimeType === FOLDER_MIME;
  return {
    id: String(raw.id || ''),
    name,
    mimeType,
    size: Number(raw.size || 0),
    modifiedTime: String(raw.modifiedTime || ''),
    thumbnailLink: typeof raw.thumbnailLink === 'string' ? raw.thumbnailLink : undefined,
    webViewLink: typeof raw.webViewLink === 'string' ? raw.webViewLink : undefined,
    iconLink: typeof raw.iconLink === 'string' ? raw.iconLink : undefined,
    isFolder,
    category: isFolder ? 'other' : classifyDriveCategory(mimeType, name),
    parents: Array.isArray(raw.parents) ? raw.parents.map(String) : undefined,
  };
}

function escapeDriveQueryValue(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function listDriveFiles(params: {
  accessToken: string;
  mode: 'drive' | 'photos' | 'videos';
  folderId?: string;
  searchQuery?: string;
  pageToken?: string;
  bypassCache?: boolean;
  pageSize?: number;
}): Promise<DriveListResult> {
  const {
    accessToken,
    mode,
    folderId = 'root',
    searchQuery = '',
    pageToken = '',
    bypassCache = false,
    pageSize = 60,
  } = params;

  const cleanSearch = searchQuery.trim();
  const cacheKey = `drive:list:${mode}:${folderId}:${cleanSearch.toLowerCase()}:${pageToken}:${pageSize}`;

  if (!bypassCache) {
    const cached = await mediaCache.getJson<{ files: DriveFileItem[]; nextPageToken?: string }>(cacheKey);
    if (cached) {
      return {
        files: cached.files,
        nextPageToken: cached.nextPageToken,
        fromCache: true,
      };
    }
  }

  const clauses: string[] = ['trashed = false'];
  if (mode === 'photos') {
    clauses.push("mimeType contains 'image/'");
  } else if (mode === 'videos') {
    clauses.push("mimeType contains 'video/'");
  } else if (!cleanSearch) {
    clauses.push(`'${escapeDriveQueryValue(folderId)}' in parents`);
  }

  if (cleanSearch) {
    clauses.push(`name contains '${escapeDriveQueryValue(cleanSearch)}'`);
  }

  const url = new URL(`${DRIVE_API_BASE}/files`);
  url.searchParams.set('q', clauses.join(' and '));
  url.searchParams.set('pageSize', String(Math.min(100, Math.max(10, pageSize))));
  url.searchParams.set(
    'fields',
    'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,iconLink,parents)'
  );
  url.searchParams.set('orderBy', mode === 'drive' ? 'folder,modifiedTime desc' : 'modifiedTime desc');
  if (pageToken) {
    url.searchParams.set('pageToken', pageToken);
  }

  const response = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (response.status === 401) {
    clearAccessToken();
    throw new GoogleAuthExpiredError();
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Google Drive request failed (${response.status}): ${errText.slice(0, 140)}`);
  }

  const json = (await response.json()) as {
    files?: Record<string, unknown>[];
    nextPageToken?: string;
  };

  const files = (json.files || []).map(mapRawDriveFile).filter((f) => Boolean(f.id));
  await mediaCache.setJson(cacheKey, { files, nextPageToken: json.nextPageToken }, 5 * 60 * 1000);

  return {
    files,
    nextPageToken: json.nextPageToken,
    fromCache: false,
  };
}

function getExportMimeForGoogleApp(mimeType: string): { mime: string; ext: string } | null {
  switch (mimeType) {
    case 'application/vnd.google-apps.document':
      return { mime: 'application/pdf', ext: '.pdf' };
    case 'application/vnd.google-apps.spreadsheet':
      return { mime: 'text/csv', ext: '.csv' };
    case 'application/vnd.google-apps.presentation':
      return { mime: 'application/pdf', ext: '.pdf' };
    default:
      return null;
  }
}

export async function fetchDriveMediaBlob(params: {
  accessToken: string;
  file: DriveFileItem;
  bypassCache?: boolean;
}): Promise<{ blob: Blob; objectUrl: string; downloadName: string; fromCache: boolean }> {
  const { accessToken, file, bypassCache = false } = params;
  const exportTarget = getExportMimeForGoogleApp(file.mimeType);
  const downloadName = exportTarget && !file.name.endsWith(exportTarget.ext)
    ? `${file.name}${exportTarget.ext}`
    : file.name;
  const cacheKey = `drive:blob:${file.id}:${exportTarget?.mime || 'media'}`;

  if (!bypassCache) {
    const cached = await mediaCache.getMediaBlobUrl(cacheKey);
    if (cached) {
      return {
        blob: cached.blob,
        objectUrl: cached.objectUrl,
        downloadName,
        fromCache: true,
      };
    }
  }

  const endpoint = exportTarget
    ? `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent(exportTarget.mime)}`
    : `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}?alt=media`;

  const response = await fetch(endpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (response.status === 401) {
    clearAccessToken();
    throw new GoogleAuthExpiredError();
  }

  if (!response.ok) {
    throw new Error(`Could not fetch "${file.name}" from Google Drive (${response.status}).`);
  }

  const blob = await response.blob();
  const saved = await mediaCache.setMediaBlob(cacheKey, blob, 30 * 60 * 1000);
  return {
    blob: saved.blob,
    objectUrl: saved.objectUrl,
    downloadName,
    fromCache: false,
  };
}
