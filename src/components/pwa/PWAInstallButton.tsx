import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Cloud, Download, Laptop, Share, Smartphone, X } from 'lucide-react';
import { toast } from 'sonner';
import { usePWAInstall, type InstallPlatform } from '../../hooks/usePWAInstall';

export interface PWAInstallButtonProps {
  variant?: 'header' | 'inline' | 'settings';
  label?: string;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'inline',
  label,
  className = '',
}) => {
  const navigate = useNavigate();
  const { isInstallable, isInstalled, platform, installing, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<InstallPlatform>(platform);

  useEffect(() => {
    setActiveTab(platform);
  }, [platform]);

  useEffect(() => {
    if (!guideOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGuideOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [guideOpen]);

  // Automatically suppress install UI when running as an installed standalone Desktop/Mobile app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        toast.success('SHAREX installed — connect Google Drive & Photos permissions next if desired.');
        navigate('/connect');
      }
      return;
    }
    setGuideOpen(true);
  };

  const defaultLabel =
    label ||
    (platform === 'ios'
      ? 'Install on iPhone'
      : platform === 'android'
      ? 'Install Mobile App'
      : 'Install App');

  const buttonClasses =
    variant === 'header'
      ? 'min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-[#324E90]/25 text-[#1B2D5B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#324E90] active:scale-[0.98] transition-all whitespace-nowrap shrink-0'
      : variant === 'settings'
      ? 'w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#263D73] active:scale-[0.98] transition-all whitespace-nowrap'
      : 'min-h-[44px] px-4 py-2.5 rounded-xl bg-[#CFD661] text-[#1B2D5B] border border-[#324E90]/25 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#c5cd52] active:scale-[0.98] transition-all whitespace-nowrap shrink-0';

  return (
    <>
      <button
        type="button"
        disabled={installing}
        onClick={() => void handleClick()}
        aria-label={defaultLabel}
        data-testid="pwa-install-button"
        className={`${buttonClasses} ${className}`.trim()}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{installing ? 'Installing...' : defaultLabel}</span>
      </button>

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B2D5B]/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-sharex-title"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-[#324E90]/20 p-6 shadow-2xl text-[#1B2D5B] space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="install-sharex-title"
                  className="font-display text-lg font-bold text-[#1B2D5B]"
                >
                  Install SHAREX App
                </h3>
                <p className="text-xs text-[#4A628A] mt-0.5">
                  Runs in its own clean app window on PC, Mac, Android, or iPhone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install guide"
                className="min-h-[40px] min-w-[40px] -mr-1 -mt-1 rounded-xl text-[#4A628A] hover:text-[#1B2D5B] hover:bg-[#FBFDD8] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Platform Switcher */}
            <div
              role="tablist"
              aria-label="Choose device platform"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#FBFDD8] border border-[#324E90]/15"
            >
              {(
                [
                  { id: 'desktop', label: 'PC / Mac', icon: Laptop },
                  { id: 'android', label: 'Android', icon: Smartphone },
                  { id: 'ios', label: 'iPhone / iPad', icon: Share },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#324E90] text-[#FBFDD8]'
                        : 'text-[#4A628A] hover:text-[#1B2D5B]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Platform Steps */}
            <div className="rounded-xl bg-[#FBFDD8]/75 border border-[#324E90]/15 p-4 text-sm text-[#1B2D5B] space-y-2.5">
              {activeTab === 'desktop' && (
                <ol className="list-decimal list-inside space-y-2 text-sm leading-relaxed">
                  <li>
                    In Chrome or Edge, click the{' '}
                    <strong className="text-[#324E90]">Install SHAREX</strong> icon in the address
                    bar (or browser menu{' '}
                    <strong className="text-[#324E90]">Save &amp; Share → Install</strong>).
                  </li>
                  <li>
                    Click <strong className="text-[#324E90]">Install</strong> to add SHAREX to your
                    Desktop, Dock, or Start Menu.
                  </li>
                </ol>
              )}

              {activeTab === 'android' && (
                <ol className="list-decimal list-inside space-y-2 text-sm leading-relaxed">
                  <li>
                    Tap the browser menu (<strong className="text-[#324E90]">⋮</strong>) in the top
                    right of Chrome.
                  </li>
                  <li>
                    Tap <strong className="text-[#324E90]">Install app</strong> or{' '}
                    <strong className="text-[#324E90]">Add to Home screen</strong> to launch SHAREX
                    like a native phone app.
                  </li>
                </ol>
              )}

              {activeTab === 'ios' && (
                <ol className="list-decimal list-inside space-y-2 text-sm leading-relaxed">
                  <li>
                    Tap the <strong className="text-[#324E90]">Share</strong> button in the Safari
                    toolbar.
                  </li>
                  <li>
                    Scroll down and tap{' '}
                    <strong className="text-[#324E90]">Add to Home Screen</strong>, then tap{' '}
                    <strong className="text-[#324E90]">Add</strong>.
                  </li>
                </ol>
              )}
            </div>

            <div className="rounded-xl bg-[#FAFDF2] border border-[#324E90]/16 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1B2D5B] flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-[#53A2C7] shrink-0" />
                  <span>Optional: Connect Google Drive &amp; Photos</span>
                </p>
                <p className="text-[11px] text-[#4A628A] mt-0.5">
                  Grant read-only Drive &amp; Photos permissions on this device for synced media access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGuideOpen(false);
                  navigate('/connect');
                }}
                className="min-h-[36px] px-3 rounded-lg bg-[#CFD661] text-[#1B2D5B] text-xs font-bold whitespace-nowrap shrink-0 hover:bg-[#c4cc50]"
              >
                Set Up
              </button>
            </div>

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#324E90] text-[#FBFDD8] text-sm font-semibold hover:bg-[#263D73] transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
