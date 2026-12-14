import React from 'react';
import { Provider } from 'react-redux';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { SharexProvider } from './contexts/SharexContext';
import { store } from './store';
import { LandingPage } from './pages/LandingPage';
import { RoomDashboardPage } from './pages/RoomDashboardPage';
import { JoinPage } from './pages/JoinPage';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';

export default function App() {
  return (
    <ErrorBoundary>
      <Provider store={store}>
        <SharexProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/room/:code" element={<RoomDashboardPage />} />
              <Route path="/join" element={<JoinPage />} />
              <Route path="/join/:code" element={<JoinPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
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
      </Provider>
    </ErrorBoundary>
  );
}
