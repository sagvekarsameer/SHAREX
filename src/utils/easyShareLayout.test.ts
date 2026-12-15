import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRadarPeerPositions,
  generateWavePin,
  normalizeClientWavePin,
  type EasyShareNearbyPeer,
} from './easyShareLayout';

function makePeer(idx: number): EasyShareNearbyPeer {
  return {
    socketId: `sock-${idx}`,
    deviceId: `dev_00000000000${idx}`,
    deviceName: `Device ${idx}`,
    deviceType: idx % 2 === 0 ? 'mobile' : 'desktop',
    sameNetwork: true,
    sameWaveGroup: false,
    joinedAt: 1000 + idx * 10,
  };
}

test('computeRadarPeerPositions places peers safely away from center hub without collisions', () => {
  assert.deepEqual(computeRadarPeerPositions([]), []);

  const sixPeers = Array.from({ length: 6 }, (_, i) => makePeer(i + 1));
  const placed = computeRadarPeerPositions(sixPeers);
  assert.equal(placed.length, 6);

  // First 4 on inner ring, next 2 on outer ring
  assert.equal(placed.filter((p) => p.ring === 1).length, 4);
  assert.equal(placed.filter((p) => p.ring === 2).length, 2);

  // Every node must stay well outside center hub (>= 25% away from 50,50) and inside bounds
  for (const node of placed) {
    const distFromCenter = Math.hypot(node.xPct - 50, node.yPct - 50);
    assert.ok(distFromCenter >= 25, `Node too close to center: ${distFromCenter}`);
    assert.ok(node.xPct >= 12 && node.xPct <= 88);
    assert.ok(node.yPct >= 12 && node.yPct <= 88);
  }

  // Pairwise minimum distance check so labels/avatars never stack
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const dist = Math.hypot(placed[i].xPct - placed[j].xPct, placed[i].yPct - placed[j].yPct);
      assert.ok(dist >= 10, `Nodes ${i} and ${j} collided (dist=${dist})`);
    }
  }
});

test('Wave Pin normalization and generation produce clean uppercase pins', () => {
  assert.equal(normalizeClientWavePin(' ab-9x! '), 'AB9X');
  assert.equal(normalizeClientWavePin('abcdef123'), 'ABCDEF');
  const pin = generateWavePin(4);
  assert.equal(pin.length, 4);
  assert.match(pin, /^[A-Z0-9]{4}$/);
});
