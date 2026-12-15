import React from 'react';
import { Provider } from 'react-redux';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { SharexProvider } from './contexts/SharexContext';
import { GoogleAuthProvider } from './contexts/GoogleAuthContext';
import { UserSyncProvider } from './contexts/UserSyncContext';
import { ContinuousSyncProvider } from './contexts/ContinuousSyncContext';
import { AppNavigationProvider } from './contexts/AppNavigationContext';
import { store } from './store';
import { LandingPage } from './pages/LandingPage';
import { RoomDashboardPage } from './pages/RoomDashboardPage';
import { JoinPage } from './pages/JoinPage';
import { SecretChamberPage } from './pages/SecretChamberPage';
import { AdminCmsPage } from './pages/AdminCmsPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { TermsOfServicePage } from './pages/TermsOfServicePage';
import { EasySharePage } from './pages/EasySharePage';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';

export default function App() {
  return (
    <ErrorBoundary>
      <Provider store={store}>
        <GoogleAuthProvider>
          <UserSyncProvider>
            <SharexProvider>
              <ContinuousSyncProvider>
                <BrowserRouter>
                  <AppNavigationProvider>
                    <Routes>
                      <Route path="/" element={<LandingPage />} />
                      <Route path="/easy-share" element={<EasySharePage />} />
                      <Route path="/join" element={<JoinPage />} />
                      <Route path="/join/:code" element={<JoinPage />} />
                      <Route path="/room/:code" element={<RoomDashboardPage />} />
                      <Route path="/room/:code/:tab" element={<RoomDashboardPage />} />
                      {/* Public Legal Pages (Google OAuth Verification) */}
                      <Route path="/privacy" element={<PrivacyPolicyPage />} />
                      <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
                      <Route path="/terms" element={<TermsOfServicePage />} />
                      <Route path="/terms-of-service" element={<TermsOfServicePage />} />
                      {/* Hidden Owner-Only Routes (unlinked in public UI) */}
                      <Route path="/sx-chm-94x" element={<SecretChamberPage />} />
                      <Route path="/sx-chm-94x/:section" element={<SecretChamberPage />} />
                      <Route path="/sx-portal-94x" element={<AdminCmsPage />} />
                      <Route path="/sx-portal-94x/devices/:deviceId" element={<AdminCmsPage />} />
                      <Route path="/sx-portal-94x/:section" element={<AdminCmsPage />} />
                      {/* Predictable paths redirect silently to home */}
                      <Route path="/connect" element={<Navigate to="/" replace />} />
                      <Route path="/vault/*" element={<Navigate to="/" replace />} />
                      <Route path="/cms/*" element={<Navigate to="/" replace />} />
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
              </ContinuousSyncProvider>
            </SharexProvider>
          </UserSyncProvider>
        </GoogleAuthProvider>
      </Provider>
    </ErrorBoundary>
  );
}
