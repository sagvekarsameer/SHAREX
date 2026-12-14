import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFirebaseAuthError,
  extractOAuthAccessToken,
  resolveFirebaseAuthDomain,
  shouldAttemptGisAutoConnect,
  shouldOfferRedirectFallback,
} from './authHelpers';

test('resolveFirebaseAuthDomain uses branded custom domain on sharex.in and keeps default on dev/preview', () => {
  const defaultDomain = 'gen-lang-client-0649928994.firebaseapp.com';

  assert.equal(resolveFirebaseAuthDomain(defaultDomain, 'www.sharex.in'), 'www.sharex.in');
  assert.equal(resolveFirebaseAuthDomain(defaultDomain, 'sharex.in'), 'sharex.in');
  assert.equal(resolveFirebaseAuthDomain(defaultDomain, 'WWW.SHAREX.IN'), 'www.sharex.in');

  // Preview and local dev keep the default Firebase authDomain so OAuth continues working
  assert.equal(resolveFirebaseAuthDomain(defaultDomain, 'localhost'), defaultDomain);
  assert.equal(resolveFirebaseAuthDomain(defaultDomain, 'sharex-brown.vercel.app'), defaultDomain);
  assert.equal(
    resolveFirebaseAuthDomain(defaultDomain, 'ais-dev-example.asia-east1.run.app'),
    defaultDomain
  );

  // Explicit env override takes precedence and normalizes protocol/trailing slash
  assert.equal(
    resolveFirebaseAuthDomain(defaultDomain, 'localhost', 'https://auth.sharex.in/'),
    'auth.sharex.in'
  );
});

test('shouldAttemptGisAutoConnect enables silent auto-connect on production top-level online windows only', () => {
  assert.equal(
    shouldAttemptGisAutoConnect({
      hostname: 'www.sharex.in',
      isEmbedded: false,
      isOnline: true,
      hasOAuthClientId: true,
      hasSignedOutManually: false,
    }),
    true
  );

  assert.equal(
    shouldAttemptGisAutoConnect({
      hostname: 'sharex.in',
      isEmbedded: false,
      isOnline: true,
      hasOAuthClientId: true,
      hasSignedOutManually: false,
    }),
    true
  );

  // Never run auto-connect after manual sign-out, inside iframes, offline, or on localhost without forceEnable
  assert.equal(
    shouldAttemptGisAutoConnect({
      hostname: 'www.sharex.in',
      isEmbedded: false,
      isOnline: true,
      hasOAuthClientId: true,
      hasSignedOutManually: true,
    }),
    false
  );
  assert.equal(
    shouldAttemptGisAutoConnect({
      hostname: 'www.sharex.in',
      isEmbedded: true,
      isOnline: true,
      hasOAuthClientId: true,
      hasSignedOutManually: false,
    }),
    false
  );
  assert.equal(
    shouldAttemptGisAutoConnect({
      hostname: 'localhost',
      isEmbedded: false,
      isOnline: true,
      hasOAuthClientId: true,
      hasSignedOutManually: false,
    }),
    false
  );
  assert.equal(
    shouldAttemptGisAutoConnect({
      hostname: 'www.sharex.in',
      isEmbedded: false,
      isOnline: false,
      hasOAuthClientId: true,
      hasSignedOutManually: false,
    }),
    false
  );
});

test('classifies auth errors cleanly without leaking Firebase URLs, external URLs, or emails', () => {
  const codes = [
    'auth/unauthorized-domain',
    'auth/popup-blocked',
    'auth/popup-closed-by-user',
    'auth/cancelled-popup-request',
    'auth/operation-not-allowed',
    'auth/network-request-failed',
    'auth/unknown',
  ];

  for (const code of codes) {
    const result = classifyFirebaseAuthError(
      {
        code,
        message:
          'Firebase: Error (auth/internal) https://gen-lang-client-0649928994.firebaseapp.com sagvekarsameer2025@gmail.com',
      },
      { hostname: 'www.sharex.in', isEmbedded: false }
    );
    assert.equal(result.code, code);
    assert.doesNotMatch(result.message, /firebase/i);
    assert.doesNotMatch(result.message, /gen-lang-client/i);
    assert.doesNotMatch(result.message, /https?:\/\//i);
    assert.doesNotMatch(result.message, /www\.sharex\.in/i);
    assert.doesNotMatch(result.message, /sagvekarsameer/i);
  }
});

test('offers redirect fallback for popup-blocked and popup-closed-by-user ONLY on top-level windows', () => {
  assert.equal(shouldOfferRedirectFallback('auth/popup-blocked', false), true);
  assert.equal(shouldOfferRedirectFallback('auth/popup-closed-by-user', false), true);
  assert.equal(shouldOfferRedirectFallback('auth/popup-blocked', true), false);
  assert.equal(shouldOfferRedirectFallback('auth/popup-closed-by-user', true), false);
  assert.equal(shouldOfferRedirectFallback('auth/unauthorized-domain', false), false);

  const topLevelClosed = classifyFirebaseAuthError(
    { code: 'auth/popup-closed-by-user' },
    { hostname: 'www.sharex.in', isEmbedded: false }
  );
  assert.equal(topLevelClosed.canRetryWithRedirect, true);
  assert.match(topLevelClosed.message, /Full-Page Sign-In/);

  const embeddedClosed = classifyFirebaseAuthError(
    { code: 'auth/popup-closed-by-user' },
    { hostname: 'ais-dev.run.app', isEmbedded: true }
  );
  assert.equal(embeddedClosed.canRetryWithRedirect, false);
  assert.doesNotMatch(embeddedClosed.message, /Full-Page Sign-In/);
});

test('extractOAuthAccessToken returns null instead of throwing when Drive token is absent', () => {
  assert.equal(extractOAuthAccessToken(null), null);
  assert.equal(extractOAuthAccessToken(undefined), null);
  assert.equal(extractOAuthAccessToken({ accessToken: '' }), null);
  assert.equal(extractOAuthAccessToken({ accessToken: '   ' }), null);
  assert.equal(extractOAuthAccessToken({ accessToken: 'ya29.valid-token' }), 'ya29.valid-token');
});
