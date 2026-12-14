import axios from 'axios';
import { getServerBaseUrl } from '../socket/socketClient';

export interface IceConfigResponse {
  iceServers: RTCIceServer[];
  hasTurnConfigured: boolean;
}

export interface ServerHealthResponse {
  ok: boolean;
  service: string;
  activeRooms: number;
  hasTurnConfigured: boolean;
  redisConnected?: boolean;
}

export interface RoomStatusResponse {
  ok: boolean;
  exists: boolean;
  expired?: boolean;
  peerCount?: number;
  requireApproval?: boolean;
  expiresAt?: number;
}

export const apiClient = axios.create({
  timeout: 8000,
  headers: {
    Accept: 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const base = getServerBaseUrl();
  if (base) {
    config.baseURL = base;
  }
  return config;
});

export async function fetchIceConfig(): Promise<IceConfigResponse | null> {
  try {
    const { data } = await apiClient.get<IceConfigResponse>('/api/ice-config', {
      headers: { 'Cache-Control': 'no-store' },
    });
    if (data && Array.isArray(data.iceServers)) {
      return {
        iceServers: data.iceServers,
        hasTurnConfigured: Boolean(data.hasTurnConfigured),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchServerHealth(): Promise<ServerHealthResponse | null> {
  try {
    const { data } = await apiClient.get<ServerHealthResponse>('/api/health');
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function fetchRoomStatus(roomCode: string): Promise<RoomStatusResponse | null> {
  try {
    const clean = encodeURIComponent(roomCode.trim());
    const { data } = await apiClient.get<RoomStatusResponse>(`/api/rooms/${clean}/status`);
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}
