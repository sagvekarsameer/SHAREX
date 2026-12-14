import React from 'react';

interface SharexLogoProps {
  compact?: boolean;
  hideWordmarkOnMobile?: boolean;
  className?: string;
}

export function SharexLogo({
  compact = false,
  hideWordmarkOnMobile = false,
  className = '',
}: SharexLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width={compact ? 24 : 28}
        height={compact ? 24 : 28}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="1.5" y="1.5" width="29" height="29" rx="8" fill="#324E90" stroke="#1B2D5B" strokeWidth="1.5" />
        <path
          d="M10.5 11.5L21.5 20.5M21.5 11.5L10.5 20.5"
          stroke="#CFD661"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="10.5" cy="11.5" r="2.3" fill="#FBFDD8" />
        <circle cx="21.5" cy="20.5" r="2.3" fill="#CFD661" />
        <circle cx="21.5" cy="11.5" r="1.9" fill="#53A2C7" />
        <circle cx="10.5" cy="20.5" r="1.9" fill="#53A2C7" />
      </svg>
      <span
        className={`font-display text-lg font-bold tracking-tight text-[#324E90] ${
          hideWordmarkOnMobile ? 'hidden sm:inline' : ''
        }`}
      >
        SHAREX
      </span>
    </span>
  );
}
