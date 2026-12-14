import test from 'node:test';
import assert from 'node:assert/strict';
import type { SharexSettings, TransferItem, TrustedDeviceRecord } from '../types/sharex';
import {
  MAX_SYNCED_RECENT_TRANSFERS,
  MAX_SYNCED_TRUSTED_DEVICES,
  computeSyncSignature,
  extractBehavioralSettings,
  mergeSettingsWithCloud,
  mergeTransferHistory,
  mergeTrustedDevices,
  sanitizeTransferSummary,
  serializeBoundedJsonArray,
} from './userCloudSync';

test('mergeSettingsWithCloud applies newer cloud preferences while keeping local deviceName', () => {
  const local: SharexSettings = {
    deviceName: 'Sameer Pixel 9',
    autoAcceptTransfers: true,
    requireHostApproval: true,
    discoverableOnNetwork: true,
    allowRemoteCommands: true,
    showTechnicalDetails: false,
  };

  const mergedNewerCloud = mergeSettingsWithCloud(
    local,
    1000,
    {
      autoAcceptTransfers: false,
      requireHostApproval: false,
      discoverableOnNetwork: true,
      allowRemoteCommands: false,
      showTechnicalDetails: true,
    },
    2000
  );

  assert.equal(mergedNewerCloud.deviceName, 'Sameer Pixel 9');
  assert.equal(mergedNewerCloud.autoAcceptTransfers, false);
  assert.equal(mergedNewerCloud.showTechnicalDetails, true);

  const mergedOlderCloud = mergeSettingsWithCloud(
    local,
    5000,
    {
      autoAcceptTransfers: false,
      requireHostApproval: false,
      discoverableOnNetwork: false,
      allowRemoteCommands: false,
      showTechnicalDetails: true,
    },
    2000
  );

  assert.equal(mergedOlderCloud.autoAcceptTransfers, true);
  assert.equal(mergedOlderCloud.showTechnicalDetails, false);
});

test('mergeTrustedDevices deduplicates by deviceId, keeps latest timestamp, and caps at 50', () => {
  const local: TrustedDeviceRecord[] = [
    { deviceId: 'dev_1', deviceName: 'Old Name', deviceType: 'desktop', trustedAt: 100 },
    { deviceId: 'dev_2', deviceName: 'Phone', deviceType: 'mobile', trustedAt: 300 },
  ];
  const cloud: TrustedDeviceRecord[] = [
    { deviceId: 'dev_1', deviceName: 'Updated PC', deviceType: 'desktop', trustedAt: 500 },
    { deviceId: 'dev_3', deviceName: 'Tablet', deviceType: 'tablet', trustedAt: 400 },
  ];

  const merged = mergeTrustedDevices(local, cloud);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].deviceId, 'dev_1');
  assert.equal(merged[0].deviceName, 'Updated PC');

  const large: TrustedDeviceRecord[] = Array.from({ length: 70 }, (_, idx) => ({
    deviceId: `dev_${idx}`,
    deviceName: `Device ${idx}`,
    deviceType: 'desktop',
    trustedAt: idx,
  }));
  assert.equal(mergeTrustedDevices(large, []).length, MAX_SYNCED_TRUSTED_DEVICES);
});

test('sanitizeTransferSummary strips blobs and merges transfer history capped at 30', () => {
  const tx: TransferItem = {
    id: 'tx_1',
    fileName: 'vacation.mp4',
    fileSize: 45_000_000,
    fileType: 'video/mp4',
    category: 'video',
    direction: 'outgoing',
    peerId: 'p1',
    peerName: 'Phone',
    senderName: 'PC',
    receiverName: 'Phone',
    status: 'completed',
    bytesTransferred: 45_000_000,
    chunksCompleted: 100,
    totalChunks: 100,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    startedAt: 1000,
    completedAt: 2500,
    blobUrl: 'blob:http://localhost/secret',
  };

  const summary = sanitizeTransferSummary(tx);
  assert.equal(summary.id, 'tx_1');
  assert.equal(summary.peerName, 'Phone');
  assert.equal('blobUrl' in summary, false);

  const many = Array.from({ length: 45 }, (_, i) => ({
    ...summary,
    id: `tx_${i}`,
    timestamp: i * 100,
  }));
  const merged = mergeTransferHistory(many, [summary]);
  assert.equal(merged.length, MAX_SYNCED_RECENT_TRANSFERS);
  assert.equal(merged[0].id, 'tx_44');
});

test('serializeBoundedJsonArray enforces max length and computeSyncSignature detects changes', () => {
  const huge = Array.from({ length: 200 }, (_, i) => ({ id: `id_${i}`, payload: 'x'.repeat(200) }));
  const serialized = serializeBoundedJsonArray(huge, 1000);
  assert.ok(serialized.length <= 1000);
  assert.ok(Array.isArray(JSON.parse(serialized)));

  const baseSettings = extractBehavioralSettings({
    deviceName: 'A',
    autoAcceptTransfers: true,
    requireHostApproval: true,
    discoverableOnNetwork: true,
    allowRemoteCommands: true,
    showTechnicalDetails: false,
  });
  const sig1 = computeSyncSignature({ settings: baseSettings, trustedDevices: [], recentTransfers: [] });
  const sig2 = computeSyncSignature({
    settings: { ...baseSettings, showTechnicalDetails: true },
    trustedDevices: [],
    recentTransfers: [],
  });
  assert.notEqual(sig1, sig2);
});
