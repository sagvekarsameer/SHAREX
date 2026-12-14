import { io, type Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

/**
 * Returns the configured signaling/API server base URL (without trailing slash),
 * or an empty string for same-origin full-stack deployments.
 */
export function getServerBaseUrl(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const configured = env?.VITE_SIGNALING_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  return '';
}

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${getServerBaseUrl()}${normalizedPath}`;
}

export function getSocket(): Socket {
  if (!socketInstance) {
    const targetOrigin = getServerBaseUrl() || window.location.origin;
    socketInstance = io(targetOrigin, {
      path: '/socket.io',
      transports: ['polling', 'websocket'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
  }
  return socketInstance;
}

export function emitWithAck<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  payload: unknown = {},
  timeoutMs = 10_000
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      socket.off('connect_error', onConnectError);
    };

    const onConnectError = (err: Error & { description?: unknown }) => {
      if (settled) return;
      const desc = typeof err.description === 'number' ? err.description : undefined;
      if (desc === 404 || /404/i.test(err.message || '')) {
        settled = true;
        cleanup();
        reject(
          new Error(
            'Signaling server not found (404). Deploy the SHAREX Node.js server (e.g. Render, Railway, or Cloud Run) and set VITE_SIGNALING_URL.'
          )
        );
      }
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          socket.connected
            ? `Request timed out (${event}). Please try again.`
            : 'Could not reach the SHAREX signaling server. Please check your connection or backend URL.'
        )
      );
    }, timeoutMs);

    socket.on('connect_error', onConnectError);

    socket.emit(event, payload, (response: T) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(response);
    });
  });
}
