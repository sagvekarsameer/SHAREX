import test from 'node:test';
import assert from 'node:assert/strict';
import { createSharexStore } from './index';
import { upsertTransfer, patchTransfer, addNote } from './transfersSlice';
import {
  upsertDirectMedia,
  patchDirectMedia,
  setActiveDirectPreviewKey,
  removeRemoteSharedFs,
} from './filesystemSlice';
import { setSocketConnected, setHasTurnConfigured } from './roomSlice';

test('Redux transfersSlice upserts and patches transfer progress cleanly', () => {
  const store = createSharexStore();
  store.dispatch(
    upsertTransfer({
      id: 'tx_1',
      fileName: 'clip.mp4',
      fileSize: 120_000,
      fileType: 'video/mp4',
      category: 'video',
      direction: 'incoming',
      peerId: 'p1',
      peerName: 'Phone',
      senderName: 'Phone',
      receiverName: 'PC',
      status: 'transferring',
      bytesTransferred: 0,
      totalChunks: 2,
      chunksCompleted: 0,
      speedBytesPerSec: 0,
      etaSeconds: null,
      startedAt: 1000,
    })
  );

  store.dispatch(
    patchTransfer({
      id: 'tx_1',
      patch: { bytesTransferred: 120_000, chunksCompleted: 2, status: 'completed' },
    })
  );

  const tx = store.getState().transfers.items[0];
  assert.equal(tx.status, 'completed');
  assert.equal(tx.bytesTransferred, 120_000);

  store.dispatch(
    addNote({
      id: 'n1',
      text: 'hello',
      direction: 'incoming',
      peerId: 'p1',
      peerName: 'Phone',
      createdAt: 2000,
    })
  );
  assert.equal(store.getState().transfers.notes.length, 1);
});

test('Redux filesystemSlice tracks direct media streaming progress and cleans up on peer disconnect', () => {
  const store = createSharexStore();
  const key = 'peerA:entry_1';
  store.dispatch(
    upsertDirectMedia({
      cacheKey: key,
      target: 'peerA',
      entryId: 'entry_1',
      fileName: 'vacation.mp4',
      fileSize: 500_000,
      fileType: 'video/mp4',
      category: 'video',
      sourceLabel: 'Pixel Phone',
      status: 'loading',
      progress: 10,
      bytesLoaded: 50_000,
    })
  );
  store.dispatch(setActiveDirectPreviewKey(key));
  store.dispatch(
    patchDirectMedia({
      cacheKey: key,
      patch: { status: 'ready', progress: 100, bytesLoaded: 500_000, blobUrl: 'blob:demo' },
    })
  );

  assert.equal(store.getState().filesystem.directMediaCache[key].status, 'ready');
  assert.equal(store.getState().filesystem.activeDirectPreviewKey, key);

  // Disconnecting peerA automatically evicts peerA's cached previews
  store.dispatch(removeRemoteSharedFs('peerA'));
  assert.equal(store.getState().filesystem.directMediaCache[key], undefined);
  assert.equal(store.getState().filesystem.activeDirectPreviewKey, null);
});

test('Redux roomSlice updates connection and TURN flags', () => {
  const store = createSharexStore();
  store.dispatch(setSocketConnected(true));
  store.dispatch(setHasTurnConfigured(true));
  assert.equal(store.getState().room.socketConnected, true);
  assert.equal(store.getState().room.hasTurnConfigured, true);
});
