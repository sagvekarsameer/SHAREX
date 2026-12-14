import test from 'node:test';
import assert from 'node:assert/strict';
import type { DriveFileItem } from '../services/googleDriveClient';
import type { SharedFsIndex } from '../types/sharex';
import {
  buildUnifiedCatalogDrafts,
  diffCatalogChanges,
  getLocalDirectBlobKey,
  shouldRunContinuousSync,
} from './continuousSync';

function makeDriveFile(overrides: Partial<DriveFileItem>): DriveFileItem {
  return {
    id: overrides.id || 'file_1',
    name: overrides.name || 'photo.jpg',
    mimeType: overrides.mimeType || 'image/jpeg',
    size: overrides.size ?? 2048,
    modifiedTime: '2026-12-14T10:00:00Z',
    thumbnailLink: overrides.thumbnailLink || 'https://example.com/thumb.jpg',
    webViewLink: overrides.webViewLink || 'https://drive.google.com/file/d/file_1',
    isFolder: overrides.isFolder ?? false,
    category: overrides.category || 'image',
  };
}

test('buildUnifiedCatalogDrafts merges local folder, direct transfers (all file types), photos, videos, and drive without duplicates', () => {
  const sharedFs: SharedFsIndex = {
    rootName: 'CameraRoll',
    updatedAt: 1000,
    writable: false,
    entries: [
      { id: 'dir_1', path: 'DCIM', name: 'DCIM', kind: 'directory', size: 0, mimeType: '', lastModified: 1000 },
      {
        id: 'file_1',
        path: 'DCIM/sunset.png',
        name: 'sunset.png',
        kind: 'file',
        size: 5120,
        mimeType: 'image/png',
        lastModified: 1000,
      },
      {
        id: 'file_2',
        path: 'Archive/backup.zip',
        name: 'backup.zip',
        kind: 'file',
        size: 12000,
        mimeType: 'application/zip',
        lastModified: 1000,
      },
    ],
  };

  const completedTransfers = [
    {
      id: 'tx_1',
      fileName: 'receipt.pdf',
      fileType: 'application/pdf',
      fileSize: 9400,
      status: 'completed' as const,
    },
    {
      id: 'tx_2',
      fileName: 'pending.png',
      fileType: 'image/png',
      fileSize: 1200,
      status: 'transferring' as const, // excluded until completed
    },
  ];

  const photo = makeDriveFile({ id: 'p1', name: 'trip.jpg', category: 'image', mimeType: 'image/jpeg' });
  const video = makeDriveFile({ id: 'v1', name: 'clip.mp4', category: 'video', mimeType: 'video/mp4' });
  const doc = makeDriveFile({ id: 'd1', name: 'notes.pdf', category: 'pdf', mimeType: 'application/pdf' });
  const folder = makeDriveFile({ id: 'f1', name: 'My Folder', isFolder: true, category: 'other' });

  const result = buildUnifiedCatalogDrafts({
    driveFiles: [doc, photo, folder],
    photoFiles: [photo],
    videoFiles: [video],
    localSharedFs: sharedFs,
    completedTransfers,
  });

  assert.equal(result.localFolderCount, 3); // 1 completed transfer + 2 local files
  assert.equal(result.photosCount, 1);
  assert.equal(result.videosCount, 1);
  assert.equal(result.driveCount, 1);
  assert.equal(result.items.length, 6);
  assert.equal(result.items[0].category, 'pdf');
  assert.equal(result.items[1].category, 'image');
  assert.equal(result.items[2].category, 'other');
  assert.ok(getLocalDirectBlobKey(result.items[0].itemId).startsWith('local-direct:'));
});

