import test from 'node:test';
import assert from 'node:assert/strict';
import { EasyShareManager, normalizeWaveGroup } from './easyShareManager';

test('normalizeWaveGroup sanitizes and enforces minimum 4-character pins', () => {
  assert.equal(normalizeWaveGroup(' ab-12 '), 'AB12');
  assert.equal(normalizeWaveGroup('wave99'), 'WAVE99');
  assert.equal(normalizeWaveGroup('ab'), null);
  assert.equal(normalizeWaveGroup(null), null);
});

test('EasyShareManager discovers peers on same network and isolates different networks', () => {
  const manager = new EasyShareManager();
  manager.announcePeer({
    socketId: 'sock-a',
    deviceId: 'dev_aaaaaaaaaaaa',
    deviceName: 'MacBook Pro',
    deviceType: 'desktop',
    networkHash: 'wifi-home-1',
    now: 1000,
  });
  manager.announcePeer({
    socketId: 'sock-b',
    deviceId: 'dev_bbbbbbbbbbbb',
    deviceName: 'Pixel Phone',
    deviceType: 'mobile',
    networkHash: 'wifi-home-1',
    now: 1100,
  });
  manager.announcePeer({
    socketId: 'sock-c',
    deviceId: 'dev_cccccccccccc',
    deviceName: 'Coffee Shop Laptop',
    deviceType: 'desktop',
    networkHash: 'wifi-cafe-2',
    now: 1200,
  });

  const peersForA = manager.getNearbyPeersFor('sock-a');
  assert.equal(peersForA.length, 1);
  assert.equal(peersForA[0].socketId, 'sock-b');
  assert.equal(peersForA[0].sameNetwork, true);
  assert.equal(manager.getNearbyPeersFor('sock-c').length, 0);
});

test('EasyShareManager links cross-network peers when sharing a Wave Group pin', () => {
  const manager = new EasyShareManager();
  manager.announcePeer({
    socketId: 'sock-a',
    deviceId: 'dev_aaaaaaaaaaaa',
    deviceName: 'Home PC',
    deviceType: 'desktop',
    networkHash: 'net-1',
    waveGroup: 'WAVE',
    now: 1000,
  });
  manager.announcePeer({
    socketId: 'sock-b',
    deviceId: 'dev_bbbbbbbbbbbb',
    deviceName: '5G Phone',
    deviceType: 'mobile',
    networkHash: 'net-cellular',
    waveGroup: 'wave',
    now: 1050,
  });

  const peersForA = manager.getNearbyPeersFor('sock-a');
  assert.equal(peersForA.length, 1);
  assert.equal(peersForA[0].deviceName, '5G Phone');
  assert.equal(peersForA[0].sameNetwork, false);
  assert.equal(peersForA[0].sameWaveGroup, true);
});

test('hidden peers are not visible to others and cannot receive unsolicited requests', () => {
  const manager = new EasyShareManager();
  manager.announcePeer({
    socketId: 'sock-a',
    deviceId: 'dev_aaaaaaaaaaaa',
    deviceName: 'Sender',
    deviceType: 'desktop',
    networkHash: 'net-1',
  });
  manager.announcePeer({
    socketId: 'sock-b',
    deviceId: 'dev_bbbbbbbbbbbb',
    deviceName: 'Hidden Phone',
    deviceType: 'mobile',
    networkHash: 'net-1',
    visible: false,
  });

  assert.equal(manager.getNearbyPeersFor('sock-a').length, 0);
  const reqRes = manager.createTransferRequest({
    fromSocketId: 'sock-a',
    targetSocketId: 'sock-b',
    roomCode: 'ABCDEF',
    joinToken: 'secret-token',
    files: [{ name: 'photo.jpg', size: 1200, mimeType: 'image/jpeg' }],
  });
  assert.equal(reqRes.ok, false);
});

test('transfer request hides room credentials until recipient accepts and cleans up on decline/expire', () => {
  const manager = new EasyShareManager({ requestTtlMs: 5000 });
  manager.announcePeer({
    socketId: 'sock-a',
    deviceId: 'dev_aaaaaaaaaaaa',
    deviceName: 'Desktop',
    deviceType: 'desktop',
    networkHash: 'net-1',
  });
  manager.announcePeer({
    socketId: 'sock-b',
    deviceId: 'dev_bbbbbbbbbbbb',
    deviceName: 'Phone',
    deviceType: 'mobile',
    networkHash: 'net-1',
  });

  const created = manager.createTransferRequest({
    fromSocketId: 'sock-a',
    targetSocketId: 'sock-b',
    roomCode: 'K7P9MX',
    joinToken: 'tok_secret_123',
    files: [{ name: 'deck.pdf', size: 2048, mimeType: 'application/pdf' }],
    now: 1000,
  });

  assert.equal(created.ok, true);
  if (!created.ok) return;

  // Public payload must never expose roomCode or joinToken before accept
  assert.equal('roomCode' in created.publicRequest, false);
  assert.equal('joinToken' in created.publicRequest, false);
  assert.equal(created.publicRequest.totalBytes, 2048);

  // Wrong socket cannot accept
  const wrongAccept = manager.acceptTransferRequest(created.request.requestId, 'sock-a', 2000);
  assert.equal(wrongAccept.ok, false);

  // Target accepts and receives credentials
  const accepted = manager.acceptTransferRequest(created.request.requestId, 'sock-b', 2000);
  assert.equal(accepted.ok, true);
  if (accepted.ok) {
    assert.equal(accepted.request.roomCode, 'K7P9MX');
    assert.equal(accepted.request.joinToken, 'tok_secret_123');
  }

  // Re-accepting is rejected (idempotent one-time token)
  const secondAccept = manager.acceptTransferRequest(created.request.requestId, 'sock-b', 2100);
  assert.equal(secondAccept.ok, false);

  // Expiration sweep removes stale requests
  const created2 = manager.createTransferRequest({
    fromSocketId: 'sock-a',
    targetSocketId: 'sock-b',
    roomCode: 'M9P2RT',
    joinToken: 'tok_2',
    files: [{ name: 'clip.mp4', size: 5000, mimeType: 'video/mp4' }],
    now: 3000,
  });
  assert.equal(created2.ok, true);
  const expired = manager.sweepExpiredRequests(9000);
  assert.equal(expired.length, 1);
});

test('reconnecting from the same tab evicts stale socket without hiding separate tabs', () => {
  const manager = new EasyShareManager();
  manager.announcePeer({
    socketId: 'sock-old',
    deviceId: 'dev_same_pc_1234',
    tabInstanceId: 'tab-alpha-1',
    deviceName: 'My Laptop',
    deviceType: 'desktop',
    networkHash: 'net-1',
  });
  // Same tab reconnects with a new socket ID before old socket times out
  manager.announcePeer({
    socketId: 'sock-new',
    deviceId: 'dev_same_pc_1234',
    tabInstanceId: 'tab-alpha-1',
    deviceName: 'My Laptop',
    deviceType: 'desktop',
    networkHash: 'net-1',
  });
  assert.equal(manager.getNearbyPeersFor('sock-new').length, 0);

  // Opening a second distinct tab on the same PC is still discoverable
  manager.announcePeer({
    socketId: 'sock-tab2',
    deviceId: 'dev_same_pc_1234',
    tabInstanceId: 'tab-beta-2',
    deviceName: 'My Laptop (Tab 2)',
    deviceType: 'desktop',
    networkHash: 'net-1',
  });
  assert.equal(manager.getNearbyPeersFor('sock-new').length, 1);
  assert.equal(manager.getNearbyPeersFor('sock-new')[0].socketId, 'sock-tab2');
});
