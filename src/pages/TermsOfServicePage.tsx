import React from 'react';
import { Link } from 'react-router-dom';
import { LegalDocumentLayout, type LegalTocItem } from '../components/legal/LegalDocumentLayout';
import {
  CREATOR_NAME,
  CREATOR_WEBSITE_LABEL,
  CREATOR_WEBSITE_URL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_SUPPORT_EMAIL,
  PRIVACY_POLICY_PATH,
} from '../utils/legalLinks';

const TERMS_TOC: LegalTocItem[] = [
  { id: 'acceptance', label: 'Acceptance of Terms' },
  { id: 'service-description', label: 'Description of the Service' },
  { id: 'accounts-pairing', label: 'Accounts and Device Pairing' },
  { id: 'acceptable-use', label: 'Acceptable Use and User Content' },
  { id: 'google-integrations', label: 'Google Sign-In and Drive Integrations' },
  { id: 'privacy-security', label: 'Privacy and Encryption' },
  { id: 'availability-changes', label: 'Service Availability and Changes' },
  { id: 'disclaimers-liability', label: 'Disclaimers and Limitation of Liability' },
  { id: 'contact', label: 'Contact Information' },
];

export function TermsOfServicePage() {
  return (
    <LegalDocumentLayout
      activePage="terms"
      pageTitle="Terms of Service — SHAREX"
      metaDescription="Terms of Service governing your use of SHAREX encrypted cross-device file sharing, web and PWA applications, and optional Google integrations."
      heading="Terms of Service"
      summary="These Terms of Service govern your access to and use of SHAREX at https://www.sharex.in, including our web application, installable desktop and mobile Progressive Web App, and optional Google account integrations."
      toc={TERMS_TOC}
    >
      <section id="acceptance" className="scroll-mt-24 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          01. Acceptance of Terms
        </h2>
        <p>
          By accessing or using SHAREX at{' '}
          <a
            href="https://www.sharex.in"
            className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
          >
            https://www.sharex.in
          </a>{' '}
          (&ldquo;the Service&rdquo;), created and operated by{' '}
          <a
            href={CREATOR_WEBSITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
          >
            {CREATOR_NAME} ({CREATOR_WEBSITE_LABEL})
          </a>
          , you confirm that you have read, understood, and agree to be bound by these Terms of
          Service (&ldquo;Terms&rdquo;) and our{' '}
          <Link
            to={PRIVACY_POLICY_PATH}
            className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
          >
            Privacy Policy
          </Link>
          . If you do not agree with these Terms, please do not use the Service.
        </p>
      </section>

      <section id="service-description" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          02. Description of the Service
        </h2>
        <p>
          SHAREX provides browser-based and installable PWA tools for real-time cross-device file
          transfers, direct media viewing, shared folder browsing, encrypted notes, and optional
          account synchronization across personal computers and mobile devices.
        </p>
        <p>
          Core transfers occur directly between connected devices using WebRTC DataChannels and
          client-side end-to-end encryption. Because rooms are ephemeral and files are not archived
          on SHAREX servers, you are responsible for saving or backing up any transferred files you
          wish to keep.
        </p>
      </section>

      <section id="accounts-pairing" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          03. Accounts and Device Pairing
        </h2>
        <ul className="list-disc pl-5 space-y-2 text-[#1B2D5B]/85">
          <li>
            <strong>No Mandatory Account:</strong> You may create and join sharing rooms without
            registering an account.
          </li>
          <li>
            <strong>Room Code Confidentiality:</strong> You are responsible for keeping your
            temporary room codes, QR invites, and trusted device approvals confidential and sharing
            them only with devices or people you trust.
          </li>
          <li>
            <strong>Optional Google Sign-In:</strong> If you choose to sign in with Google, you are
            responsible for maintaining the security of your Google account and any devices you
            authorize to connect automatically.
          </li>
        </ul>
      </section>

      <section id="acceptable-use" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          04. Acceptable Use and User Content
        </h2>
        <p>
          You retain full ownership and intellectual property rights to all files, photos, videos,
          and notes you transfer through SHAREX. By using the Service, you agree not to:
        </p>
        <ul className="list-disc pl-5 space-y-2 text-[#1B2D5B]/85">
          <li>
            Use SHAREX to transmit unlawful, infringing, fraudulent, abusive, or malicious content
            (including malware, ransomware, or unauthorized copyrighted material).
          </li>
          <li>
            Attempt to disrupt, overload, probe, bypass rate limits on, or reverse-engineer the
            SHAREX signaling servers, security rules, or authentication infrastructure.
          </li>
          <li>
            Pair with or access another person&apos;s device, shared folder, or Google account
            without their explicit permission.
          </li>
        </ul>
      </section>

      <section id="google-integrations" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          05. Google Sign-In and Drive Integrations
        </h2>
        <p>
          Certain optional features allow you to authenticate with Google and view your own Google
          Drive files in read-only mode. Your use of Google Sign-In and Google Drive APIs within
          SHAREX is also subject to Google&apos;s Terms of Service and Privacy Policy. You may
          disconnect your account inside SHAREX or revoke permissions at any time through your{' '}
          <a
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
          >
            Google Account settings
          </a>
          .
        </p>
      </section>

      <section id="privacy-security" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          06. Privacy and Encryption
        </h2>
        <p>
          Our collection, use, and protection of information—including our compliance with the
          Google API Services User Data Policy and Limited Use requirements—are described in detail
          in our{' '}
          <Link
            to={PRIVACY_POLICY_PATH}
            className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
          >
            Privacy Policy
          </Link>
          .
        </p>
      </section>

      <section id="availability-changes" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          07. Service Availability and Changes
        </h2>
        <p>
          We strive to keep SHAREX fast and reliable, but temporary rooms expire automatically and
          peer-to-peer transfer speeds depend on your local network, firewall configuration, and
          device hardware. We may update, suspend, or modify features of the Service or these Terms
          at any time. Continued use of SHAREX after changes are posted constitutes acceptance of
          the updated Terms (effective {LEGAL_EFFECTIVE_DATE}).
        </p>
      </section>

      <section id="disclaimers-liability" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          08. Disclaimers and Limitation of Liability
        </h2>
        <p>
          SHAREX is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without
          warranties of any kind, whether express or implied, including implied warranties of
          merchantability, fitness for a particular purpose, or uninterrupted availability.
        </p>
        <p>
          To the maximum extent permitted by applicable law, SHAREX and its operators shall not be
          liable for any indirect, incidental, special, consequential, or punitive damages, or for
          any loss of files, data, or profits arising from your use of or inability to use the
          Service.
        </p>
      </section>

      <section id="contact" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          09. Contact Information
        </h2>
        <p>
          Questions regarding these Terms of Service or abuse reports can be directed to:
        </p>
        <div className="rounded-xl bg-white border border-[#324E90]/16 p-5 space-y-1.5 text-sm">
          <p className="font-semibold text-[#1B2D5B]">SHAREX Support</p>
          <p className="text-[#4A628A]">
            Developer &amp; Operator:{' '}
            <a
              href={CREATOR_WEBSITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
            >
              {CREATOR_NAME} ({CREATOR_WEBSITE_LABEL})
            </a>
          </p>
          <p className="text-[#4A628A]">
            Website:{' '}
            <a
              href="https://www.sharex.in"
              className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
            >
              https://www.sharex.in
            </a>
          </p>
          <p className="text-[#4A628A]">
            Email:{' '}
            <a
              href={`mailto:${LEGAL_SUPPORT_EMAIL}`}
              className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
            >
              {LEGAL_SUPPORT_EMAIL}
            </a>
          </p>
        </div>
      </section>
    </LegalDocumentLayout>
  );
}
