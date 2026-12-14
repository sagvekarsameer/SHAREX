import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytes,
  formatEta,
  formatRoomCode,
  getFileCategory,
  isValidRoomCode,
  packBinaryChunk,
  parseShareUrl,
  sanitizeFilename,
  unpackBinaryChunk,
} from './protocol';

test('room code formatting and validation handle Crockford Base32 rules', () => {
  assert.equal(formatRoomCode('ab2cd9'), 'AB2-CD9');
  assert.equal(isValidRoomCode('AB2-CD9'), true);
  assert.equal(isValidRoomCode('000-111'), false);
  assert.equal(isValidRoomCode('SHORT'), false);
});

test('binary chunk pack/unpack round-trips cleanly and rejects truncated buffers', () => {
  const iv = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const ciphertext = new Uint8Array(48).fill(0xab);
  const packed = packBinaryChunk({
    transferId: 'tx_987654',
    chunkIndex: 42,
    totalChunks: 120,
    iv,
    ciphertext,
  });

  const unpacked = unpackBinaryChunk(packed);
  assert.equal(unpacked.transferId, 'tx_987654');
  assert.equal(unpacked.chunkIndex, 42);
  assert.equal(unpacked.totalChunks, 120);
  assert.deepEqual(Array.from(unpacked.iv), Array.from(iv));
  assert.deepEqual(Array.from(unpacked.ciphertext), Array.from(ciphertext));

  assert.throws(() => unpackBinaryChunk(new ArrayBuffer(10)));
});

test('parseShareUrl extracts room code, join token, and #fp fingerprint fragment', () => {
  const res = parseShareUrl('https://sharex.app/room/AB2-CD9?t=tok_123#fp=deadbeef12345678');
  assert.equal(res.roomCode, 'AB2CD9');
  assert.equal(res.joinToken, 'tok_123');
  assert.equal(res.hostFingerprint, 'deadbeef12345678');

  const rawCode = parseShareUrl('k7p-9mx');
  assert.equal(rawCode.roomCode, 'K7P9MX');
});

test('file category, filename sanitization, and byte/ETA formatters work accurately', () => {
  assert.equal(getFileCategory('image/webp', 'photo.webp'), 'image');
  assert.equal(getFileCategory('application/pdf', 'spec.pdf'), 'pdf');
  assert.equal(getFileCategory('video/mp4', 'demo.mp4'), 'video');
  assert.equal(getFileCategory('audio/mpeg', 'track.mp3'), 'audio');
  assert.equal(getFileCategory('', 'notes.md'), 'text');
  assert.equal(sanitizeFilename('../../etc/passwd'), '.._.._etc_passwd');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(250 * 1024 * 1024), '250 MB');
  assert.equal(formatEta(95), '1m 35s');
});
