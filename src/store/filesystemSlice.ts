import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { FileCategory, SharedFsIndex } from '../types/sharex';

export interface DirectMediaEntry {
  cacheKey: string; // `${target}:${entryId}`
  target: 'local' | string; // 'local' or remote peerId
  entryId: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  category: FileCategory;
  sourceLabel: string;
  status: 'loading' | 'ready' | 'error';
  progress: number; // 0..100
  bytesLoaded: number;
  blob?: Blob;
  blobUrl?: string;
  errorMessage?: string;
}

export interface FilesystemState {
  localSharedFs: SharedFsIndex | null;
  remoteSharedFs: Record<string, SharedFsIndex | null>;
  directMediaCache: Record<string, DirectMediaEntry>;
  activeDirectPreviewKey: string | null;
}

const initialState: FilesystemState = {
  localSharedFs: null,
  remoteSharedFs: {},
  directMediaCache: {},
  activeDirectPreviewKey: null,
};

export const filesystemSlice = createSlice({
  name: 'filesystem',
  initialState,
  reducers: {
    setLocalSharedFs(state, action: PayloadAction<SharedFsIndex | null>) {
      state.localSharedFs = action.payload;
    },
    setRemoteSharedFs(
      state,
      action: PayloadAction<{ peerId: string; index: SharedFsIndex | null }>
    ) {
      state.remoteSharedFs[action.payload.peerId] = action.payload.index;
    },
    removeRemoteSharedFs(state, action: PayloadAction<string>) {
      delete state.remoteSharedFs[action.payload];
      // Clear cached previews belonging to disconnected peer
      for (const key of Object.keys(state.directMediaCache)) {
        if (state.directMediaCache[key].target === action.payload) {
          delete state.directMediaCache[key];
          if (state.activeDirectPreviewKey === key) {
            state.activeDirectPreviewKey = null;
          }
        }
      }
    },
    upsertDirectMedia(state, action: PayloadAction<DirectMediaEntry>) {
      state.directMediaCache[action.payload.cacheKey] = action.payload;
    },
    patchDirectMedia(
      state,
      action: PayloadAction<{ cacheKey: string; patch: Partial<DirectMediaEntry> }>
    ) {
      const existing = state.directMediaCache[action.payload.cacheKey];
      if (existing) {
        state.directMediaCache[action.payload.cacheKey] = {
          ...existing,
          ...action.payload.patch,
        };
      }
    },
    setActiveDirectPreviewKey(state, action: PayloadAction<string | null>) {
      state.activeDirectPreviewKey = action.payload;
    },
    resetRemoteFilesystemState(state) {
      state.remoteSharedFs = {};
      for (const key of Object.keys(state.directMediaCache)) {
        if (state.directMediaCache[key].target !== 'local') {
          delete state.directMediaCache[key];
        }
      }
      if (
        state.activeDirectPreviewKey &&
        !state.directMediaCache[state.activeDirectPreviewKey]
      ) {
        state.activeDirectPreviewKey = null;
      }
    },
  },
});

export const {
  setLocalSharedFs,
  setRemoteSharedFs,
  removeRemoteSharedFs,
  upsertDirectMedia,
  patchDirectMedia,
  setActiveDirectPreviewKey,
  resetRemoteFilesystemState,
} = filesystemSlice.actions;

export default filesystemSlice.reducer;
