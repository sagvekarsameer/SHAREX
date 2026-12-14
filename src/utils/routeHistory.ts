export type RoomTabId = 'transfers' | 'files' | 'console';
export type VaultSectionId = 'drive' | 'photos' | 'videos';
export type CmsSectionId = 'devices' | 'media' | 'access';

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
  if (pathname.startsWith('/cms/devices/')) return '/cms/devices';
  if (pathname.startsWith('/cms/')) return '/cms/devices';
  if (pathname.startsWith('/vault/')) return '/';
  return '/';
}

/**
 * Pure detector for hidden Secret Chamber multi-tap activation (e.g. 5 taps within 2.5s).
 */
export class SecretTapDetector {
  private timestamps: number[] = [];
  private readonly requiredTaps: number;
  private readonly windowMs: number;

  constructor(requiredTaps = 5, windowMs = 2500) {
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
