import React, { useEffect, useRef, useState } from 'react';
import { useAppNavigation } from '../../contexts/AppNavigationContext';
import { useGoogleAuth } from '../../contexts/GoogleAuthContext';
import { SecretTapDetector } from '../../utils/routeHistory';

function formatClock(now = new Date()): string {
  const hh = now.getHours().toString().padStart(2, '0');
  const mm = now.getMinutes().toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Unobtrusive live local clock (HH:MM) with zero visual chrome.
 * Hidden owner passage: press-and-hold for 1.2s OR click 3 times rapidly within 1.8s.
 */
export function SilentClockTrigger({
  className = '',
  onTriggered,
}: {
  className?: string;
  onTriggered?: () => void;
}) {
  const { user, isAdmin } = useGoogleAuth();
  const { triggerSecretTimePassage } = useAppNavigation();
  const [clockText, setClockText] = useState<string>(() => formatClock());

  const holdTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const tapDetectorRef = useRef(new SecretTapDetector(3, 1800));

  useEffect(() => {
    const id = window.setInterval(() => setClockText(formatClock()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
    };
  }, []);

  const firePassage = () => {
    onTriggered?.();
    triggerSecretTimePassage({ isAdmin, isSignedIn: Boolean(user) });
  };

  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handlePointerDown = () => {
    longPressFiredRef.current = false;
    clearHold();
    holdTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      tapDetectorRef.current.reset();
      firePassage();
    }, 1200);
  };

  const handleClick = () => {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    const res = tapDetectorRef.current.registerTap();
    if (res.triggered) {
      firePassage();
    }
  };

  return (
    <span
      data-testid="silent-clock-trigger"
      onPointerDown={handlePointerDown}
      onPointerUp={clearHold}
      onPointerLeave={clearHold}
      onPointerCancel={clearHold}
      onClick={handleClick}
      className={`font-mono text-[11px] tabular-nums text-[#4A628A]/70 select-none cursor-default ${className}`.trim()}
    >
      {clockText}
    </span>
  );
}
