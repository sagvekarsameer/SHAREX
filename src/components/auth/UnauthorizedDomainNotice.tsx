import React from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';
import { PRIMARY_APP_ORIGIN } from '../../utils/routeHistory';

interface UnauthorizedDomainNoticeProps {
  authErrorCode: string | null;
  authNotice: string | null;
  hostname?: string | null;
  canRetryWithRedirect?: boolean;
  onRetryWithRedirect?: () => void;
}

export function UnauthorizedDomainNotice({
  authErrorCode,
  authNotice,
  hostname,
  canRetryWithRedirect = false,
  onRetryWithRedirect,
}: UnauthorizedDomainNoticeProps) {
  if (!authNotice) return null;

  const isUnauthorizedDomain = authErrorCode === 'auth/unauthorized-domain';

  if (!isUnauthorizedDomain) {
    return (
      <div
        role="alert"
        className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3 leading-relaxed space-y-2.5"
      >
        <p>{authNotice}</p>
        {canRetryWithRedirect && onRetryWithRedirect && (
          <button
            type="button"
            onClick={onRetryWithRedirect}
            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73] transition-colors"
          >
            Use Full-Page Sign-In
          </button>
        )}
      </div>
    );
  }

  const currentHost = (
    hostname || (typeof window !== 'undefined' ? window.location.hostname : '')
  ).toLowerCase();
  const isAlreadyPrimaryDomain =
    currentHost === 'www.sharex.in' || currentHost === 'sharex.in';

  return (
    <div
      role="alert"
      data-testid="unauthorized-domain-notice"
      className="rounded-xl bg-amber-50/90 border border-amber-300/80 p-4 space-y-3 text-left"
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-bold text-[#1B2D5B]">Sign-in unavailable on this address</p>
          <p className="text-xs text-[#4A628A] leading-relaxed">
            {isAlreadyPrimaryDomain
              ? 'Google Sign-In is finishing domain verification for www.sharex.in. Please try again in a moment.'
              : 'Please open SHAREX on www.sharex.in to sign in with your Google account.'}
          </p>
        </div>
      </div>

      {!isAlreadyPrimaryDomain && (
        <div className="pl-6">
          <a
            href={PRIMARY_APP_ORIGIN}
            rel="noopener noreferrer"
            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73] inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Open www.sharex.in</span>
            <ExternalLink className="w-3.5 h-3.5 text-[#CFD661]" />
          </a>
        </div>
      )}
    </div>
  );
}
