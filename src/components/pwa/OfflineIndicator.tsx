import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      className="fixed bottom-20 sm:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#324E90] border border-[#CFD661] px-3.5 py-2 text-xs font-semibold text-[#FBFDD8] shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#CFD661] shrink-0" />
      <span>Offline — Waiting for network to reconnect</span>
    </div>
  );
};
