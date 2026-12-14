import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import {
  SecretTapDetector,
  canGoBackInApp,
  canGoForwardInApp,
  getSafeFallbackParent,
  recordRouteVisit,
  type RouteTrailState,
} from '../utils/routeHistory';

export interface AppNavigationContextValue {
  canGoBack: boolean;
  canGoForward: boolean;
  goBackSafe: () => void;
  goForwardSafe: () => void;
  registerLogoSecretTap: () => boolean;
}

const AppNavigationContext = createContext<AppNavigationContextValue | null>(null);

export function AppNavigationProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navType = useNavigationType();
  const navigate = useNavigate();

  const [trail, setTrail] = useState<RouteTrailState>(() => ({
    entries: [`${location.pathname}${location.search}`],
    index: 0,
  }));

  const tapDetectorRef = useRef(new SecretTapDetector(5, 2500));

  useEffect(() => {
    const fullPath = `${location.pathname}${location.search}`;
    setTrail((prev) => recordRouteVisit(prev, fullPath, navType));
  }, [location.pathname, location.search, navType]);

  // Hidden global keyboard trigger for Secret Chamber: Ctrl+Shift+V (or Cmd+Shift+V)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        navigate('/vault/drive');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  const canGoBack = canGoBackInApp(trail);
  const canGoForward = canGoForwardInApp(trail);

  const goBackSafe = useCallback(() => {
    if (canGoBackInApp(trail)) {
      navigate(-1);
      return;
    }
    const parent = getSafeFallbackParent(location.pathname);
    if (parent !== location.pathname) {
      navigate(parent);
    }
  }, [trail, navigate, location.pathname]);

  const goForwardSafe = useCallback(() => {
    if (canGoForwardInApp(trail)) {
      navigate(1);
    }
  }, [trail, navigate]);

  const registerLogoSecretTap = useCallback((): boolean => {
    const res = tapDetectorRef.current.registerTap();
    if (res.triggered) {
      navigate('/vault/drive');
      return true;
    }
    return false;
  }, [navigate]);

  const value = useMemo<AppNavigationContextValue>(
    () => ({
      canGoBack,
      canGoForward,
      goBackSafe,
      goForwardSafe,
      registerLogoSecretTap,
    }),
    [canGoBack, canGoForward, goBackSafe, goForwardSafe, registerLogoSecretTap]
  );

  return <AppNavigationContext.Provider value={value}>{children}</AppNavigationContext.Provider>;
}

export function useAppNavigation(): AppNavigationContextValue {
  const ctx = useContext(AppNavigationContext);
  if (!ctx) throw new Error('useAppNavigation must be used inside AppNavigationProvider');
  return ctx;
}

export function AppBackForwardControls({ className = '' }: { className?: string }) {
  const location = useLocation();
  const { canGoBack, canGoForward, goBackSafe, goForwardSafe } = useAppNavigation();
  const hasBackAction = canGoBack || location.pathname !== '/';

  return (
    <div
      className={`inline-flex items-center gap-1 shrink-0 ${className}`.trim()}
      role="group"
      aria-label="In-app history navigation"
    >
      <button
        type="button"
        onClick={goBackSafe}
        disabled={!hasBackAction}
        aria-label="Go back inside SHAREX"
        title="Back"
        className="min-h-[34px] min-w-[34px] rounded-lg bg-[#FAFDF2] border border-[#324E90]/16 text-[#1B2D5B] hover:border-[#324E90] disabled:opacity-35 disabled:pointer-events-none inline-flex items-center justify-center transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={goForwardSafe}
        disabled={!canGoForward}
        aria-label="Go forward inside SHAREX"
        title="Forward"
        className="min-h-[34px] min-w-[34px] rounded-lg bg-[#FAFDF2] border border-[#324E90]/16 text-[#1B2D5B] hover:border-[#324E90] disabled:opacity-35 disabled:pointer-events-none inline-flex items-center justify-center transition-colors"
      >
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  );
}
