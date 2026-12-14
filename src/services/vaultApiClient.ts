import axios from 'axios';
import { getServerBaseUrl } from '../socket/socketClient';

export interface VaultStatusResponse {
  ok: boolean;
  configured: boolean;
  source: 'env' | 'claimed' | 'unconfigured';
  lockedOut: boolean;
  retryAfterSec: number;
  authenticated: boolean;
  expiresAt: number | null;
}

export interface VaultAuthActionResponse {
  ok: boolean;
  token?: string;
  expiresAt?: number;
  code?: string;
  message?: string;
  retryAfterSec?: number;
}

const vaultHttp = axios.create({
  timeout: 10_000,
  headers: {
    Accept: 'application/json',
  },
});

vaultHttp.interceptors.request.use((config) => {
  const base = getServerBaseUrl();
  if (base) {
    config.baseURL = base;
  }
  return config;
});

// Vault session token is kept strictly in JS memory (never localStorage or sessionStorage)
let inMemoryVaultToken: string | null = null;
let inMemoryExpiresAt: number | null = null;

export function getVaultToken(): string | null {
  if (inMemoryExpiresAt && inMemoryExpiresAt <= Date.now()) {
    inMemoryVaultToken = null;
    inMemoryExpiresAt = null;
    return null;
  }
  return inMemoryVaultToken;
}

export function clearVaultToken(): void {
  inMemoryVaultToken = null;
  inMemoryExpiresAt = null;
}

function authHeaders(): Record<string, string> {
  const token = getVaultToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchVaultStatus(): Promise<VaultStatusResponse> {
  const res = await vaultHttp.get<VaultStatusResponse>('/api/vault/status', {
    headers: authHeaders(),
  });
  if (!res.data.authenticated) {
    clearVaultToken();
  }
  return res.data;
}

export async function setupVaultPasscode(passcode: string): Promise<VaultAuthActionResponse> {
  try {
    const res = await vaultHttp.post<VaultAuthActionResponse>('/api/vault/setup', { passcode });
    if (res.data.ok && res.data.token) {
      inMemoryVaultToken = res.data.token;
      inMemoryExpiresAt = res.data.expiresAt ?? null;
    }
    return res.data;
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.data) {
      return err.response.data as VaultAuthActionResponse;
    }
    return { ok: false, message: 'Could not reach vault security service.' };
  }
}

export async function unlockVaultPasscode(passcode: string): Promise<VaultAuthActionResponse> {
  try {
    const res = await vaultHttp.post<VaultAuthActionResponse>('/api/vault/unlock', { passcode });
    if (res.data.ok && res.data.token) {
      inMemoryVaultToken = res.data.token;
      inMemoryExpiresAt = res.data.expiresAt ?? null;
    }
    return res.data;
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.data) {
      return err.response.data as VaultAuthActionResponse;
    }
    return { ok: false, message: 'Could not verify passcode.' };
  }
}

export async function lockVaultSession(): Promise<void> {
  const headers = authHeaders();
  clearVaultToken();
  await vaultHttp.post('/api/vault/lock', {}, { headers }).catch(() => {});
}

export async function rotateVaultPasscode(
  currentPasscode: string,
  newPasscode: string
): Promise<VaultAuthActionResponse> {
  try {
    const res = await vaultHttp.post<VaultAuthActionResponse>(
      '/api/vault/rotate',
      { currentPasscode, newPasscode },
      { headers: authHeaders() }
    );
    if (res.data.ok && res.data.token) {
      inMemoryVaultToken = res.data.token;
      inMemoryExpiresAt = res.data.expiresAt ?? null;
    }
    return res.data;
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.data) {
      return err.response.data as VaultAuthActionResponse;
    }
    return { ok: false, message: 'Could not update passcode.' };
  }
}
