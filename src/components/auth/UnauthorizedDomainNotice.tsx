import React from 'react';
import { ShieldAlert } from 'lucide-react';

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

  return (
    <div
      role="alert"
      data-testid="unauthorized-domain-notice"
      className="rounded-xl bg-amber-50/90 border border-amber-300/80 p-4 text-left"
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-bold text-[#1B2D5B]">Sign-in unavailable right now</p>
          <p className="text-xs text-[#4A628A] leading-relaxed">
            Google Sign-In could not be verified on this address. Please try again shortly.
          </p>
        </div>
      </div>
    </div>
  );
}
