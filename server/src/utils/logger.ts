type LogLevel = 'info' | 'warn' | 'error';

const REDACTED = '[REDACTED]';

const SECRET_KEY_PATTERN =
  /(pass(word)?|secret|token|credential|authorization|cookie|private[_-]?key|redis[_-]?url|turn[_-]?credential|ciphertext)/i;

/**
 * Redacts connection URLs with credentials, bearer tokens, query secrets,
 * and sensitive key-value pairs before anything is written to stdout/stderr.
 */
export function sanitizeLogString(input: string): string {
  return input
    // Redact redis:// or rediss:// URLs completely
    .replace(/\brediss?:\/\/[^\s"'`]+/gi, `redis://${REDACTED}`)
    // Redact any URL with embedded user:pass@
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, `$1${REDACTED}:${REDACTED}@`)
    // Redact Bearer tokens
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, `Bearer ${REDACTED}`)
    // Redact sensitive key=value pairs
    .replace(
      /\b(password|passwd|secret|token|credential|turn_credential|redis_url|joinToken)=([^\s&;,]+)/gi,
      `$1=${REDACTED}`
    );
}

export function sanitizeLogMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    if (SECRET_KEY_PATTERN.test(key)) {
      clean[key] = REDACTED;
      continue;
    }
    if (typeof value === 'string') {
      clean[key] = sanitizeLogString(value).slice(0, 240);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      clean[key] = value;
    } else if (value instanceof Error) {
      clean[key] = sanitizeLogString(value.message).slice(0, 240);
    } else if (Array.isArray(value)) {
      clean[key] = value.slice(0, 10).map((item) =>
        typeof item === 'string' ? sanitizeLogString(item).slice(0, 80) : item
      );
    } else {
      clean[key] = '[Object]';
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function formatServerLogLine(
  level: LogLevel,
  scope: string,
  message: string,
  meta?: Record<string, unknown>
): string {
  const ts = new Date().toISOString();
  const safeMsg = sanitizeLogString(message);
  const safeMeta = sanitizeLogMeta(meta);
  const metaSuffix = safeMeta ? ` ${JSON.stringify(safeMeta)}` : '';
  return `${ts} [${level.toUpperCase()}] [SHAREX:${scope}] ${safeMsg}${metaSuffix}`;
}

function shouldEmit(level: LogLevel): boolean {
  if (process.env.SHAREX_LOG_SILENT === '1') return false;
  if (process.env.NODE_ENV === 'test' && level === 'info' && process.env.SHAREX_LOG_IN_TESTS !== '1') {
    return false;
  }
  return true;
}

export function createServerLogger(scope: string) {
  return {
    info(message: string, meta?: Record<string, unknown>): void {
      if (!shouldEmit('info')) return;
      console.log(formatServerLogLine('info', scope, message, meta));
    },
    warn(message: string, meta?: Record<string, unknown>): void {
      if (!shouldEmit('warn')) return;
      console.warn(formatServerLogLine('warn', scope, message, meta));
    },
    error(message: string, meta?: Record<string, unknown>): void {
      if (!shouldEmit('error')) return;
      console.error(formatServerLogLine('error', scope, message, meta));
    },
  };
}