test('direct no-cloud mode indexes all file types with zero Drive/Photos files', () => {
  const result = buildUnifiedCatalogDrafts({
    completedTransfers: [
      { id: 'img1', fileName: 'cam_001.jpg', fileType: 'image/jpeg', fileSize: 400000, status: 'completed' },
      { id: 'vid1', fileName: 'clip.mp4', fileType: 'video/mp4', fileSize: 2000000, status: 'completed' },
      { id: 'aud1', fileName: 'voice.mp3', fileType: 'audio/mpeg', fileSize: 500000, status: 'completed' },
      { id: 'doc1', fileName: 'report.docx', fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', fileSize: 55000, status: 'completed' },
      { id: 'zip1', fileName: 'bundle.zip', fileType: 'application/zip', fileSize: 99000, status: 'completed' },
    ],
  });

  assert.equal(result.localFolderCount, 5);
  assert.deepEqual(
    result.items.map((i) => i.category),
    ['image', 'video', 'audio', 'document', 'other']
  );
});

test('diffCatalogChanges separates create, update, skip, and stale local deletes safely', () => {
  const existing = [
    {
      itemId: 'gd_1',
      source: 'google_photos' as const,
      name: 'same.jpg',
      mimeType: 'image/jpeg',
      category: 'image' as const,
      sizeBytes: 1000,
      thumbnailUrl: 'https://thumb/1',
      webViewLink: 'https://drive/1',
    },
    {
      itemId: 'gd_2',
      source: 'google_drive' as const,
      name: 'old-name.pdf',
      mimeType: 'application/pdf',
      category: 'pdf' as const,
      sizeBytes: 2000,
      thumbnailUrl: '',
      webViewLink: 'https://drive/2',
    },
    {
      itemId: 'lf_removed_file',
      source: 'local_folder' as const,
      name: 'removed.txt',
      mimeType: 'text/plain',
      category: 'document' as const,
      sizeBytes: 50,
      thumbnailUrl: '',
      webViewLink: '',
    },
  ];

  const incoming = [
    {
      itemId: 'gd_1',
      source: 'google_photos' as const,
      externalFileId: '1',
      name: 'same.jpg',
      mimeType: 'image/jpeg',
      category: 'image' as const,
      sizeBytes: 1000,
      thumbnailUrl: 'https://thumb/1',
      webViewLink: 'https://drive/1',
    },
    {
      itemId: 'gd_2',
      source: 'google_drive' as const,
      externalFileId: '2',
      name: 'renamed.pdf',
      mimeType: 'application/pdf',
      category: 'pdf' as const,
      sizeBytes: 2500,
      thumbnailUrl: '',
      webViewLink: 'https://drive/2',
    },
    {
      itemId: 'gd_3',
      source: 'google_photos' as const,
      externalFileId: '3',
      name: 'brand-new.mp4',
      mimeType: 'video/mp4',
      category: 'video' as const,
      sizeBytes: 90000,
      thumbnailUrl: 'https://thumb/3',
      webViewLink: 'https://drive/3',
    },
  ];

  const plan = diffCatalogChanges(existing, incoming, { pruneStaleLocalFolder: true });
  assert.equal(plan.unchangedCount, 1);
  assert.equal(plan.toCreate.length, 1);
  assert.equal(plan.toCreate[0].itemId, 'gd_3');
  assert.equal(plan.toUpdate.length, 1);
  assert.equal(plan.toUpdate[0].itemId, 'gd_2');
  assert.deepEqual(plan.toDeleteLocalIds, ['lf_removed_file']);
});

test('shouldRunContinuousSync enforces online, visibility, enabled, cooldown, and offline local-direct mode', () => {
  assert.equal(
    shouldRunContinuousSync({
      enabled: true,
      isOnline: false,
      isDocumentVisible: true,
      isSyncing: false,
      lastRunAt: null,
      now: 100_000,
    }),
    false
  );

  // Offline local-direct sync IS allowed when allowLocalDirectOffline is true
  assert.equal(
    shouldRunContinuousSync({
      enabled: true,
      isOnline: false,
      isDocumentVisible: true,
      isSyncing: false,
      lastRunAt: null,
      now: 100_000,
      allowLocalDirectOffline: true,
    }),
    true
  );

  // Hidden tab blocked unless forced
  assert.equal(
    shouldRunContinuousSync({
      enabled: true,
      isOnline: true,
      isDocumentVisible: false,
      isSyncing: false,
      lastRunAt: null,
      now: 100_000,
    }),
    false
  );

  // Within cooldown blocked
  assert.equal(
    shouldRunContinuousSync({
      enabled: true,
      isOnline: true,
      isDocumentVisible: true,
      isSyncing: false,
      lastRunAt: 95_000,
      now: 100_000,
      minIntervalMs: 20_000,
    }),
    false
  );

  // Past cooldown allowed
  assert.equal(
    shouldRunContinuousSync({
      enabled: true,
      isOnline: true,
      isDocumentVisible: true,
      isSyncing: false,
      lastRunAt: 70_000,
      now: 100_000,
      minIntervalMs: 20_000,
    }),
    true
  );
});
