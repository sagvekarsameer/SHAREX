import React from 'react';
import { Provider } from 'react-redux';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { SharexProvider } from './contexts/SharexContext';
import { GoogleAuthProvider } from './contexts/GoogleAuthContext';
import { UserSyncProvider } from './contexts/UserSyncContext';
import { AppNavigationProvider } from './contexts/AppNavigationContext';
import { store } from './store';
import { LandingPage } from './pages/LandingPage';
import { RoomDashboardPage } from './pages/RoomDashboardPage';
import { JoinPage } from './pages/JoinPage';
import { ConnectGooglePage } from './pages/ConnectGooglePage';
import { SecretChamberPage } from './pages/SecretChamberPage';
import { AdminCmsPage } from './pages/AdminCmsPage';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';

export default function App() {
  return (
    <ErrorBoundary>
      <Provider store={store}>
        <GoogleAuthProvider>
          <UserSyncProvider>
            <SharexProvider>
            <BrowserRouter>
              <AppNavigationProvider>
                <Routes>
                  <Route path="/" element={<LandingPage />} />
                  <Route path="/connect" element={<ConnectGooglePage />} />
                  <Route path="/join" element={<JoinPage />} />
                  <Route path="/join/:code" element={<JoinPage />} />
                  <Route path="/room/:code" element={<RoomDashboardPage />} />
                  <Route path="/room/:code/:tab" element={<RoomDashboardPage />} />
                  <Route path="/vault" element={<SecretChamberPage />} />
                  <Route path="/vault/:section" element={<SecretChamberPage />} />
                  <Route path="/cms" element={<AdminCmsPage />} />
                  <Route path="/cms/devices/:deviceId" element={<AdminCmsPage />} />
                  <Route path="/cms/:section" element={<AdminCmsPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </AppNavigationProvider>
            </BrowserRouter>
            <OfflineIndicator />
            <Toaster
              position="bottom-right"
              toastOptions={{
                style: {
                  background: '#324E90',
                  border: '1px solid #53A2C7',
                  color: '#FBFDD8',
                  fontFamily: '"DM Sans", system-ui, sans-serif',
                },
              }}
            />
            </SharexProvider>
          </UserSyncProvider>
        </GoogleAuthProvider>
      </Provider>
    </ErrorBoundary>
  );
}
