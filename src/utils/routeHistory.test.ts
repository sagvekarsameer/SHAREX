import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIDDEN_CMS_BASE,
  HIDDEN_VAULT_BASE,
  PRIMARY_APP_ORIGIN,
  SecretTapDetector,
  canGoBackInApp,
  canGoForwardInApp,
  getHiddenCmsRoute,
  getHiddenVaultRoute,
  getRoomRoute,
  getSafeFallbackParent,
  parseCmsSection,
  parseRoomTab,
  parseVaultSection,
  recordRouteVisit,
  resolveSecretTimeTrigger,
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
  assert.equal(getHiddenCmsRoute('devices', 'dev_1'), `${HIDDEN_CMS_BASE}/devices/dev_1`);
  assert.equal(getHiddenVaultRoute('photos'), `${HIDDEN_VAULT_BASE}/photos`);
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
  assert.equal(getSafeFallbackParent(`${HIDDEN_CMS_BASE}/devices/dev_1`), `${HIDDEN_CMS_BASE}/devices`);
});

test('resolveSecretTimeTrigger restricts CMS to owner and redirects mirror hosts to www.sharex.in', () => {
  // Owner on purchased domain enters hidden CMS internally
  assert.deepEqual(
    resolveSecretTimeTrigger({ isAdmin: true, isSignedIn: true, currentHostname: 'www.sharex.in' }),
    { kind: 'internal', path: `${HIDDEN_CMS_BASE}/devices` }
  );
  // Owner on legacy Vercel mirror redirects to www.sharex.in hidden CMS
  assert.deepEqual(
    resolveSecretTimeTrigger({ isAdmin: true, isSignedIn: true, currentHostname: 'sharex-brown.vercel.app' }),
    { kind: 'redirect', url: `${PRIMARY_APP_ORIGIN}${HIDDEN_CMS_BASE}/devices` }
  );
  // Non-admin user NEVER accesses hidden CMS
  assert.deepEqual(
    resolveSecretTimeTrigger({ isAdmin: false, isSignedIn: true, currentHostname: 'www.sharex.in' }),
    { kind: 'noop' }
  );
  assert.deepEqual(
    resolveSecretTimeTrigger({ isAdmin: false, isSignedIn: true, currentHostname: 'sharex-brown.vercel.app' }),
    { kind: 'redirect', url: PRIMARY_APP_ORIGIN }
  );
});

test('SecretTapDetector triggers only after required rapid clicks within window', () => {
  const detector = new SecretTapDetector(3, 1800);
  assert.equal(detector.registerTap(1000).triggered, false);
  assert.equal(detector.registerTap(1200).triggered, false);
  assert.equal(detector.registerTap(1400).triggered, true);

  // Slow clicks outside window reset cleanly
  assert.equal(detector.registerTap(5000).triggered, false);
  assert.equal(detector.registerTap(9000).remaining, 2);
});
