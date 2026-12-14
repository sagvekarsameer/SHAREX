import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Loader2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useGoogleAuth } from '../../contexts/GoogleAuthContext';
import { AppBackForwardControls } from '../../contexts/AppNavigationContext';
import { SharexLogo } from '../common/SharexLogo';

interface VaultLockGateProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function VaultLockGate({ title, subtitle, children }: VaultLockGateProps) {
  const navigate = useNavigate();
  const {
    vaultStatus,
    vaultUnlocked,
    loadingVaultStatus,
    refreshVaultStatus,
    claimVaultPasscode,
    unlockVault,
  } = useGoogleAuth();

  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void refreshVaultStatus();
  }, [refreshVaultStatus]);

  if (vaultUnlocked) {
    return <>{children}</>;
  }

  const isFirstRunSetup = vaultStatus !== null && !vaultStatus.configured;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = passcode.trim();
    if (!trimmed) {
      setError('Enter your Secret Chamber passcode.');
      return;
    }

    if (isFirstRunSetup) {
      if (trimmed.length < 6) {
        setError('Passcode must be at least 6 characters.');
        return;
      }
      if (trimmed !== confirmPasscode.trim()) {
        setError('Passcodes do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await claimVaultPasscode(trimmed);
        if (!res.ok) {
          setError(res.message || 'Unable to set Secret Chamber passcode.');
        } else {
          setPasscode('');
          setConfirmPasscode('');
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const res = await unlockVault(trimmed);
      if (!res.ok) {
        setError(res.message || 'Incorrect passcode.');
      } else {
        setPasscode('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#324E90]/12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AppBackForwardControls />
            <button type="button" onClick={() => navigate('/')} aria-label="SHAREX Home">
              <SharexLogo compact />
            </button>
          </div>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[36px] px-3 rounded-lg bg-[#FAFDF2] border border-[#324E90]/18 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] whitespace-nowrap"
          >
            Return Home
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl bg-white border border-[#324E90]/18 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#324E90] text-[#CFD661] flex items-center justify-center mx-auto">
              {isFirstRunSetup ? <KeyRound className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
            </div>
            <h1 className="font-display text-xl font-bold text-[#1B2D5B]">{title}</h1>
            <p className="text-sm text-[#4A628A] leading-relaxed">{subtitle}</p>
          </div>

          {loadingVaultStatus && !vaultStatus ? (
            <div className="py-8 flex flex-col items-center gap-2.5 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#324E90]" />
              <p className="text-xs text-[#4A628A]">Checking chamber lock status...</p>
            </div>
          ) : vaultStatus?.lockedOut ? (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 p-4 text-center space-y-2"
            >
              <ShieldAlert className="w-6 h-6 text-red-700 mx-auto" />
              <p className="text-sm font-semibold text-red-800">Temporarily locked</p>
              <p className="text-xs text-red-700">
                Too many failed passcode attempts. Try again in {vaultStatus.retryAfterSec}s.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {isFirstRunSetup && (
                <div className="rounded-xl bg-[#FBFDD8]/80 border border-[#324E90]/18 p-3.5 text-xs text-[#1B2D5B] space-y-1">
                  <p className="font-semibold flex items-center gap-1.5 text-[#324E90]">
                    <ShieldCheck className="w-4 h-4 text-[#53A2C7] shrink-0" />
                    <span>First-time Secret Chamber claim</span>
                  </p>
                  <p className="text-[#4A628A] leading-relaxed">
                    Set your private master passcode now. It is salted and hashed on the server and never stored in plain text.
                  </p>
                </div>
              )}

              <div>
                <label
                  htmlFor="vault-passcode-input"
                  className="block text-xs font-semibold text-[#4A628A] mb-1.5"
                >
                  {isFirstRunSetup ? 'Create Secret Passcode (min 6 chars)' : 'Secret Chamber Passcode'}
                </label>
                <div className="relative">
                  <input
                    id="vault-passcode-input"
                    type={showPasscode ? 'text' : 'password'}
                    autoFocus
                    autoComplete={isFirstRunSetup ? 'new-password' : 'current-password'}
                    value={passcode}
                    onChange={(e) => {
                      setError(null);
                      setPasscode(e.target.value);
                    }}
                    placeholder={isFirstRunSetup ? 'Enter a strong secret passcode' : 'Enter passcode'}
                    className="w-full h-12 pl-4 pr-11 rounded-xl bg-[#FAFDF2] border border-[#324E90]/24 text-sm text-[#1B2D5B] focus:border-[#324E90] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] rounded-lg text-[#4A628A] hover:text-[#1B2D5B] flex items-center justify-center"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {isFirstRunSetup && (
                <div>
                  <label
                    htmlFor="vault-passcode-confirm"
                    className="block text-xs font-semibold text-[#4A628A] mb-1.5"
                  >
                    Confirm Secret Passcode
                  </label>
                  <input
                    id="vault-passcode-confirm"
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPasscode}
                    onChange={(e) => {
                      setError(null);
                      setConfirmPasscode(e.target.value);
                    }}
                    placeholder="Re-enter passcode"
                    className="w-full h-12 px-4 rounded-xl bg-[#FAFDF2] border border-[#324E90]/24 text-sm text-[#1B2D5B] focus:border-[#324E90] focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm hover:bg-[#263D73] disabled:opacity-55 inline-flex items-center justify-center gap-2 transition-colors"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isFirstRunSetup ? 'Set Passcode & Open Chamber' : 'Unlock Chamber'}
                </span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
