import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { NearbyRoomInfo, PeerLinkState, RoomSnapshot } from '../types/sharex';

export interface RoomState {
  socketConnected: boolean;
  room: RoomSnapshot | null;
  selfPeerId: string | null;
  pendingApprovalCode: string | null;
  peerLinks: Record<string, PeerLinkState>;
  nearbyRooms: NearbyRoomInfo[];
  hasTurnConfigured: boolean;
  wakeLockActive: boolean;
}

const initialState: RoomState = {
  socketConnected: false,
  room: null,
  selfPeerId: null,
  pendingApprovalCode: null,
  peerLinks: {},
  nearbyRooms: [],
  hasTurnConfigured: false,
  wakeLockActive: false,
};

export const roomSlice = createSlice({
  name: 'room',
  initialState,
  reducers: {
    setSocketConnected(state, action: PayloadAction<boolean>) {
      state.socketConnected = action.payload;
    },
    setRoom(state, action: PayloadAction<RoomSnapshot | null>) {
      state.room = action.payload;
    },
    setSelfPeerId(state, action: PayloadAction<string | null>) {
      state.selfPeerId = action.payload;
    },
    setPendingApprovalCode(state, action: PayloadAction<string | null>) {
      state.pendingApprovalCode = action.payload;
    },
    upsertPeerLink(state, action: PayloadAction<{ peerId: string; link: PeerLinkState }>) {
      state.peerLinks[action.payload.peerId] = action.payload.link;
    },
    removePeerLink(state, action: PayloadAction<string>) {
      delete state.peerLinks[action.payload];
    },
    setNearbyRooms(state, action: PayloadAction<NearbyRoomInfo[]>) {
      state.nearbyRooms = action.payload;
    },
    setHasTurnConfigured(state, action: PayloadAction<boolean>) {
      state.hasTurnConfigured = action.payload;
    },
    setWakeLockActive(state, action: PayloadAction<boolean>) {
      state.wakeLockActive = action.payload;
    },
    resetRoomSession(state) {
      state.room = null;
      state.selfPeerId = null;
      state.pendingApprovalCode = null;
      state.peerLinks = {};
    },
  },
});

export const {
  setSocketConnected,
  setRoom,
  setSelfPeerId,
  setPendingApprovalCode,
  upsertPeerLink,
  removePeerLink,
  setNearbyRooms,
  setHasTurnConfigured,
  setWakeLockActive,
  resetRoomSession,
} = roomSlice.actions;

export default roomSlice.reducer;
