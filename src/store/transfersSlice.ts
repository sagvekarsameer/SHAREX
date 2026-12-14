import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { EncryptedNote, TransferItem } from '../types/sharex';

export interface TransfersState {
  items: TransferItem[];
  notes: EncryptedNote[];
}

const initialState: TransfersState = {
  items: [],
  notes: [],
};

export const transfersSlice = createSlice({
  name: 'transfers',
  initialState,
  reducers: {
    upsertTransfer(state, action: PayloadAction<TransferItem>) {
      const idx = state.items.findIndex((t) => t.id === action.payload.id);
      if (idx >= 0) {
        state.items[idx] = { ...state.items[idx], ...action.payload };
      } else {
        state.items.unshift(action.payload);
      }
    },
    patchTransfer(
      state,
      action: PayloadAction<{ id: string; patch: Partial<TransferItem> }>
    ) {
      const idx = state.items.findIndex((t) => t.id === action.payload.id);
      if (idx >= 0) {
        state.items[idx] = { ...state.items[idx], ...action.payload.patch };
      }
    },
    removeTransfer(state, action: PayloadAction<string>) {
      state.items = state.items.filter((t) => t.id !== action.payload);
    },
    clearAllTransfers(state) {
      state.items = [];
    },
    addNote(state, action: PayloadAction<EncryptedNote>) {
      if (!state.notes.some((n) => n.id === action.payload.id)) {
        state.notes.unshift(action.payload);
      }
    },
    clearAllNotes(state) {
      state.notes = [];
    },
  },
});

export const {
  upsertTransfer,
  patchTransfer,
  removeTransfer,
  clearAllTransfers,
  addNote,
  clearAllNotes,
} = transfersSlice.actions;

export default transfersSlice.reducer;
