import type { PublicKeyJwk } from '../types/sharex';

const subtle = globalThis.crypto.subtle;

export interface LocalIdentity {
  keyPair: CryptoKeyPair;
  publicKeyJwk: PublicKeyJwk;
  fingerprint: string;
}

export interface PeerCryptoSession {
  hkdfBaseKey: CryptoKey;
  safetyCode: string;
  remoteFingerprint: string;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/**
 * Computes a deterministic 32-hex-char SHA-256 fingerprint of an ECDH P-256 public key JWK.
 */
export async function computePublicKeyFingerprint(jwk: PublicKeyJwk): Promise<string> {
  const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return bytesToHex(new Uint8Array(digest)).slice(0, 32);
}

/**
 * Generates an ephemeral ECDH P-256 keypair for this browser session.
 * Private keys are marked non-extractable and never leave the device.
 */
export async function generateLocalIdentity(): Promise<LocalIdentity> {
  const keyPair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false, // private key is non-extractable!
    ['deriveBits']
  );

  const exported = (await subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey;
  const publicKeyJwk: PublicKeyJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: exported.x || '',
    y: exported.y || '',
  };

  const fingerprint = await computePublicKeyFingerprint(publicKeyJwk);
  return { keyPair, publicKeyJwk, fingerprint };
}

/**
 * Performs authenticated ECDH key agreement with a remote peer's P-256 public key,
 * returning an HKDF base key and a symmetric 6-digit visual Safety Code for MITM verification.
 */
export async function establishPeerCryptoSession(
  localIdentity: LocalIdentity,
  remotePublicJwk: PublicKeyJwk
): Promise<PeerCryptoSession> {
  const remotePublicKey = await subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: remotePublicJwk.x, y: remotePublicJwk.y, ext: true },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedSecretBits = await subtle.deriveBits(
    { name: 'ECDH', public: remotePublicKey },
    localIdentity.keyPair.privateKey,
    256
  );

  const hkdfBaseKey = await subtle.importKey('raw', sharedSecretBits, 'HKDF', false, ['deriveKey']);

  const remoteFingerprint = await computePublicKeyFingerprint(remotePublicJwk);
  const sortedFps = [localIdentity.fingerprint, remoteFingerprint].sort();

  const safetyInput = new Uint8Array(
    new TextEncoder().encode(`sharex-safety-v1:${sortedFps[0]}:${sortedFps[1]}:`).byteLength +
      sharedSecretBits.byteLength
  );
  const prefixBytes = new TextEncoder().encode(`sharex-safety-v1:${sortedFps[0]}:${sortedFps[1]}:`);
  safetyInput.set(prefixBytes, 0);
  safetyInput.set(new Uint8Array(sharedSecretBits), prefixBytes.byteLength);

  const safetyDigest = new Uint8Array(await subtle.digest('SHA-256', safetyInput));
  const num =
    ((safetyDigest[0] << 24) |
      (safetyDigest[1] << 16) |
      (safetyDigest[2] << 8) |
      safetyDigest[3]) >>>
    0;
  const sixDigits = (num % 1_000_000).toString().padStart(6, '0');
  const safetyCode = `${sixDigits.slice(0, 3)}-${sixDigits.slice(3)}`;

  return {
    hkdfBaseKey,
    safetyCode,
    remoteFingerprint,
  };
}

/**
 * Derives a unique AES-256-GCM key for a specific file transfer or text note via HKDF-SHA-256.
 */
export async function deriveTransferAesKey(
  hkdfBaseKey: CryptoKey,
  transferId: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const saltCopy = new Uint8Array(salt);
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltCopy,
      info: new TextEncoder().encode(`sharex-aes256gcm-v1:${transferId}`),
    },
    hkdfBaseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function buildChunkAad(transferId: string, chunkIndex: number, totalChunks: number): Uint8Array {
  return new TextEncoder().encode(`sharex-chunk:${transferId}:${chunkIndex}:${totalChunks}`);
}

/**
 * Encrypts a single file chunk using AES-256-GCM with a unique 96-bit IV and authenticated AAD
 * binding (transferId, chunkIndex, totalChunks) against reordering or replay.
 */
export async function encryptChunk(params: {
  aesKey: CryptoKey;
  plaintext: Uint8Array;
  transferId: string;
  chunkIndex: number;
  totalChunks: number;
}): Promise<{ iv: Uint8Array; ciphertext: Uint8Array }> {
  const iv = randomBytes(12);
  const aad = buildChunkAad(params.transferId, params.chunkIndex, params.totalChunks);
  const plaintextCopy = new Uint8Array(params.plaintext);

  const encrypted = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(iv),
      additionalData: new Uint8Array(aad),
      tagLength: 128,
    },
    params.aesKey,
    plaintextCopy
  );

  return {
    iv,
    ciphertext: new Uint8Array(encrypted),
  };
}

/**
 * Decrypts and authenticates a single file chunk using AES-256-GCM.
 * Throws if ciphertext, IV, chunk index, totalChunks, or transferId was tampered with.
 */
export async function decryptChunk(params: {
  aesKey: CryptoKey;
  iv: Uint8Array;
  ciphertext: Uint8Array;
  transferId: string;
  chunkIndex: number;
  totalChunks: number;
}): Promise<Uint8Array> {
  const aad = buildChunkAad(params.transferId, params.chunkIndex, params.totalChunks);
  const decrypted = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(params.iv),
      additionalData: new Uint8Array(aad),
      tagLength: 128,
    },
    params.aesKey,
    new Uint8Array(params.ciphertext)
  );
  return new Uint8Array(decrypted);
}

/**
 * Encrypts a UTF-8 text note / clipboard snippet using HKDF + AES-256-GCM.
 */
export async function encryptNoteText(
  hkdfBaseKey: CryptoKey,
  noteId: string,
  text: string
): Promise<{ saltBase64: string; ivBase64: string; ciphertextBase64: string }> {
  const salt = randomBytes(16);
  const aesKey = await deriveTransferAesKey(hkdfBaseKey, `note:${noteId}`, salt);
  const { iv, ciphertext } = await encryptChunk({
    aesKey,
    plaintext: new TextEncoder().encode(text),
    transferId: `note:${noteId}`,
    chunkIndex: 0,
    totalChunks: 1,
  });
  return {
    saltBase64: bytesToBase64(salt),
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(ciphertext),
  };
}

export async function decryptNoteText(
  hkdfBaseKey: CryptoKey,
  noteId: string,
  payload: { saltBase64: string; ivBase64: string; ciphertextBase64: string }
): Promise<string> {
  const salt = base64ToBytes(payload.saltBase64);
  const iv = base64ToBytes(payload.ivBase64);
  const ciphertext = base64ToBytes(payload.ciphertextBase64);
  const aesKey = await deriveTransferAesKey(hkdfBaseKey, `note:${noteId}`, salt);
  const plainBytes = await decryptChunk({
    aesKey,
    iv,
    ciphertext,
    transferId: `note:${noteId}`,
    chunkIndex: 0,
    totalChunks: 1,
  });
  return new TextDecoder().decode(plainBytes);
}

export async function computeBufferSha256(data: ArrayBuffer | Uint8Array): Promise<string> {
  const copy = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data);
  const digest = await subtle.digest('SHA-256', copy);
  return bytesToHex(new Uint8Array(digest));
}
