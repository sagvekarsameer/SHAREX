import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { SharexSettings, TrustedDeviceRecord } from '../types/sharex';
import { generateDefaultDeviceName } from '../utils/protocol';
import { loadTrustedDevices } from '../utils/deviceIdentity';

export const SETTINGS_STORAGE_KEY = 'sharex:settings:v2';

export function loadInitialSettings(): SharexSettings {
  const fallback: SharexSettings = {
    deviceName: generateDefaultDeviceName(),
    autoAcceptTransfers: true,
    requireHostApproval: true,
    discoverableOnNetwork: true,
    allowRemoteCommands: true,
    showTechnicalDetails: false,
  };
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SharexSettings>;
    return {
      deviceName:
        typeof parsed.deviceName === 'string' && parsed.deviceName.trim().length > 0
          ? parsed.deviceName.trim().slice(0, 48)
          : fallback.deviceName,
      autoAcceptTransfers:
        typeof parsed.autoAcceptTransfers === 'boolean'
          ? parsed.autoAcceptTransfers
          : fallback.autoAcceptTransfers,
      requireHostApproval:
        typeof parsed.requireHostApproval === 'boolean'
          ? parsed.requireHostApproval
          : fallback.requireHostApproval,
      discoverableOnNetwork:
        typeof parsed.discoverableOnNetwork === 'boolean'
          ? parsed.discoverableOnNetwork
          : fallback.discoverableOnNetwork,
      allowRemoteCommands:
        typeof parsed.allowRemoteCommands === 'boolean'
          ? parsed.allowRemoteCommands
          : fallback.allowRemoteCommands,
      showTechnicalDetails:
        typeof parsed.showTechnicalDetails === 'boolean'
          ? parsed.showTechnicalDetails
          : fallback.showTechnicalDetails,
    };
  } catch {
    return fallback;
  }
}

export interface SettingsState {
  settings: SharexSettings;
  trustedDevices: TrustedDeviceRecord[];
}

const initialState: SettingsState = {
  settings: loadInitialSettings(),
  trustedDevices: typeof window !== 'undefined' ? loadTrustedDevices() : [],
};

export const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    mergeSettings(state, action: PayloadAction<Partial<SharexSettings>>) {
      state.settings = { ...state.settings, ...action.payload };
    },
    setTrustedDevices(state, action: PayloadAction<TrustedDeviceRecord[]>) {
      state.trustedDevices = action.payload;
    },
  },
});

export const { mergeSettings, setTrustedDevices } = settingsSlice.actions;

export default settingsSlice.reducer;
