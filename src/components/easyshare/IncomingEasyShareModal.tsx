import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, FileIcon, Laptop, ShieldCheck, Smartphone, Tablet, X } from 'lucide-react';
import type { EasyShareIncomingRequest } from '../../utils/easyShareLayout';
import { formatBytes } from '../../utils/protocol';

interface IncomingEasyShareModalProps {
  request: EasyShareIncomingRequest | null;
  accepting: boolean;
  onAccept: (request: EasyShareIncomingRequest) => void;
  onDecline: (request: EasyShareIncomingRequest) => void;
}

export function IncomingEasyShareModal({
  request,
  accepting,
  onAccept,
  onDecline,
}: IncomingEasyShareModalProps) {
  const DeviceIcon =
    request?.fromDeviceType === 'mobile'
      ? Smartphone
      : request?.fromDeviceType === 'tablet'
        ? Tablet
        : Laptop;

  return (
    <AnimatePresence>
      {request && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="incoming-easy-share-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-[#1B2D5B]/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-5"
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full sm:max-w-md bg-white border border-[#324E90]/20 rounded-t-3xl sm:rounded-2xl p-6 shadow-xl space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#324E90] text-[#CFD661] flex items-center justify-center shrink-0">
                  <DeviceIcon className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#53A2C7]">Incoming Easy Share</p>
                  <h2
                    id="incoming-easy-share-title"
                    className="font-display text-lg font-bold text-[#1B2D5B] truncate"
                  >
                    {request.fromDeviceName}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                aria-label="Decline incoming transfer"
                onClick={() => onDecline(request)}
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#4A628A] hover:text-[#1B2D5B] hover:bg-[#FAFDF2] flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[#4A628A]">
                <span>
                  {request.files.length} {request.files.length === 1 ? 'file' : 'files'}
                </span>
                <span className="font-mono font-semibold text-[#324E90] tabular-nums">
                  {formatBytes(request.totalBytes)}
                </span>
              </div>

              <ul className="divide-y divide-[#324E90]/10 border border-[#324E90]/14 rounded-xl bg-[#FAFDF2] px-3.5">
                {request.files.slice(0, 4).map((f, idx) => (
                  <li
                    key={`${f.name}-${idx}`}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0 text-[#1B2D5B] font-medium">
                      <FileIcon className="w-4 h-4 text-[#53A2C7] shrink-0" />
                      <span className="truncate">{f.name}</span>
                    </span>
                    <span className="font-mono text-xs text-[#4A628A] tabular-nums shrink-0">
                      {formatBytes(f.size)}
                    </span>
                  </li>
                ))}
                {request.files.length > 4 && (
                  <li className="py-2 text-xs text-[#4A628A]">
                    +{request.files.length - 4} more files
                  </li>
                )}
              </ul>

              <p className="flex items-center gap-1.5 text-xs text-[#4A628A]">
                <ShieldCheck className="w-4 h-4 text-[#53A2C7] shrink-0" />
                <span>Direct end-to-end encrypted transfer · No account needed</span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={accepting}
                onClick={() => onDecline(request)}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-white border border-[#324E90]/25 text-[#1B2D5B] font-semibold text-sm hover:border-[#324E90] transition-colors disabled:opacity-50"
              >
                Decline
              </button>
              <button
                type="button"
                disabled={accepting}
                onClick={() => onAccept(request)}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[#263D73] active:scale-[0.98] transition-all disabled:opacity-60"
              >
                <Check className="w-4 h-4 text-[#CFD661]" />
                <span>{accepting ? 'Connecting...' : 'Accept & Receive'}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
