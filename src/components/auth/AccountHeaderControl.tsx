import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Cloud,
  CloudOff,
  LayoutGrid,
  Loader2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { useGoogleAuth } from '../../contexts/GoogleAuthContext';
import { useUserSync } from '../../contexts/UserSyncContext';
import { useAppSelector } from '../../store';

function GoogleEmblem({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.29a12 12 0 0 0 0 10.78l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1c.94-2.84 3.59-4.96 6.71-4.96z"
      />
    </svg>
  );
}

function formatSyncTime(ts: number | null): string {
  if (!ts) return 'Just now';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return 'Synced';
  }
}

export function AccountHeaderControl({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate();
  const { user, isCheckingAuth, isLoggingIn, isAdmin, signIn, signOut } = useGoogleAuth();
  const { syncState, lastSyncedAt, recentHistory, syncNow } = useUserSync();
  const trustedCount = useAppSelector((s) => s.settings.trustedDevices.length);

  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const handleQuickSignIn = async () => {
    const res = await signIn({ enableCmsConsent: true });
    if (res) {
      toast.success(`Signed in as ${res.user.email || res.user.displayName || 'Google User'}`);
    }
  };

  if (isCheckingAuth) {
    return (
      <div
        aria-hidden="true"
        className="h-[38px] w-[38px] sm:w-[96px] rounded-xl bg-[#FAFDF2] border border-[#324E90]/14 animate-pulse shrink-0"
      />
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        disabled={isLoggingIn}
        onClick={() => void handleQuickSignIn()}
        data-testid="google-header-signin"
        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#324E90]/20 hover:border-[#324E90] text-xs font-semibold text-[#1B2D5B] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
      >
        {isLoggingIn ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#324E90]" />
        ) : (
          <GoogleEmblem className="w-3.5 h-3.5" />
        )}
        <span className={compact ? 'hidden sm:inline' : ''}>
          {isLoggingIn ? 'Signing in...' : 'Sign in'}
        </span>
      </button>
    );
  }

  const displayName = user.displayName || user.email?.split('@')[0] || 'Account';
  const initials = displayName.slice(0, 2).toUpperCase();

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-label={`Google account ${user.email || displayName}`}
        data-testid="google-account-menu-trigger"
        className="min-h-[38px] px-2 sm:px-2.5 py-1 rounded-xl bg-[#FAFDF2] border border-[#324E90]/20 hover:border-[#324E90] inline-flex items-center gap-2 transition-colors max-w-[180px]"
      >
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt=""
            referrerPolicy="no-referrer"
            className="w-6 h-6 rounded-full object-cover border border-[#324E90]/20 shrink-0"
          />
        ) : (
          <span className="w-6 h-6 rounded-full bg-[#324E90] text-[#FBFDD8] text-[10px] font-bold flex items-center justify-center shrink-0">
            {initials}
          </span>
        )}
        {!compact && (
          <span className="hidden sm:inline text-xs font-semibold text-[#1B2D5B] truncate">
            {displayName.split(' ')[0]}
          </span>
        )}
        <span
          aria-label={`Sync status: ${syncState}`}
          className={`w-2 h-2 rounded-full shrink-0 ${
            syncState === 'syncing'
              ? 'bg-[#53A2C7] animate-pulse'
              : syncState === 'error'
              ? 'bg-red-500'
              : 'bg-[#324E90]'
          }`}
        />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 rounded-2xl bg-white border border-[#324E90]/18 shadow-xl p-4 space-y-3 z-50 text-[#1B2D5B]"
        >
          <div className="flex items-center gap-3 pb-3 border-b border-[#324E90]/12">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt=""
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover border border-[#324E90]/20 shrink-0"
              />
            ) : (
              <span className="w-10 h-10 rounded-full bg-[#324E90] text-[#FBFDD8] text-xs font-bold flex items-center justify-center shrink-0">
                {initials}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#1B2D5B] truncate">{displayName}</p>
              <p className="text-xs text-[#4A628A] truncate">{user.email}</p>
            </div>
          </div>

          {/* Google + localStorage Sync Summary */}
          <div className="rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/15 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#324E90]">
                {syncState === 'syncing' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#53A2C7]" />
                ) : syncState === 'error' ? (
                  <CloudOff className="w-3.5 h-3.5 text-red-600" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-[#324E90]" />
                )}
                <span>
                  {syncState === 'syncing'
                    ? 'Syncing with Google...'
                    : syncState === 'error'
                    ? 'Offline / Local saved'
                    : 'Synced · Google + Local'}
                </span>
              </span>
              <span className="font-mono text-[10px] text-[#4A628A] tabular-nums">
                {formatSyncTime(lastSyncedAt)}
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#4A628A]">
              <span>
                {trustedCount} trusted · {recentHistory.length} recent
              </span>
              <button
                type="button"
                disabled={syncState === 'syncing'}
                onClick={() => void syncNow()}
                className="inline-flex items-center gap-1 font-semibold text-[#324E90] hover:underline disabled:opacity-50"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Sync Now</span>
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                navigate('/connect');
              }}
              className="w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold text-[#1B2D5B] hover:bg-[#FAFDF2] flex items-center gap-2.5 text-left transition-colors"
            >
              <Cloud className="w-4 h-4 text-[#53A2C7]" />
              <span>Google Drive &amp; Photos Sync</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  navigate('/cms/devices');
                }}
                className="w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold text-[#1B2D5B] hover:bg-[#FAFDF2] flex items-center gap-2.5 text-left transition-colors"
              >
                <LayoutGrid className="w-4 h-4 text-[#324E90]" />
                <span>Admin Device CMS</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                setMenuOpen(false);
                await signOut();
                toast.info('Signed out — local settings remain saved on this device');
              }}
              className="w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold text-red-700 hover:bg-red-50 flex items-center gap-2.5 text-left transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
