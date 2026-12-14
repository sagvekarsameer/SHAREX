import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { createSharexServer } from '../server/src/app';
import {
  apiClient,
  fetchIceConfig,
  fetchRoomStatus,
  fetchServerHealth,
} from '../src/api/httpClient';
import { createSharexStore } from '../src/store';
import {
  removePeerLink,
  resetRoomSession,
  setHasTurnConfigured,
  setNearbyRooms,
  setPendingApprovalCode,
  setRoom,
  setSelfPeerId,
  setSocketConnected,
  setWakeLockActive,
  upsertPeerLink,
} from '../src/store/roomSlice';
import {
  addNote,
  clearAllNotes,
  clearAllTransfers,
  patchTransfer,
  removeTransfer,
  upsertTransfer,
} from '../src/store/transfersSlice';
import {
  patchDirectMedia,
  removeRemoteSharedFs,
  resetRemoteFilesystemState,
  setActiveDirectPreviewKey,
  setLocalSharedFs,
  setRemoteSharedFs,
  upsertDirectMedia,
} from '../src/store/filesystemSlice';
import { mergeSettings, setTrustedDevices } from '../src/store/settingsSlice';
import { FileTypeBadge } from '../src/components/common/FileTypeIcon';
import { DirectMediaViewerModal } from '../src/components/preview/DirectMediaViewerModal';
import { SharedFilesystemPanel } from '../src/components/filesystem/SharedFilesystemPanel';
import { CommandConsolePanel } from '../src/components/console/CommandConsolePanel';
import { LandingPage } from '../src/pages/LandingPage';
import { SharexProvider } from '../src/contexts/SharexContext';
import type { FileCategory, RoomSnapshot, SharedFsEntry, SharedFsIndex } from '../src/types/sharex';

const MOCK_ROOM: RoomSnapshot = {
  code: 'K7P9MX',
  joinToken: 'tok_demo_123456',
  hostId: 'peer_host',
  createdAt: Date.now(),
  expiresAt: Date.now() + 60_000,
  requireApproval: true,
  discoverableOnNetwork: true,
  peers: [
    {
      id: 'peer_host',
      deviceId: 'dev_host',
      deviceName: 'MacBook Pro',
      deviceType: 'desktop',
      isHost: true,
      isTrusted: true,
      connectedAt: Date.now(),
      publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'abc', y: 'def' },
      publicKeyFingerprint: 'FP-HOST',
    },
    {
      id: 'peer_mobile',
      deviceId: 'dev_mobile',
      deviceName: 'Pixel Phone',
      deviceType: 'mobile',
      isHost: false,
      isTrusted: true,
      connectedAt: Date.now(),
      publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'ghi', y: 'jkl' },
      publicKeyFingerprint: 'FP-MOBILE',
    },
  ],
  pendingPeers: [],
};

const SAMPLE_FS_ENTRIES: SharedFsEntry[] = [
  {
    id: 'entry_vid',
    name: 'holiday-reel.mp4',
    path: 'holiday-reel.mp4',
    kind: 'file',
    size: 8_400_000,
    mimeType: 'video/mp4',
    lastModified: Date.now(),
  },
  {
    id: 'entry_img',
    name: 'sunset.png',
    path: 'sunset.png',
    kind: 'file',
    size: 420_000,
    mimeType: 'image/png',
    lastModified: Date.now(),
  },
  {
    id: 'entry_dir',
    name: 'Docs',
    path: 'Docs',
    kind: 'directory',
    size: 0,
    mimeType: 'inode/directory',
    lastModified: Date.now(),
  },
];

const SAMPLE_FS_INDEX: SharedFsIndex = {
  rootName: 'Camera Roll',
  updatedAt: Date.now(),
  writable: true,
  entries: SAMPLE_FS_ENTRIES,
};

