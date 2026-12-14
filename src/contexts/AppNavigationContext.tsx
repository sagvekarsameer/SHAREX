import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import {
  canGoBackInApp,
  canGoForwardInApp,
  getHiddenCmsRoute,
  getSafeFallbackParent,
  recordRouteVisit,
  resolveSecretTimeTrigger,
  type RouteTrailState,
} from '../utils/routeHistory';

export interface AppNavigationContextValue {
  canGoBack: boolean;
  canGoForward: boolean;
  goBackSafe: () => void;
  goForwardSafe: () => void;
  triggerSecretTimePassage: (opts: { isAdmin: boolean; isSignedIn: boolean }) => void;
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

  useEffect(() => {
    const fullPath = `${location.pathname}${location.search}`;
    setTrail((prev) => recordRouteVisit(prev, fullPath, navType));
  }, [location.pathname, location.search, navType]);

  // New hidden keyboard passage for owner-only portal: Alt+Shift+9 (old Ctrl+Shift+V removed)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && (e.key === '9' || e.code === 'Digit9')) {
        e.preventDefault();
        navigate(getHiddenCmsRoute('devices'));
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

  const triggerSecretTimePassage = useCallback(
    (opts: { isAdmin: boolean; isSignedIn: boolean }) => {
      const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';
      const resolution = resolveSecretTimeTrigger({
        isAdmin: opts.isAdmin,
        isSignedIn: opts.isSignedIn,
        currentHostname,
      });
      if (resolution.kind === 'internal') {
        navigate(resolution.path);
      } else if (resolution.kind === 'redirect' && typeof window !== 'undefined') {
        window.location.assign(resolution.url);
      }
    },
    [navigate]
  );

  const value = useMemo<AppNavigationContextValue>(
    () => ({
      canGoBack,
      canGoForward,
      goBackSafe,
      goForwardSafe,
      triggerSecretTimePassage,
    }),
    [canGoBack, canGoForward, goBackSafe, goForwardSafe, triggerSecretTimePassage]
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
