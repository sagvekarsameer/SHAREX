import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SecretTapDetector,
  canGoBackInApp,
  canGoForwardInApp,
  getRoomRoute,
  getSafeFallbackParent,
  parseCmsSection,
  parseRoomTab,
  parseVaultSection,
  recordRouteVisit,
} from './routeHistory';

test('route parsers normalize valid and invalid segments safely', () => {
  assert.equal(parseRoomTab('files'), 'files');
  assert.equal(parseRoomTab('CONSOLE'), 'console');
  assert.equal(parseRoomTab('invalid'), 'transfers');
  assert.equal(parseVaultSection('photos'), 'photos');
  assert.equal(parseVaultSection('nope'), 'drive');
  assert.equal(parseCmsSection('media'), 'media');
  assert.equal(parseCmsSection('other'), 'devices');
  assert.equal(getRoomRoute('ab3-9kx', 'console'), '/room/AB39KX/console');
});

test('in-app route trail tracks back and forward without exiting app', () => {
  let trail = { entries: [] as string[], index: -1 };
  trail = recordRouteVisit(trail, '/', 'PUSH');
  assert.equal(canGoBackInApp(trail), false);

  trail = recordRouteVisit(trail, '/room/ABC123/transfers', 'PUSH');
  trail = recordRouteVisit(trail, '/room/ABC123/files', 'PUSH');
  trail = recordRouteVisit(trail, '/room/ABC123/console', 'PUSH');
  assert.equal(canGoBackInApp(trail), true);
  assert.equal(canGoForwardInApp(trail), false);

  // Simulate back pop
  trail = recordRouteVisit(trail, '/room/ABC123/files', 'POP');
  assert.equal(trail.index, 2);
  assert.equal(canGoBackInApp(trail), true);
  assert.equal(canGoForwardInApp(trail), true);

  // Simulate forward pop
  trail = recordRouteVisit(trail, '/room/ABC123/console', 'POP');
  assert.equal(trail.index, 3);
  assert.equal(canGoForwardInApp(trail), false);

  assert.equal(getSafeFallbackParent('/room/ABC123/console'), '/room/ABC123/transfers');
  assert.equal(getSafeFallbackParent('/room/ABC123/transfers'), '/');
  assert.equal(getSafeFallbackParent('/cms/devices/dev_1'), '/cms/devices');
});

test('SecretTapDetector triggers only after 5 taps within window', () => {
  const detector = new SecretTapDetector(5, 2500);
  assert.equal(detector.registerTap(1000).triggered, false);
  assert.equal(detector.registerTap(1200).triggered, false);
  assert.equal(detector.registerTap(1400).triggered, false);
  assert.equal(detector.registerTap(1600).triggered, false);
  assert.equal(detector.registerTap(1800).triggered, true);

  // Slow taps outside window reset cleanly
  assert.equal(detector.registerTap(5000).triggered, false);
  assert.equal(detector.registerTap(9000).remaining, 4);
});
