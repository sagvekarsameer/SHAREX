import React from 'react';
import { motion } from 'motion/react';
import { Check, Laptop, Lock, Smartphone } from 'lucide-react';
import { FileTypeBadge } from '../common/FileTypeIcon';

export function HeroTransferVisual() {
  return (
    <div
      className="relative w-full h-full min-h-[340px] lg:min-h-[420px] rounded-2xl bg-white border border-[#324E90]/18 p-6 sm:p-8 flex flex-col justify-between overflow-hidden shadow-sm"
      aria-label="Illustration of encrypted file transfer between a laptop and a mobile phone"
    >
      {/* Subtle architectural dot backdrop */}
      <div
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, #53A2C7 1px, transparent 0)',
          backgroundSize: '28px 28px',
        }}
      />

      {/* Top metadata line — clean unboxed text */}
      <div className="relative z-10 flex items-center justify-between text-xs text-[#4A628A]">
        <span className="inline-flex items-center gap-2 font-semibold text-[#324E90]">
          <Lock className="w-3.5 h-3.5 text-[#53A2C7]" />
          AES-256-GCM · Direct WebRTC
        </span>
        <span className="font-mono font-semibold tabular-nums text-[#324E90]">42.8 MB/s</span>
      </div>

      {/* Main Laptop <-> Mobile Visual */}
      <div className="relative z-10 my-5 grid grid-cols-1 sm:grid-cols-[minmax(0,1.15fr)_auto_minmax(0,1fr)] items-center gap-4 sm:gap-3">
        {/* Laptop Device Frame */}
        <div className="min-w-0 rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/20 p-3.5">
          <div className="flex items-center justify-between gap-2 mb-3 pb-2 border-b border-[#324E90]/12">
            <div className="flex items-center gap-1.5 min-w-0">
              <Laptop className="w-3.5 h-3.5 text-[#324E90] shrink-0" />
              <span className="text-xs font-semibold text-[#1B2D5B] truncate">MacBook Pro</span>
            </div>
            <span className="text-[11px] font-medium text-[#4A628A] shrink-0">Sending</span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2.5 p-2 rounded-lg bg-white border border-[#324E90]/15">
              <FileTypeBadge category="video" fileName="product-reel.mp4" size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-[#1B2D5B] truncate">product-reel.mp4</p>
                <p className="text-[10px] text-[#4A628A] font-mono tabular-nums">124.8 MB</p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 p-2 rounded-lg bg-white/85 border border-[#324E90]/12">
              <FileTypeBadge category="pdf" fileName="spec-v2.pdf" size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-[#1B2D5B] truncate">spec-v2.pdf</p>
                <p className="text-[10px] text-[#4A628A] font-mono tabular-nums">4.2 MB</p>
              </div>
              <Check className="w-3.5 h-3.5 text-[#324E90] shrink-0" />
            </div>
          </div>
        </div>

        {/* Animated Encrypted Stream Bridge */}
        <div className="flex sm:flex-col items-center justify-center gap-1.5 py-1 shrink-0">
          <div className="relative w-24 sm:w-14 h-7 flex items-center justify-center">
            <div className="w-full h-[3px] bg-[#53A2C7]/35 rounded-full overflow-hidden">
              <motion.div
                className="h-full w-1/2 bg-[#324E90] rounded-full"
                animate={{ x: ['-100%', '220%'] }}
                transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
              />
            </div>
            <div className="absolute w-6 h-6 rounded-full bg-[#CFD661] border border-[#324E90] flex items-center justify-center">
              <Lock className="w-3 h-3 text-[#324E90]" />
            </div>
          </div>
          <span className="text-[10px] font-mono font-semibold text-[#324E90] tabular-nums whitespace-nowrap">
            K7P-9MX
          </span>
        </div>

        {/* Mobile Device Frame */}
        <div className="min-w-0 rounded-2xl bg-[#324E90] border border-[#1B2D5B] p-3.5 text-[#FBFDD8] w-full">
          <div className="w-9 h-1 rounded-full bg-[#53A2C7]/60 mx-auto mb-2.5" />
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <Smartphone className="w-3.5 h-3.5 text-[#CFD661] shrink-0" />
              <span className="text-xs font-semibold text-white truncate">Pixel Phone</span>
            </div>
            <span className="text-[11px] text-[#CFD661] font-mono font-semibold tabular-nums shrink-0">
              84%
            </span>
          </div>

          <div className="rounded-lg bg-[#1B2D5B]/65 border border-[#53A2C7]/35 p-2.5 mb-2.5">
            <div className="text-[11px] text-white font-medium truncate mb-2">
              product-reel.mp4
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#324E90] overflow-hidden">
              <motion.div
                className="h-full bg-[#CFD661] rounded-full"
                initial={{ width: '35%' }}
                animate={{ width: ['35%', '94%', '94%'] }}
                transition={{ duration: 3.0, repeat: Infinity, ease: 'easeInOut' }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between gap-1 text-[10px] text-[#FBFDD8]/80 font-mono tabular-nums">
              <span className="truncate">104.8 / 124.8 MB</span>
              <span className="shrink-0 text-[#CFD661] font-semibold">AES</span>
            </div>
          </div>

          <div className="text-[11px] text-[#FBFDD8]/85 flex items-center justify-between gap-2">
            <span className="truncate">Ready to play</span>
            <span className="text-[#CFD661] font-semibold shrink-0">Preview</span>
          </div>
        </div>
      </div>

      {/* Bottom Security Confirmation Line */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#324E90]/12 text-xs text-[#4A628A]">
        <span>Protected with end-to-end encryption</span>
        <span>Zero cloud storage · Peer-to-peer</span>
      </div>
    </div>
  );
}
