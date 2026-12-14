export type RoomTabId = 'transfers' | 'files' | 'console';
export type VaultSectionId = 'drive' | 'photos' | 'videos';
export type CmsSectionId = 'devices' | 'media' | 'access';

export const PRIMARY_APP_DOMAIN = 'www.sharex.in';
export const PRIMARY_APP_ORIGIN = 'https://www.sharex.in';
export const HIDDEN_CMS_BASE = '/sx-portal-94x';
export const HIDDEN_VAULT_BASE = '/sx-chm-94x';

const VALID_ROOM_TABS = new Set<RoomTabId>(['transfers', 'files', 'console']);
const VALID_VAULT_SECTIONS = new Set<VaultSectionId>(['drive', 'photos', 'videos']);
const VALID_CMS_SECTIONS = new Set<CmsSectionId>(['devices', 'media', 'access']);

export function parseRoomTab(raw?: string | null): RoomTabId {
  const cleaned = (raw || '').trim().toLowerCase() as RoomTabId;
  return VALID_ROOM_TABS.has(cleaned) ? cleaned : 'transfers';
}

export function parseVaultSection(raw?: string | null): VaultSectionId {
  const cleaned = (raw || '').trim().toLowerCase() as VaultSectionId;
  return VALID_VAULT_SECTIONS.has(cleaned) ? cleaned : 'drive';
}

export function parseCmsSection(raw?: string | null): CmsSectionId {
  const cleaned = (raw || '').trim().toLowerCase() as CmsSectionId;
  return VALID_CMS_SECTIONS.has(cleaned) ? cleaned : 'devices';
}

export function getRoomRoute(roomCode: string, tab: RoomTabId = 'transfers'): string {
  const cleanCode = roomCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return `/room/${cleanCode}/${tab}`;
}

export function getHiddenCmsRoute(section: CmsSectionId = 'devices', deviceId?: string): string {
  if (deviceId) {
    return `${HIDDEN_CMS_BASE}/devices/${encodeURIComponent(deviceId)}`;
  }
  return `${HIDDEN_CMS_BASE}/${section}`;
}

export function getHiddenVaultRoute(section: VaultSectionId = 'drive'): string {
  return `${HIDDEN_VAULT_BASE}/${section}`;
}

export type SecretTimeTriggerResolution =
  | { kind: 'internal'; path: string }
  | { kind: 'redirect'; url: string }
  | { kind: 'noop' };

export function isLocalOrPrimaryHost(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase();
  return (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === PRIMARY_APP_DOMAIN ||
    host === 'sharex.in' ||
    host.endsWith('.run.app')
  );
}

/**
 * Resolves the new hidden time-click / long-press passage:
 * - Only the web owner (or unauthenticated owner before passcode + admin login) can open the hidden portal.
 * - Non-admin signed-in users are never routed to the hidden CMS (redirected cleanly to www.sharex.in or no-op).
 * - If accessed from an old mirror host (e.g. *.vercel.app), redirects cleanly to https://www.sharex.in.
 */
export function resolveSecretTimeTrigger(params: {
  isAdmin: boolean;
  isSignedIn: boolean;
  currentHostname: string;
}): SecretTimeTriggerResolution {
  const onPrimaryOrLocal = isLocalOrPrimaryHost(params.currentHostname);

  if (params.isSignedIn && !params.isAdmin) {
    return onPrimaryOrLocal ? { kind: 'noop' } : { kind: 'redirect', url: PRIMARY_APP_ORIGIN };
  }

  if (params.isAdmin) {
    return onPrimaryOrLocal
      ? { kind: 'internal', path: getHiddenCmsRoute('devices') }
      : { kind: 'redirect', url: `${PRIMARY_APP_ORIGIN}${getHiddenCmsRoute('devices')}` };
  }

  // Not signed in yet: on primary/local host open locked owner portal; on mirror host redirect to www.sharex.in
  return onPrimaryOrLocal
    ? { kind: 'internal', path: getHiddenCmsRoute('devices') }
    : { kind: 'redirect', url: PRIMARY_APP_ORIGIN };
}

export interface RouteTrailState {
  entries: string[];
  index: number;
}

/**
 * Pure in-app navigation trail tracker so Back/Forward stays strictly inside SHAREX
 * rather than accidentally dumping the user out of the app.
 */
export function recordRouteVisit(state: RouteTrailState, fullPath: string, action: 'PUSH' | 'REPLACE' | 'POP'): RouteTrailState {
  if (!fullPath) return state;

  if (state.entries.length === 0) {
    return { entries: [fullPath], index: 0 };
  }

  const current = state.entries[state.index];
  if (current === fullPath) return state;

  if (action === 'REPLACE') {
    const next = [...state.entries];
    next[state.index] = fullPath;
    return { entries: next, index: state.index };
  }

  if (action === 'POP') {
    // Check if the popped path matches the immediate previous or next entry in our trail
    if (state.index > 0 && state.entries[state.index - 1] === fullPath) {
      return { entries: state.entries, index: state.index - 1 };
    }
    if (state.index < state.entries.length - 1 && state.entries[state.index + 1] === fullPath) {
      return { entries: state.entries, index: state.index + 1 };
    }
    const foundIdx = state.entries.lastIndexOf(fullPath);
    if (foundIdx >= 0) {
      return { entries: state.entries, index: foundIdx };
    }
  }

  // PUSH (or unknown POP destination): truncate forward stack and append
  const truncated = state.entries.slice(0, state.index + 1);
  const capped = truncated.length >= 40 ? truncated.slice(truncated.length - 39) : truncated;
  return {
    entries: [...capped, fullPath],
    index: capped.length,
  };
}

export function canGoBackInApp(state: RouteTrailState): boolean {
  return state.index > 0;
}

export function canGoForwardInApp(state: RouteTrailState): boolean {
  return state.index >= 0 && state.index < state.entries.length - 1;
}

export function getSafeFallbackParent(pathname: string): string {
  if (pathname.startsWith('/room/')) {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length >= 3 && parts[2] !== 'transfers') {
      return `/room/${parts[1]}/transfers`;
    }
    return '/';
  }
  if (pathname.startsWith(`${HIDDEN_CMS_BASE}/devices/`)) return getHiddenCmsRoute('devices');
  if (pathname.startsWith(`${HIDDEN_CMS_BASE}/`)) return getHiddenCmsRoute('devices');
  if (pathname.startsWith(`${HIDDEN_VAULT_BASE}/`)) return '/';
  return '/';
}

/**
 * Pure detector for hidden multi-click activation on the subtle clock trigger.
 */
export class SecretTapDetector {
  private timestamps: number[] = [];
  private readonly requiredTaps: number;
  private readonly windowMs: number;

  constructor(requiredTaps = 3, windowMs = 1800) {
    this.requiredTaps = requiredTaps;
    this.windowMs = windowMs;
  }

  registerTap(now = Date.now()): { triggered: boolean; remaining: number } {
    this.timestamps = this.timestamps.filter((t) => now - t <= this.windowMs);
    this.timestamps.push(now);
    if (this.timestamps.length >= this.requiredTaps) {
      this.timestamps = [];
      return { triggered: true, remaining: 0 };
    }
    return {
      triggered: false,
      remaining: Math.max(0, this.requiredTaps - this.timestamps.length),
    };
  }

  reset(): void {
    this.timestamps = [];
  }
}
