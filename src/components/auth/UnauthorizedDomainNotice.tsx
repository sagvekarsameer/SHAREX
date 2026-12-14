import React, { useState } from 'react';
import { Check, Copy, ExternalLink, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { FIREBASE_AUTH_SETTINGS_URL, FIREBASE_PROJECT_ID } from '../../firebase/firebase';

interface UnauthorizedDomainNoticeProps {
  authErrorCode: string | null;
  authNotice: string | null;
  hostname?: string | null;
}

export function UnauthorizedDomainNotice({
  authErrorCode,
  authNotice,
  hostname,
}: UnauthorizedDomainNoticeProps) {
  const [copied, setCopied] = useState(false);

  if (!authNotice) return null;

  const isUnauthorizedDomain =
    authErrorCode === 'auth/unauthorized-domain' ||
    authNotice.toLowerCase().includes('authorized domains') ||
    authNotice.toLowerCase().includes('not authorized');

  if (!isUnauthorizedDomain) {
    return (
      <p
        role="alert"
        className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3 leading-relaxed"
      >
        {authNotice}
      </p>
    );
  }

  const hostToAdd =
    hostname || (typeof window !== 'undefined' ? window.location.hostname : 'www.sharex.in');

  const handleCopyHost = async () => {
    try {
      await navigator.clipboard.writeText(hostToAdd);
      setCopied(true);
      toast.success(`Copied "${hostToAdd}"`);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.info(`Copy this domain: ${hostToAdd}`);
    }
  };

  return (
    <div
      role="alert"
      data-testid="unauthorized-domain-notice"
      className="rounded-xl bg-amber-50/90 border border-amber-300/80 p-4 space-y-3 text-left"
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-bold text-[#1B2D5B]">
            Authorize your domain in Firebase Auth
          </p>
          <p className="text-xs text-[#4A628A] leading-relaxed">
            Add{' '}
            <code className="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-mono text-[11px] font-semibold text-[#324E90]">
              {hostToAdd}
            </code>{' '}
            (plus <code className="font-mono text-[11px] text-[#324E90]">www.sharex.in</code> and{' '}
            <code className="font-mono text-[11px] text-[#324E90]">sharex.in</code>) under{' '}
            <strong className="text-[#1B2D5B]">
              Firebase Console → Authentication → Settings → Authorized domains
            </strong>{' '}
            for project <span className="font-mono text-[#324E90]">{FIREBASE_PROJECT_ID}</span>.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pl-6">
        <button
          type="button"
          onClick={() => void handleCopyHost()}
          className="min-h-[34px] px-3 py-1.5 rounded-lg bg-white border border-[#324E90]/20 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5 transition-colors"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-[#324E90]" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-[#53A2C7]" />
          )}
          <span>{copied ? 'Copied domain' : `Copy ${hostToAdd}`}</span>
        </button>

        <a
          href={FIREBASE_AUTH_SETTINGS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73] inline-flex items-center gap-1.5 transition-colors"
        >
          <span>Open Firebase Auth Settings</span>
          <ExternalLink className="w-3.5 h-3.5 text-[#CFD661]" />
        </a>
      </div>
    </div>
  );
}
