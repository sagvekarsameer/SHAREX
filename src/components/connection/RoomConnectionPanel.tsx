import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { motion } from 'motion/react';
import { Check, Clock, Copy, Link2, QrCode, Share2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useSharex } from '../../contexts/SharexContext';
import { formatCountdown, formatRoomCode } from '../../utils/protocol';

interface RoomConnectionPanelProps {
  compact?: boolean;
  onOpenScanner?: () => void;
}

export function RoomConnectionPanel({ compact = false, onOpenScanner }: RoomConnectionPanelProps) {
  const { room, getShareUrl } = useSharex();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [countdown, setCountdown] = useState('');

  const shareUrl = getShareUrl();

  useEffect(() => {
    if (!room) return;
    let active = true;
    void QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#324E90',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [room, shareUrl]);

  useEffect(() => {
    if (!room) return;
    const tick = () => setCountdown(formatCountdown(room.expiresAt));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [room]);

  if (!room) return null;

  const formattedCode = formatRoomCode(room.code);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(formattedCode);
      setCopiedCode(true);
      toast.success('Room code copied');
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      toast.error('Unable to copy room code.');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      toast.success('Room link copied');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      toast.error('Unable to copy room link.');
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) {
      await handleCopyLink();
      return;
    }
    try {
      await navigator.share({
        title: `SHAREX Room ${formattedCode}`,
        text: `Connect to my SHAREX transfer room (${formattedCode})`,
        url: shareUrl,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <section
      aria-label="Device Connection"
      className="rounded-2xl bg-white border border-[#324E90]/18 p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-display text-base font-semibold text-[#1B2D5B]">Device Connection</h2>
          <p className="text-xs text-[#4A628A] mt-0.5">
            Scan the QR code or enter this code on another device
          </p>
        </div>
        <div
          className="inline-flex items-center gap-1.5 text-xs text-[#4A628A] font-mono tabular-nums shrink-0"
          title="Temporary session time remaining"
        >
          <Clock className="w-3.5 h-3.5 text-[#53A2C7]" />
          <span>{countdown || '60:00'}</span>
        </div>
      </div>

      <div className={`flex ${compact ? 'flex-col' : 'flex-col sm:flex-row'} items-center gap-5`}>
        {/* Crisp QR Code */}
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="shrink-0 p-2 rounded-2xl bg-white border border-[#324E90]/20"
        >
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code for SHAREX room ${formattedCode}`}
              width={compact ? 168 : 132}
              height={compact ? 168 : 132}
              className="block rounded-lg"
            />
          ) : (
            <div
              className={`${
                compact ? 'w-[168px] h-[168px]' : 'w-[132px] h-[132px]'
              } rounded-lg bg-[#FBFDD8] flex items-center justify-center`}
            >
              <QrCode className="w-8 h-8 text-[#324E90]/40" />
            </div>
          )}
        </motion.div>

        {/* Room Code & Share Controls */}
        <div className="flex-1 w-full min-w-0 space-y-3.5">
          <div className="rounded-xl bg-[#FBFDD8]/80 border border-[#324E90]/20 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <span className="block text-[11px] text-[#4A628A] mb-0.5">Room Code</span>
              <span
                data-testid="room-code-value"
                className="font-mono text-xl xl:text-2xl font-bold tracking-[0.1em] text-[#324E90] tabular-nums whitespace-nowrap"
              >
                {formattedCode}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              aria-label="Copy room code"
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73] transition-colors whitespace-nowrap shrink-0"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#CFD661]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#CFD661]" />
                  Copy
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#FBFDD8]/60 border border-[#324E90]/20 text-[#1B2D5B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#324E90] transition-colors whitespace-nowrap"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#324E90]" />
                  Link Copied
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-[#53A2C7]" />
                  Copy Link
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#FBFDD8]/60 border border-[#324E90]/20 text-[#1B2D5B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#324E90] transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5 text-[#53A2C7]" />
              Share Link
            </button>

            {onOpenScanner && (
              <button
                type="button"
                onClick={onOpenScanner}
                className="col-span-2 min-h-[40px] px-3 py-2 rounded-xl bg-[#CFD661]/35 border border-[#324E90]/20 text-[#1B2D5B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#CFD661]/55 transition-colors whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5 text-[#324E90]" />
                Join Another Room
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#4A628A]">
            <ShieldCheck className="w-4 h-4 text-[#53A2C7] shrink-0" />
            <span>Protected with end-to-end encryption</span>
          </div>
        </div>
      </div>
    </section>
  );
}
