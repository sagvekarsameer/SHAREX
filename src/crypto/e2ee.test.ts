import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBufferSha256,
  decryptChunk,
  decryptNoteText,
  deriveTransferAesKey,
  encryptChunk,
  encryptNoteText,
  establishPeerCryptoSession,
  generateLocalIdentity,
  randomBytes,
} from './e2ee';

test('ECDH + HKDF + AES-256-GCM round-trips chunks and produces identical safety codes on both peers', async () => {
  const alice = await generateLocalIdentity();
  const bob = await generateLocalIdentity();

  const aliceSession = await establishPeerCryptoSession(alice, bob.publicKeyJwk);
  const bobSession = await establishPeerCryptoSession(bob, alice.publicKeyJwk);

  assert.equal(aliceSession.safetyCode, bobSession.safetyCode);
  assert.match(aliceSession.safetyCode, /^\d{3}-\d{3}$/);
  assert.equal(aliceSession.remoteFingerprint, bob.fingerprint);
  assert.equal(bobSession.remoteFingerprint, alice.fingerprint);

  const salt = randomBytes(16);
  const transferId = 'tx-demo-01';
  const aliceKey = await deriveTransferAesKey(aliceSession.hkdfBaseKey, transferId, salt);
  const bobKey = await deriveTransferAesKey(bobSession.hkdfBaseKey, transferId, salt);

  const original = new TextEncoder().encode('Hello SHAREX end-to-end encrypted chunk payload!');
  const { iv, ciphertext } = await encryptChunk({
    aesKey: aliceKey,
    plaintext: original,
    transferId,
    chunkIndex: 0,
    totalChunks: 3,
  });

  const decrypted = await decryptChunk({
    aesKey: bobKey,
    iv,
    ciphertext,
    transferId,
    chunkIndex: 0,
    totalChunks: 3,
  });

  assert.deepEqual(Array.from(decrypted), Array.from(original));
  assert.equal(await computeBufferSha256(original), await computeBufferSha256(decrypted));
});

test('AES-256-GCM rejects tampered ciphertext and reordered chunk indices (AAD mismatch)', async () => {
  const alice = await generateLocalIdentity();
  const bob = await generateLocalIdentity();
  const aliceSession = await establishPeerCryptoSession(alice, bob.publicKeyJwk);
  const bobSession = await establishPeerCryptoSession(bob, alice.publicKeyJwk);

  const salt = randomBytes(16);
  const transferId = 'tx-tamper';
  const aliceKey = await deriveTransferAesKey(aliceSession.hkdfBaseKey, transferId, salt);
  const bobKey = await deriveTransferAesKey(bobSession.hkdfBaseKey, transferId, salt);

  const { iv, ciphertext } = await encryptChunk({
    aesKey: aliceKey,
    plaintext: new TextEncoder().encode('Sensitive blueprint data'),
    transferId,
    chunkIndex: 1,
    totalChunks: 5,
  });

  // 1. Reordered chunkIndex fails AAD check
  await assert.rejects(() =>
    decryptChunk({
      aesKey: bobKey,
      iv,
      ciphertext,
      transferId,
      chunkIndex: 2,
      totalChunks: 5,
    })
  );

  // 2. Single flipped bit in ciphertext fails GCM authentication tag
  const corrupted = new Uint8Array(ciphertext);
  corrupted[0] ^= 0xff;
  await assert.rejects(() =>
    decryptChunk({
      aesKey: bobKey,
      iv,
      ciphertext: corrupted,
      transferId,
      chunkIndex: 1,
      totalChunks: 5,
    })
  );
});

test('E2EE text notes encrypt and decrypt cleanly between peers', async () => {
  const alice = await generateLocalIdentity();
  const bob = await generateLocalIdentity();
  const aliceSession = await establishPeerCryptoSession(alice, bob.publicKeyJwk);
  const bobSession = await establishPeerCryptoSession(bob, alice.publicKeyJwk);

  const encrypted = await encryptNoteText(
    aliceSession.hkdfBaseKey,
    'note-123',
    'https://sharex.local/docs?secret=42'
  );
  const decrypted = await decryptNoteText(bobSession.hkdfBaseKey, 'note-123', encrypted);
  assert.equal(decrypted, 'https://sharex.local/docs?secret=42');
});
