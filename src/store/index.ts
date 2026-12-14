import { configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';
import roomReducer from './roomSlice';
import transfersReducer from './transfersSlice';
import filesystemReducer from './filesystemSlice';
import settingsReducer from './settingsSlice';

export function createSharexStore() {
  return configureStore({
    reducer: {
      room: roomReducer,
      transfers: transfersReducer,
      filesystem: filesystemReducer,
      settings: settingsReducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        // Transfers and direct media previews hold browser-local File/Blob references
        serializableCheck: false,
      }),
  });
}

export const store = createSharexStore();

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