describe('Frontend Axios HTTP Client Integration', () => {
  let serverInstance: Awaited<ReturnType<typeof createSharexServer>>;
  let baseUrl = '';
  const prevBaseUrl = apiClient.defaults.baseURL;

  before(async () => {
    serverInstance = await createSharexServer({ standalone: true });
    await new Promise<void>((resolve) => {
      serverInstance.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = serverInstance.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    apiClient.defaults.baseURL = baseUrl;
  });

  after(async () => {
    apiClient.defaults.baseURL = prevBaseUrl;
    await serverInstance.shutdown();
  });

  test('fetchIceConfig, fetchServerHealth, and fetchRoomStatus talk to backend cleanly via Axios', async () => {
    const health = await fetchServerHealth();
    assert.ok(health);
    assert.equal(health.ok, true);
    assert.equal(health.service, 'sharex-signaling');

    const ice = await fetchIceConfig();
    assert.ok(ice);
    assert.ok(Array.isArray(ice.iceServers));
    assert.ok(ice.iceServers.length >= 1);

    const missingRoom = await fetchRoomStatus('ZZZZZZ');
    assert.ok(missingRoom);
    assert.equal(missingRoom.ok, true);
    assert.equal(missingRoom.exists, false);
  });

  test('Axios helpers fail gracefully (return null, never throw) when backend is unreachable', async () => {
    const saved = apiClient.defaults.baseURL;
    apiClient.defaults.baseURL = 'http://127.0.0.1:1';
    try {
      const ice = await fetchIceConfig();
      const health = await fetchServerHealth();
      const status = await fetchRoomStatus('ABCDEF');
      assert.equal(ice, null);
      assert.equal(health, null);
      assert.equal(status, null);
    } finally {
      apiClient.defaults.baseURL = saved;
    }
  });
});

describe('Frontend Redux Store Full Slice Coverage', () => {
  test('roomSlice manages full session, links, nearby discovery, and clean reset', () => {
    const store = createSharexStore();
    store.dispatch(setSocketConnected(true));
    store.dispatch(setRoom(MOCK_ROOM));
    store.dispatch(setSelfPeerId('peer_host'));
    store.dispatch(setPendingApprovalCode('K7P9MX'));
    store.dispatch(setHasTurnConfigured(true));
    store.dispatch(setWakeLockActive(true));
    store.dispatch(
      upsertPeerLink({
        peerId: 'peer_mobile',
        link: {
          peerId: 'peer_mobile',
          status: 'connected',
          transport: 'p2p',
          encryptionReady: true,
          safetyCode: 'A1B2-C3D4',
          fingerprintVerified: true,
          iceConnectionState: 'connected',
        },
      })
    );
    store.dispatch(
      setNearbyRooms([
        {
          code: 'XYZ123',
          hostDeviceName: 'Studio Desktop',
          hostDeviceType: 'desktop',
          peerCount: 1,
          requireApproval: true,
        },
      ])
    );

    assert.equal(store.getState().room.room?.code, 'K7P9MX');
    assert.equal(store.getState().room.peerLinks.peer_mobile.status, 'connected');
    assert.equal(store.getState().room.nearbyRooms.length, 1);

    store.dispatch(removePeerLink('peer_mobile'));
    assert.equal(store.getState().room.peerLinks.peer_mobile, undefined);

    store.dispatch(resetRoomSession());
    assert.equal(store.getState().room.room, null);
    assert.equal(store.getState().room.selfPeerId, null);
    assert.equal(store.getState().room.pendingApprovalCode, null);
  });

  test('transfersSlice handles upsert, patch, remove, note deduplication, and clear', () => {
    const store = createSharexStore();
    store.dispatch(
      upsertTransfer({
        id: 'tx_video',
        fileName: 'movie.mp4',
        fileSize: 2_000_000,
        fileType: 'video/mp4',
        category: 'video',
        direction: 'outgoing',
        peerId: 'peer_mobile',
        peerName: 'Pixel Phone',
        senderName: 'MacBook Pro',
        receiverName: 'Pixel Phone',
        status: 'transferring',
        bytesTransferred: 0,
        totalChunks: 32,
        chunksCompleted: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        startedAt: 1000,
      })
    );
    store.dispatch(
      patchTransfer({ id: 'tx_video', patch: { bytesTransferred: 1_000_000, chunksCompleted: 16 } })
    );
    assert.equal(store.getState().transfers.items[0].bytesTransferred, 1_000_000);

    store.dispatch(removeTransfer('tx_video'));
    assert.equal(store.getState().transfers.items.length, 0);

    const note = {
      id: 'note_1',
      text: 'Encrypted hello',
      direction: 'incoming' as const,
      peerId: 'peer_mobile',
      peerName: 'Pixel Phone',
      createdAt: 1000,
    };
    store.dispatch(addNote(note));
    store.dispatch(addNote(note)); // Duplicate ID must be ignored
    assert.equal(store.getState().transfers.notes.length, 1);

    store.dispatch(clearAllTransfers());
    store.dispatch(clearAllNotes());
    assert.equal(store.getState().transfers.notes.length, 0);
  });

  test('filesystemSlice keeps local direct media cache when remote session resets', () => {
    const store = createSharexStore();
    store.dispatch(setLocalSharedFs(SAMPLE_FS_INDEX));
    store.dispatch(setRemoteSharedFs({ peerId: 'peer_mobile', index: SAMPLE_FS_INDEX }));

    store.dispatch(
      upsertDirectMedia({
        cacheKey: 'local:entry_img',
        target: 'local',
        entryId: 'entry_img',
        fileName: 'sunset.png',
        fileSize: 420_000,
        fileType: 'image/png',
        category: 'image',
        sourceLabel: 'MacBook Pro',
        status: 'ready',
        progress: 100,
        bytesLoaded: 420_000,
        blobUrl: 'blob:local-img',
      })
    );
    store.dispatch(
      upsertDirectMedia({
        cacheKey: 'peer_mobile:entry_vid',
        target: 'peer_mobile',
        entryId: 'entry_vid',
        fileName: 'holiday-reel.mp4',
        fileSize: 8_400_000,
        fileType: 'video/mp4',
        category: 'video',
        sourceLabel: 'Pixel Phone',
        status: 'loading',
        progress: 40,
        bytesLoaded: 3_360_000,
      })
    );
    store.dispatch(
      patchDirectMedia({
        cacheKey: 'peer_mobile:entry_vid',
        patch: { status: 'ready', progress: 100, blobUrl: 'blob:remote-vid' },
      })
    );
    store.dispatch(setActiveDirectPreviewKey('peer_mobile:entry_vid'));

    // Resetting remote session clears remote previews but keeps local cached media intact
    store.dispatch(resetRemoteFilesystemState());
    assert.equal(store.getState().filesystem.directMediaCache['peer_mobile:entry_vid'], undefined);
    assert.equal(store.getState().filesystem.activeDirectPreviewKey, null);
    assert.equal(store.getState().filesystem.directMediaCache['local:entry_img'].status, 'ready');

    store.dispatch(removeRemoteSharedFs('peer_mobile'));
    assert.equal(store.getState().filesystem.remoteSharedFs.peer_mobile, undefined);
  });

  test('settingsSlice merges privacy & security toggles and updates trusted devices', () => {
    const store = createSharexStore();
    store.dispatch(
      mergeSettings({
        deviceName: 'Office Laptop',
        requireHostApproval: true,
        allowRemoteCommands: false,
        showTechnicalDetails: false,
      })
    );
    store.dispatch(
      setTrustedDevices([
        {
          deviceId: 'dev_mobile',
          deviceName: 'Pixel Phone',
          deviceType: 'mobile',
          trustedAt: Date.now(),
        },
      ])
    );

    const state = store.getState().settings;
    assert.equal(state.settings.deviceName, 'Office Laptop');
    assert.equal(state.settings.allowRemoteCommands, false);
    assert.equal(state.settings.showTechnicalDetails, false);
    assert.equal(state.trustedDevices.length, 1);
  });
});

describe('Frontend React Production Component Render Verification', () => {
  test('FileTypeBadge renders crisp icons for every file category and directories', () => {
    const categories: FileCategory[] = [
      'video',
      'image',
      'audio',
      'pdf',
      'code',
      'spreadsheet',
      'archive',
      'text',
      'document',
      'other',
    ];
    for (const category of categories) {
      const html = renderToStaticMarkup(
        React.createElement(FileTypeBadge, { category, fileName: `sample.${category}`, size: 'md' })
      );
      assert.ok(html.includes('<svg'), `Expected SVG icon for category ${category}`);
    }
    const dirHtml = renderToStaticMarkup(
      React.createElement(FileTypeBadge, { isDirectory: true, fileName: 'Movies', size: 'sm' })
    );
    assert.ok(dirHtml.includes('<svg'));
  });

  test('DirectMediaViewerModal renders loading, direct video player, zoomable image, and error states from Redux', () => {
    // 1. Streaming progress state
    const loadingStore = createSharexStore();
    loadingStore.dispatch(
      upsertDirectMedia({
        cacheKey: 'peer_mobile:entry_vid',
        target: 'peer_mobile',
        entryId: 'entry_vid',
        fileName: 'holiday-reel.mp4',
        fileSize: 8_400_000,
        fileType: 'video/mp4',
        category: 'video',
        sourceLabel: 'Pixel Phone',
        status: 'loading',
        progress: 65,
        bytesLoaded: 5_460_000,
      })
    );
    loadingStore.dispatch(setActiveDirectPreviewKey('peer_mobile:entry_vid'));
    const loadingHtml = renderToStaticMarkup(
      <Provider store={loadingStore}>
        <DirectMediaViewerModal
          folderEntries={SAMPLE_FS_ENTRIES}
          activeTarget="peer_mobile"
          onSelectEntry={() => {}}
          onClose={() => {}}
        />
      </Provider>
    );
    assert.ok(loadingHtml.includes('Streaming directly from Pixel Phone'));
    assert.ok(loadingHtml.includes('65%'));

    // 2. Ready video player state
    loadingStore.dispatch(
      patchDirectMedia({
        cacheKey: 'peer_mobile:entry_vid',
        patch: { status: 'ready', progress: 100, blobUrl: 'blob:https://sharex/video-1' },
      })
    );
    const videoHtml = renderToStaticMarkup(
      <Provider store={loadingStore}>
        <DirectMediaViewerModal
          folderEntries={SAMPLE_FS_ENTRIES}
          activeTarget="peer_mobile"
          onSelectEntry={() => {}}
          onClose={() => {}}
        />
      </Provider>
    );
    assert.ok(videoHtml.includes('<video'));
    assert.ok(videoHtml.includes('blob:https://sharex/video-1'));
    assert.ok(videoHtml.includes('Save copy'));

    // 3. Ready image viewer state with strict referrerPolicy
    loadingStore.dispatch(
      upsertDirectMedia({
        cacheKey: 'peer_mobile:entry_img',
        target: 'peer_mobile',
        entryId: 'entry_img',
        fileName: 'sunset.png',
        fileSize: 420_000,
        fileType: 'image/png',
        category: 'image',
        sourceLabel: 'Pixel Phone',
        status: 'ready',
        progress: 100,
        bytesLoaded: 420_000,
        blobUrl: 'blob:https://sharex/image-1',
      })
    );
    loadingStore.dispatch(setActiveDirectPreviewKey('peer_mobile:entry_img'));
    const imgHtml = renderToStaticMarkup(
      <Provider store={loadingStore}>
        <DirectMediaViewerModal
          folderEntries={SAMPLE_FS_ENTRIES}
          activeTarget="peer_mobile"
          onSelectEntry={() => {}}
          onClose={() => {}}
        />
      </Provider>
    );
    assert.ok(imgHtml.includes('<img'));
    assert.ok(
      imgHtml.includes('referrerPolicy="no-referrer"') ||
        imgHtml.includes('referrerpolicy="no-referrer"')
    );

    // 4. Error state with retry action
    loadingStore.dispatch(
      patchDirectMedia({
        cacheKey: 'peer_mobile:entry_img',
        patch: { status: 'error', errorMessage: 'Peer disconnected mid-stream' },
      })
    );
    const errHtml = renderToStaticMarkup(
      <Provider store={loadingStore}>
        <DirectMediaViewerModal
          folderEntries={SAMPLE_FS_ENTRIES}
          activeTarget="peer_mobile"
          onSelectEntry={() => {}}
          onClose={() => {}}
        />
      </Provider>
    );
    assert.ok(errHtml.includes('Peer disconnected mid-stream'));
    assert.ok(errHtml.includes('Retry Stream'));
  });

  test('SharedFilesystemPanel renders Watch/View direct actions and folder browser from Redux', () => {
    const store = createSharexStore();
    store.dispatch(setRoom(MOCK_ROOM));
    store.dispatch(setSelfPeerId('peer_host'));
    store.dispatch(setLocalSharedFs(SAMPLE_FS_INDEX));
    store.dispatch(setRemoteSharedFs({ peerId: 'peer_mobile', index: SAMPLE_FS_INDEX }));

    const html = renderToStaticMarkup(
      <Provider store={store}>
        <SharexProvider>
          <SharedFilesystemPanel />
        </SharexProvider>
      </Provider>
    );
    assert.ok(html.includes('Shared Folders'));
    assert.ok(html.includes('holiday-reel.mp4'));
    assert.ok(html.includes('sunset.png'));
    assert.ok(html.includes('Watch'));
    assert.ok(html.includes('View'));
    assert.ok(html.includes('Pixel Phone'));
  });

  test('CommandConsolePanel and LandingPage render cleanly with zero leaked secrets', () => {
    const store = createSharexStore();
    store.dispatch(setRoom(MOCK_ROOM));
    store.dispatch(setSelfPeerId('peer_host'));

    const consoleHtml = renderToStaticMarkup(
      <Provider store={store}>
        <SharexProvider>
          <CommandConsolePanel />
        </SharexProvider>
      </Provider>
    );
    assert.ok(consoleHtml.includes('Command Console'));
    assert.ok(consoleHtml.includes('ls'));

    const landingHtml = renderToStaticMarkup(
      <Provider store={store}>
        <SharexProvider>
          <MemoryRouter>
            <LandingPage />
          </MemoryRouter>
        </SharexProvider>
      </Provider>
    );
    assert.ok(landingHtml.includes('Start Sharing'));
    assert.ok(landingHtml.includes('Join with Code'));
    assert.ok(landingHtml.includes('Install App'));
    assert.ok(!landingHtml.includes('REDIS_URL'));
    assert.ok(!landingHtml.includes('TURN_CREDENTIAL'));
  });

  test('PWAInstallButton renders install CTA and required PNG/SVG app icon assets exist', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { PWAInstallButton } = await import('../src/components/pwa/PWAInstallButton');
    const { OfflineIndicator } = await import('../src/components/pwa/OfflineIndicator');

    const btnHtml = renderToStaticMarkup(<PWAInstallButton variant="inline" label="Install App" />);
    assert.ok(btnHtml.includes('Install App'));
    assert.ok(btnHtml.includes('pwa-install-button'));

    // Online by default in Node environment -> OfflineIndicator renders nothing
    const offlineHtml = renderToStaticMarkup(<OfflineIndicator />);
    assert.equal(offlineHtml, '');

    // Verify all PWA PNG & SVG icon assets exist and have valid PNG headers
    const requiredPngs = [
      { file: 'public/pwa-192x192.png', width: 192, height: 192 },
      { file: 'public/pwa-512x512.png', width: 512, height: 512 },
      { file: 'public/pwa-maskable-512x512.png', width: 512, height: 512 },
      { file: 'public/apple-touch-icon.png', width: 180, height: 180 },
    ];
    for (const icon of requiredPngs) {
      const fullPath = path.resolve(process.cwd(), icon.file);
      assert.ok(fs.existsSync(fullPath), `Missing PWA icon ${icon.file}`);
      const buf = fs.readFileSync(fullPath);
      // PNG magic bytes 89 50 4E 47
      assert.equal(buf[0], 0x89);
      assert.equal(buf[1], 0x50);
      assert.equal(buf[2], 0x4e);
      assert.equal(buf[3], 0x47);
      assert.equal(buf.readUInt32BE(16), icon.width);
      assert.equal(buf.readUInt32BE(20), icon.height);
    }
    assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/icon.svg')));
  });

  test('client logger sanitizes sensitive keys and invite token query parameters', async () => {
    const { sanitizeClientMeta } = await import('../src/utils/logger');
    const clean = sanitizeClientMeta({
      roomCode: 'K7P9MX',
      joinToken: 'super-secret-join-token',
      privateKey: 'raw-key-material',
      ciphertext: 'encrypted-bytes',
      url: 'https://sharex.app/join/K7P9MX?t=secretToken123#fp=abc',
    });
    assert.equal(clean?.roomCode, 'K7P9MX');
    assert.equal(clean?.joinToken, '[REDACTED]');
    assert.equal(clean?.privateKey, '[REDACTED]');
    assert.equal(clean?.ciphertext, '[REDACTED]');
    assert.ok(typeof clean?.url === 'string' && !clean.url.includes('secretToken123'));
  });
});

