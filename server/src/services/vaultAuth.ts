import crypto from 'node:crypto';

export interface VaultAuthOptions {
  envPasscode?: string;
  signingSecret?: string;
  tokenTtlMs?: number;
  maxFailedAttempts?: number;
  lockoutWindowMs?: number;
}

export interface VaultStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'unconfigured';
  lockedOut: boolean;
  retryAfterSec: number;
}

interface StoredHash {
  salt: string;
  derivedHex: string;
}

interface RateBucket {
  failures: number;
  resetAt: number;
}

const SCRYPT_KEYLEN = 64;
const DEFAULT_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const DEFAULT_MAX_FAILURES = 5;
const DEFAULT_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

function hashPasscode(passcode: string, saltHex?: string): StoredHash {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, SCRYPT_KEYLEN);
  return { salt, derivedHex: derived.toString('hex') };
}

function verifyPasscodeHash(passcode: string, stored: StoredHash): boolean {
  const candidate = crypto.scryptSync(passcode, stored.salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(stored.derivedHex, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export class VaultAuthService {
  private readonly envHash: StoredHash | null;
  private claimedHash: StoredHash | null = null;
  private readonly signingKey: Buffer;
  private readonly tokenTtlMs: number;
  private readonly maxFailedAttempts: number;
  private readonly lockoutWindowMs: number;
  private readonly failureBuckets = new Map<string, RateBucket>();
  private readonly revokedTokenIds = new Map<string, number>();

  constructor(options: VaultAuthOptions = {}) {
    const rawEnvPasscode = (options.envPasscode ?? process.env.SECRET_CHAMBER_PASSCODE ?? '').trim();
    this.envHash = rawEnvPasscode.length >= 4 ? hashPasscode(rawEnvPasscode) : null;

    const rawSecret = (options.signingSecret ?? process.env.VAULT_SESSION_SECRET ?? '').trim();
    this.signingKey = rawSecret
      ? crypto.createHash('sha256').update(rawSecret).digest()
      : crypto.randomBytes(32);

    this.tokenTtlMs = options.tokenTtlMs ?? DEFAULT_TOKEN_TTL_MS;
    this.maxFailedAttempts = options.maxFailedAttempts ?? DEFAULT_MAX_FAILURES;
    this.lockoutWindowMs = options.lockoutWindowMs ?? DEFAULT_LOCKOUT_MS;
  }

  private getActiveHash(): { hash: StoredHash | null; source: 'env' | 'claimed' | 'unconfigured' } {
    if (this.envHash) return { hash: this.envHash, source: 'env' };
    if (this.claimedHash) return { hash: this.claimedHash, source: 'claimed' };
    return { hash: null, source: 'unconfigured' };
  }

  private sweepExpiredState(now = Date.now()): void {
    for (const [key, bucket] of this.failureBuckets.entries()) {
      if (bucket.resetAt <= now) this.failureBuckets.delete(key);
    }
    for (const [jti, exp] of this.revokedTokenIds.entries()) {
      if (exp <= now) this.revokedTokenIds.delete(jti);
    }
  }

  private getLockout(clientKey: string, now = Date.now()): { locked: boolean; retryAfterSec: number } {
    this.sweepExpiredState(now);
    const bucket = this.failureBuckets.get(clientKey);
    if (!bucket || bucket.failures < this.maxFailedAttempts || bucket.resetAt <= now) {
      return { locked: false, retryAfterSec: 0 };
    }
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  private recordFailure(clientKey: string, now = Date.now()): void {
    const existing = this.failureBuckets.get(clientKey);
    if (!existing || existing.resetAt <= now) {
      this.failureBuckets.set(clientKey, {
        failures: 1,
        resetAt: now + this.lockoutWindowMs,
      });
      return;
    }
    existing.failures += 1;
  }

  getStatus(clientKey: string): VaultStatus {
    const { hash, source } = this.getActiveHash();
    const lock = this.getLockout(clientKey);
    return {
      configured: Boolean(hash),
      source,
      lockedOut: lock.locked,
      retryAfterSec: lock.retryAfterSec,
    };
  }

  claimPasscode(passcode: string): { ok: true; token: string; expiresAt: number } | { ok: false; code: string; message: string } {
    const trimmed = passcode.trim();
    if (trimmed.length < 6 || trimmed.length > 128) {
      return {
        ok: false,
        code: 'INVALID_PASSCODE',
        message: 'Choose a secret passcode between 6 and 128 characters.',
      };
    }

    if (this.envHash || this.claimedHash) {
      return {
        ok: false,
        code: 'ALREADY_CONFIGURED',
        message: 'The Secret Chamber passcode is already configured.',
      };
    }

    this.claimedHash = hashPasscode(trimmed);
    const issued = this.issueToken();
    return { ok: true, ...issued };
  }

  unlock(
    passcode: string,
    clientKey: string
  ): { ok: true; token: string; expiresAt: number } | { ok: false; code: string; message: string; retryAfterSec?: number } {
    const now = Date.now();
    const lock = this.getLockout(clientKey, now);
    if (lock.locked) {
      return {
        ok: false,
        code: 'LOCKED_OUT',
        message: `Too many incorrect attempts. Try again in ${lock.retryAfterSec}s.`,
        retryAfterSec: lock.retryAfterSec,
      };
    }

    const { hash } = this.getActiveHash();
    if (!hash) {
      return {
        ok: false,
        code: 'NOT_CONFIGURED',
        message: 'Secret Chamber has not been claimed yet.',
      };
    }

    const trimmed = passcode.trim();
    if (!trimmed || !verifyPasscodeHash(trimmed, hash)) {
      this.recordFailure(clientKey, now);
      const after = this.getLockout(clientKey, now);
      return {
        ok: false,
        code: after.locked ? 'LOCKED_OUT' : 'INVALID_CREDENTIALS',
        message: after.locked
          ? `Too many incorrect attempts. Locked for ${after.retryAfterSec}s.`
          : 'Incorrect Secret Chamber passcode.',
        retryAfterSec: after.retryAfterSec,
      };
    }

    this.failureBuckets.delete(clientKey);
    const issued = this.issueToken(now);
    return { ok: true, ...issued };
  }

  rotatePasscode(
    currentPasscode: string,
    newPasscode: string
  ): { ok: true; token: string; expiresAt: number } | { ok: false; code: string; message: string } {
    if (this.envHash) {
      return {
        ok: false,
        code: 'ENV_MANAGED',
        message: 'Passcode is managed by the server SECRET_CHAMBER_PASSCODE setting.',
      };
    }
    if (!this.claimedHash) {
      return {
        ok: false,
        code: 'NOT_CONFIGURED',
        message: 'Secret Chamber passcode has not been set yet.',
      };
    }
    if (!verifyPasscodeHash(currentPasscode.trim(), this.claimedHash)) {
      return {
        ok: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Current passcode is incorrect.',
      };
    }
    const nextTrimmed = newPasscode.trim();
    if (nextTrimmed.length < 6 || nextTrimmed.length > 128) {
      return {
        ok: false,
        code: 'INVALID_PASSCODE',
        message: 'New passcode must be between 6 and 128 characters.',
      };
    }
    this.claimedHash = hashPasscode(nextTrimmed);
    return { ok: true, ...this.issueToken() };
  }

  private issueToken(now = Date.now()): { token: string; expiresAt: number } {
    const jti = crypto.randomBytes(16).toString('hex');
    const expiresAt = now + this.tokenTtlMs;
    const payload = Buffer.from(JSON.stringify({ jti, exp: expiresAt })).toString('base64url');
    const sig = crypto.createHmac('sha256', this.signingKey).update(payload).digest('base64url');
    return { token: `${payload}.${sig}`, expiresAt };
  }

  verifyToken(token: string | null | undefined, now = Date.now()): { valid: boolean; expiresAt?: number; jti?: string } {
    this.sweepExpiredState(now);
    if (!token || typeof token !== 'string') return { valid: false };
    const parts = token.split('.');
    if (parts.length !== 2) return { valid: false };
    const [payload, sig] = parts;
    if (!payload || !sig) return { valid: false };

    const expectedSig = crypto
      .createHmac('sha256', this.signingKey)
      .update(payload)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false };
    }

    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        jti?: string;
        exp?: number;
      };
      if (!parsed.jti || typeof parsed.exp !== 'number' || parsed.exp <= now) {
        return { valid: false };
      }
      if (this.revokedTokenIds.has(parsed.jti)) {
        return { valid: false };
      }
      return { valid: true, expiresAt: parsed.exp, jti: parsed.jti };
    } catch {
      return { valid: false };
    }
  }

  revokeToken(token: string | null | undefined): void {
    const verified = this.verifyToken(token);
    if (verified.valid && verified.jti && verified.expiresAt) {
      this.revokedTokenIds.set(verified.jti, verified.expiresAt);
    }
  }
}
