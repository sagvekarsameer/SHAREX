import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { SharexLogo } from '../common/SharexLogo';
import {
  CREATOR_NAME,
  CREATOR_WEBSITE_LABEL,
  CREATOR_WEBSITE_URL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_SUPPORT_EMAIL,
  PRIVACY_POLICY_PATH,
  TERMS_OF_SERVICE_PATH,
} from '../../utils/legalLinks';

export interface LegalTocItem {
  id: string;
  label: string;
}

interface LegalDocumentLayoutProps {
  activePage: 'privacy' | 'terms';
  pageTitle: string;
  metaDescription: string;
  heading: string;
  summary: string;
  toc: LegalTocItem[];
  children: React.ReactNode;
}

const DEFAULT_TITLE = 'SHAREX — Your files. Your devices. One connection.';
const DEFAULT_DESCRIPTION =
  'Transfer files instantly between your devices with end-to-end encryption. No cables. No accounts. No hassle.';

export function LegalDocumentLayout({
  activePage,
  pageTitle,
  metaDescription,
  heading,
  summary,
  toc,
  children,
}: LegalDocumentLayoutProps) {
  const navigate = useNavigate();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    const previousTitle = document.title;
    document.title = pageTitle;

    const metaEl = document.querySelector('meta[name="description"]');
    const previousDescription = metaEl?.getAttribute('content') || DEFAULT_DESCRIPTION;
    if (metaEl) {
      metaEl.setAttribute('content', metaDescription);
    }

    return () => {
      document.title = previousTitle || DEFAULT_TITLE;
      if (metaEl) {
        metaEl.setAttribute('content', previousDescription);
      }
    };
  }, [pageTitle, metaDescription]);

  return (
    <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#324E90]/12">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <Link to="/" aria-label="SHAREX Home" className="shrink-0">
            <SharexLogo />
          </Link>

          <nav
            aria-label="Legal navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4A628A]"
          >
            <Link
              to="/"
              className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0"
            >
              Home
            </Link>
            <Link
              to={PRIVACY_POLICY_PATH}
              aria-current={activePage === 'privacy' ? 'page' : undefined}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activePage === 'privacy'
                  ? 'text-[#324E90] font-semibold underline underline-offset-4 decoration-[#53A2C7] decoration-2'
                  : 'hover:text-[#324E90]'
              }`}
            >
              Privacy Policy
            </Link>
            <Link
              to={TERMS_OF_SERVICE_PATH}
              aria-current={activePage === 'terms' ? 'page' : undefined}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activePage === 'terms'
                  ? 'text-[#324E90] font-semibold underline underline-offset-4 decoration-[#53A2C7] decoration-2'
                  : 'hover:text-[#324E90]'
              }`}
            >
              Terms of Service
            </Link>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => navigate('/?autostart=1')}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#324E90] text-[#FBFDD8] text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73] active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <span>Start Sharing</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-5 sm:px-8 py-10 sm:py-14">
        {/* Back link & mobile switcher */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4A628A] hover:text-[#324E90] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to SHAREX</span>
          </Link>

          <div className="flex md:hidden items-center gap-5 text-sm font-medium text-[#4A628A]">
            <Link
              to={PRIVACY_POLICY_PATH}
              className={
                activePage === 'privacy'
                  ? 'text-[#324E90] font-semibold underline underline-offset-4 decoration-[#53A2C7] decoration-2'
                  : 'hover:text-[#324E90]'
              }
            >
              Privacy Policy
            </Link>
            <Link
              to={TERMS_OF_SERVICE_PATH}
              className={
                activePage === 'terms'
                  ? 'text-[#324E90] font-semibold underline underline-offset-4 decoration-[#53A2C7] decoration-2'
                  : 'hover:text-[#324E90]'
              }
            >
              Terms of Service
            </Link>
          </div>
        </div>

        {/* Editorial Document Header */}
        <div className="pb-8 border-b border-[#324E90]/15">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[#4A628A] mb-3">
              <span>SHAREX Legal</span>
              <span aria-hidden="true" className="text-[#53A2C7]">
                ·
              </span>
              <span>Effective {LEGAL_EFFECTIVE_DATE}</span>
              <span aria-hidden="true" className="hidden sm:inline text-[#53A2C7]">
                ·
              </span>
              <span className="w-full sm:w-auto font-mono text-[#324E90]">www.sharex.in</span>
            </div>

            <h1 className="font-display text-[clamp(2rem,3.6vw,3rem)] font-bold tracking-tight leading-[1.12] text-[#1B2D5B] text-balance mb-4">
              {heading}
            </h1>

            <p className="text-base sm:text-lg text-[#4A628A] leading-relaxed">{summary}</p>
          </div>
        </div>

        {/* 2-Column Editorial Layout: Sticky Contents + Reading Column */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 pt-10 items-start">
          <aside className="lg:col-span-4 lg:sticky lg:top-24">
            <nav aria-label="On this page" className="space-y-3">
              <p className="text-xs font-semibold text-[#324E90]">On this page</p>
              <ol className="space-y-2 text-sm text-[#4A628A]">
                {toc.map((item, idx) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="inline-flex items-baseline gap-2.5 hover:text-[#324E90] transition-colors leading-snug"
                    >
                      <span className="font-mono text-xs text-[#53A2C7] tabular-nums">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      <span>{item.label}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </nav>

            <div className="mt-8 pt-6 border-t border-[#324E90]/15 space-y-3 text-xs text-[#4A628A] leading-relaxed">
              <div className="space-y-1">
                <p className="font-semibold text-[#1B2D5B]">Created &amp; operated by</p>
                <p>
                  Built by{' '}
                  <a
                    href={CREATOR_WEBSITE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
                  >
                    {CREATOR_NAME} ({CREATOR_WEBSITE_LABEL})
                  </a>
                </p>
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-[#1B2D5B]">Questions or data requests</p>
                <p>
                  Contact directly at{' '}
                  <a
                    href={`mailto:${LEGAL_SUPPORT_EMAIL}`}
                    className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B] break-all"
                  >
                    {LEGAL_SUPPORT_EMAIL}
                  </a>
                  .
                </p>
              </div>
            </div>
          </aside>

          <article className="lg:col-span-8 max-w-[72ch] space-y-10 text-[15px] sm:text-base text-[#1B2D5B]/90 leading-relaxed">
            {children}
          </article>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#324E90]/15 py-7 mt-12">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#4A628A]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <SharexLogo compact />
            <span aria-hidden="true" className="text-[#53A2C7]">
              ·
            </span>
            <span>
              Made by{' '}
              <a
                href={CREATOR_WEBSITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[#324E90] hover:text-[#1B2D5B] underline underline-offset-2"
              >
                {CREATOR_NAME} · {CREATOR_WEBSITE_LABEL}
              </a>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <Link to="/" className="hover:text-[#324E90] transition-colors whitespace-nowrap">
              Home
            </Link>
            <Link
              to={PRIVACY_POLICY_PATH}
              className="hover:text-[#324E90] transition-colors whitespace-nowrap"
            >
              Privacy Policy
            </Link>
            <Link
              to={TERMS_OF_SERVICE_PATH}
              className="hover:text-[#324E90] transition-colors whitespace-nowrap"
            >
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
