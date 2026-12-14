type ClientLogMeta = Record<string, unknown>;

const REDACTED = '[REDACTED]';
const SECRET_KEY_PATTERN =
  /(pass(word)?|secret|token|credential|private[_-]?key|ciphertext|salt|iv|jwk)/i;

export function sanitizeClientMeta(meta?: ClientLogMeta): ClientLogMeta | undefined {
  if (!meta) return undefined;
  const clean: ClientLogMeta = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    if (SECRET_KEY_PATTERN.test(key)) {
      clean[key] = REDACTED;
      continue;
    }
    if (typeof value === 'string') {
      clean[key] = value
        .replace(/\b(t|token|joinToken)=([^&\s#]+)/gi, `$1=${REDACTED}`)
        .slice(0, 200);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      clean[key] = value;
    } else if (value instanceof Error) {
      clean[key] = value.message.slice(0, 200);
    } else {
      clean[key] = String(value).slice(0, 120);
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

/**
 * Lightweight browser console logger for SHAREX runtime diagnostics.
 * Normal lifecycle logs use console.info so unexpected failures stand out clearly in DevTools.
 */
export function createClientLogger(scope: string) {
  const prefix = `[SHAREX:${scope}]`;

  return {
    info(message: string, meta?: ClientLogMeta): void {
      const safeMeta = sanitizeClientMeta(meta);
      if (safeMeta) {
        console.info(prefix, message, safeMeta);
      } else {
        console.info(prefix, message);
      }
    },
    warn(message: string, meta?: ClientLogMeta): void {
      const safeMeta = sanitizeClientMeta(meta);
      if (safeMeta) {
        console.warn(prefix, message, safeMeta);
      } else {
        console.warn(prefix, message);
      }
    },
    error(message: string, meta?: ClientLogMeta): void {
      const safeMeta = sanitizeClientMeta(meta);
      if (safeMeta) {
        console.error(prefix, message, safeMeta);
      } else {
        console.error(prefix, message);
      }
    },
  };
}
