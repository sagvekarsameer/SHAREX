import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Link2, QrCode, Share2, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { useSharex } from '../../contexts/SharexContext';
import { formatRoomCode } from '../../utils/protocol';
import { ConnectedDevicesPanel } from '../devices/ConnectedDevicesPanel';

interface ConnectDeviceModalProps {
  open: boolean;
  onClose: () => void;
  onOpenScanner: () => void;
  onOpenSecurityInfo: () => void;
}

export function ConnectDeviceModal({
  open,
  onClose,
  onOpenScanner,
  onOpenSecurityInfo,
}: ConnectDeviceModalProps) {
  const { room, getShareUrl } = useSharex();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const shareUrl = getShareUrl();

  useEffect(() => {
    if (!open || !room) return;
    let active = true;
    void QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#324E90', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, room, shareUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !room) return null;

  const formattedCode = formatRoomCode(room.code);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(formattedCode);
      setCopiedCode(true);
      toast.success('Room code copied');
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      toast.error('Unable to copy code.');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      toast.success('Invite link copied');
      window.setTimeout(() => setCopiedLink(false), 1600);
    } catch {
      toast.error('Unable to copy link.');
    }
  };

  const handleShare = async () => {
    if (!canNativeShare) {
      await handleCopyLink();
      return;
    }
    try {
      await navigator.share({
        title: `SHAREX Room ${formattedCode}`,
        text: `Connect to my SHAREX room (${formattedCode})`,
        url: shareUrl,
      });
    } catch {
      // cancelled
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1B2D5B]/50 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-device-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[88dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white border border-[#324E90]/15 p-5 sm:p-6 shadow-2xl text-[#1B2D5B] space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#324E90]/15 mx-auto sm:hidden" aria-hidden="true" />

        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="connect-device-modal-title"
              className="font-display text-lg font-bold text-[#1B2D5B]"
            >
              Connect a Device
            </h2>
            <p className="text-xs text-[#4A628A] mt-0.5">
              Scan with your phone or enter the room code
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connect dialog"
            className="min-h-[40px] min-w-[40px] -mr-1 rounded-xl text-[#4A628A] hover:text-[#1B2D5B] hover:bg-[#FAFDF2] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Crisp Centered QR + Code */}
        <div className="flex flex-col items-center gap-4 py-1">
          <div className="p-2.5 rounded-2xl bg-white border border-[#324E90]/15 shadow-xs">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code for room ${formattedCode}`}
                width={176}
                height={176}
                className="block rounded-lg"
              />
            ) : (
              <div className="w-[176px] h-[176px] rounded-lg bg-[#FAFDF2] flex items-center justify-center">
                <QrCode className="w-8 h-8 text-[#324E90]/35" />
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="inline-flex items-center gap-2.5 px-4 py-2 rounded-xl bg-[#FAFDF2] border border-[#324E90]/18 hover:border-[#324E90] transition-colors"
          >
            <span className="font-mono text-xl font-bold tracking-[0.12em] text-[#324E90] tabular-nums">
              {formattedCode}
            </span>
            {copiedCode ? (
              <Check className="w-4 h-4 text-[#324E90]" />
            ) : (
              <Copy className="w-4 h-4 text-[#53A2C7]" />
            )}
          </button>
        </div>

        {/* Clean 2-Button Share + Scan Row */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-[#324E90]/20 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            {copiedLink ? (
              <>
                <Check className="w-4 h-4 text-[#324E90]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Link2 className="w-4 h-4 text-[#53A2C7]" />
                <span>Copy Link</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-[#324E90]/20 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Share2 className="w-4 h-4 text-[#53A2C7]" />
            <span>Share</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenScanner();
            }}
            className="col-span-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#263D73] transition-colors"
          >
            <QrCode className="w-4 h-4 text-[#CFD661]" />
            <span>Join Another Room (Code or QR)</span>
          </button>
        </div>

        {/* Connected Devices List inside Sheet */}
        <div className="pt-4 border-t border-[#324E90]/12">
          <ConnectedDevicesPanel
            compact
            onOpenSecurityInfo={() => {
              onClose();
              onOpenSecurityInfo();
            }}
          />
        </div>

        <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#4A628A]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#53A2C7]" />
          <span>End-to-end encrypted · Trusted devices auto-connect</span>
        </p>
      </div>
    </div>
  );
}
