import React from 'react';
import { Link } from 'react-router-dom';
import { LegalDocumentLayout, type LegalTocItem } from '../components/legal/LegalDocumentLayout';
import {
  CREATOR_NAME,
  CREATOR_WEBSITE_LABEL,
  CREATOR_WEBSITE_URL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_SUPPORT_EMAIL,
  TERMS_OF_SERVICE_PATH,
} from '../utils/legalLinks';

const PRIVACY_TOC: LegalTocItem[] = [
  { id: 'overview', label: 'Overview and Scope' },
  { id: 'encrypted-transfers', label: 'End-to-End Encrypted Transfers' },
  { id: 'information-we-collect', label: 'Information We Collect and Process' },
  { id: 'google-api-data', label: 'Google Account and Google API Data' },
  { id: 'limited-use', label: 'Google API Limited Use Disclosure' },
  { id: 'storage-security', label: 'Storage, Retention, and Security' },
  { id: 'your-rights', label: 'Your Controls, Revocation, and Deletion' },
  { id: 'children-updates', label: 'Children and Policy Updates' },
  { id: 'contact', label: 'Contact Information' },
];

export function PrivacyPolicyPage() {
  return (
    <LegalDocumentLayout
      activePage="privacy"
      pageTitle="Privacy Policy — SHAREX"
      metaDescription="How SHAREX protects your end-to-end encrypted file transfers, optional Google Sign-In profile, and read-only Google Drive permissions."
      heading="Privacy Policy"
      summary="SHAREX is built for private, direct file sharing between your own devices. This policy explains what minimal data we process, how end-to-end encryption protects your transfers, and how we handle optional Google Sign-In and Google API permissions."
      toc={PRIVACY_TOC}
    >
      <section id="overview" className="scroll-mt-24 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          01. Overview and Scope
        </h2>
        <p>
          This Privacy Policy applies to the SHAREX web application and installable Progressive Web
          App created and operated by{' '}
          <a
            href={CREATOR_WEBSITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
          >
            {CREATOR_NAME} ({CREATOR_WEBSITE_LABEL})
          </a>{' '}
          and hosted at{' '}
          <a
            href="https://www.sharex.in"
            className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
          >
            https://www.sharex.in
          </a>{' '}
          (collectively, &ldquo;SHAREX&rdquo;, &ldquo;we&rdquo;, or &ldquo;the Service&rdquo;). By
          using SHAREX, you agree to the practices described in this policy and our{' '}
          <Link
            to={TERMS_OF_SERVICE_PATH}
            className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
          >
            Terms of Service
          </Link>
          .
        </p>
        <p>
          You can use SHAREX&apos;s core cross-device file sharing, direct media preview, and shared
          folder features without creating an account or signing in. Optional Google Sign-In is
          available if you choose to sync your trusted device list, settings, or view your own
          Google Drive files in read-only mode.
        </p>
      </section>

      <section id="encrypted-transfers" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          02. End-to-End Encrypted Transfers
        </h2>
        <p>
          Files, encrypted notes, and shared folder streams exchanged between paired devices in a
          SHAREX room are protected with client-side end-to-end encryption using the browser-native
          Web Crypto API:
        </p>
        <ul className="list-disc pl-5 space-y-2 text-[#1B2D5B]/85">
          <li>
            <strong>Ephemeral Key Exchange:</strong> Each device generates ephemeral ECDH (P-256)
            keys locally in the browser; private keys are non-extractable and never leave your
            device.
          </li>
          <li>
            <strong>Authenticated Chunk Encryption:</strong> Each file transfer derives a unique
            symmetric key via HKDF-SHA-256 and encrypts chunks with AES-256-GCM before transmission
            over WebRTC DataChannels (or over our encrypted relay fallback when strict firewalls
            block direct peer-to-peer connections).
          </li>
          <li>
            <strong>Zero-Knowledge Relay:</strong> Our signaling server coordinates temporary
            6-character room codes, WebRTC ICE/SDP handshakes, and encrypted relay frames. SHAREX
            servers never possess your decryption keys and cannot read your transferred files or
            notes.
          </li>
        </ul>
      </section>

      <section id="information-we-collect" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          03. Information We Collect and Process
        </h2>
        <p>We collect only the minimum information required to operate SHAREX reliably:</p>
        <ul className="list-disc pl-5 space-y-2 text-[#1B2D5B]/85">
          <li>
            <strong>Temporary Room and Connection Metadata:</strong> When you open or join a room,
            our signaling server holds temporary session metadata in memory (room code, chosen
            device display name, device type, public encryption fingerprint, and hashed network
            identifier used solely for same-Wi-Fi discovery and abuse rate limiting). Active rooms
            expire automatically after inactivity.
          </li>
          <li>
            <strong>Local Browser Storage:</strong> Your device display name, transfer preferences,
            and approved trusted device fingerprints are stored locally in your browser&apos;s{' '}
            <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-[#324E90]/15">
              localStorage
            </code>{' '}
            or Origin Private File System (OPFS) so your devices can reconnect conveniently.
          </li>
          <li>
            <strong>Optional Account and Sync Data:</strong> If you voluntarily sign in with Google,
            we store your basic account profile (Firebase user ID, display name, email address, and
            profile photo URL) along with your opted-in device roster and sync preferences in Google
            Cloud Firestore so your devices stay synchronized across sessions.
          </li>
          <li>
            <strong>Camera Permission (Optional):</strong> Camera access is requested only when you
            explicitly tap &ldquo;Scan QR&rdquo; to pair a device. Video frames are processed
            strictly locally on your device to decode the QR code and are never recorded or uploaded.
          </li>
        </ul>
      </section>

      <section id="google-api-data" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          04. Google Account and Google API Data
        </h2>
        <p>
          When you choose to connect your Google account to SHAREX via Google OAuth 2.0 and Firebase
          Authentication, SHAREX may request the following permissions:
        </p>
        <ul className="list-disc pl-5 space-y-2 text-[#1B2D5B]/85">
          <li>
            <strong>Basic Profile and Email:</strong> Used to identify your account across your
            personal devices and display your signed-in status in the SHAREX interface.
          </li>
          <li>
            <strong>
              Google Drive Read-Only (
              <code className="font-mono text-xs text-[#324E90]">
                https://www.googleapis.com/auth/drive.readonly
              </code>
              ) and Drive Photos Read-Only (
              <code className="font-mono text-xs text-[#324E90]">
                https://www.googleapis.com/auth/drive.photos.readonly
              </code>
              ):
            </strong>{' '}
            Used exclusively to allow you to browse, search, and preview your own files, photos, and
            videos inside SHAREX directly from your browser.
          </li>
        </ul>
        <p>
          <strong>Strict Handling of Google Tokens and Content:</strong> Your Google OAuth access
          token is held strictly in active browser memory for the duration of your session—it is
          never written to{' '}
          <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-[#324E90]/15">
            localStorage
          </code>
          , cookies, or third-party servers. SHAREX requests read-only access only and cannot edit,
          overwrite, or delete files in your Google Drive.
        </p>
      </section>

      <section id="limited-use" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          05. Google API Limited Use Disclosure
        </h2>
        <div className="rounded-xl bg-white border border-[#324E90]/20 p-5 sm:p-6 space-y-3">
          <p className="text-[#1B2D5B] font-medium">
            SHAREX&apos;s use and transfer to any other app of information received from Google APIs
            will adhere to the{' '}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
          <p className="text-sm text-[#4A628A]">
            Specifically, SHAREX does not sell your Google user data, does not use Google user data
            for targeted advertising or marketing, does not allow humans to read your Google Drive
            content, and does not use data obtained through Google Workspace or Google Drive APIs to
            develop, improve, or train generalized artificial intelligence (AI) or machine learning
            (ML) models.
          </p>
        </div>
      </section>

      <section id="storage-security" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          06. Storage, Retention, and Security
        </h2>
        <ul className="list-disc pl-5 space-y-2 text-[#1B2D5B]/85">
          <li>
            <strong>Ephemeral Transfers:</strong> Transferred files are streamed directly between
            your devices and are not permanently stored on SHAREX servers.
          </li>
          <li>
            <strong>Infrastructure Providers:</strong> SHAREX relies on Google Cloud / Firebase
            (Authentication and Cloud Firestore) and managed web hosting infrastructure solely to
            deliver authentication, signaling, and optional user-initiated sync. We do not share
            your personal data with data brokers or advertisers.
          </li>
          <li>
            <strong>Access Controls:</strong> All web traffic is encrypted in transit over HTTPS /
            TLS. Cloud Firestore records are protected by strict security rules ensuring only the
            authenticated account owner can read or update their own synced preferences.
          </li>
        </ul>
      </section>

      <section id="your-rights" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          07. Your Controls, Revocation, and Deletion
        </h2>
        <p>You remain in complete control of your data at all times:</p>
        <ul className="list-disc pl-5 space-y-2 text-[#1B2D5B]/85">
          <li>
            <strong>Sign Out Anytime:</strong> Signing out in SHAREX immediately clears your active
            session and removes any in-memory Google OAuth access token.
          </li>
          <li>
            <strong>Revoke Google Permissions:</strong> You can revoke SHAREX&apos;s access to your
            Google account or Google Drive at any time via your{' '}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
            >
              Google Account Third-Party Access settings
            </a>
            .
          </li>
          <li>
            <strong>Clear Local Device Data:</strong> You can remove saved trusted devices and
            preferences from SHAREX Settings or by clearing site data in your browser.
          </li>
          <li>
            <strong>Request Data Deletion:</strong> To request permanent deletion of any Firestore
            account or device sync records associated with your email address, email{' '}
            <a
              href={`mailto:${LEGAL_SUPPORT_EMAIL}`}
              className="text-[#324E90] underline underline-offset-2 hover:text-[#1B2D5B]"
            >
              {LEGAL_SUPPORT_EMAIL}
            </a>
            . Verified requests are completed within 7 business days.
          </li>
        </ul>
      </section>

      <section id="children-updates" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          08. Children and Policy Updates
        </h2>
        <p>
          SHAREX is not directed to children under the age of 13 (or the minimum digital consent age
          in your jurisdiction), and we do not knowingly collect personal information from children.
        </p>
        <p>
          We may update this Privacy Policy from time to time to reflect security improvements or
          regulatory requirements. When we do, we will update the effective date shown at the top of
          this page ({LEGAL_EFFECTIVE_DATE}).
        </p>
      </section>

      <section id="contact" className="scroll-mt-24 pt-8 border-t border-[#324E90]/15 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1B2D5B] tracking-tight">
          09. Contact Information
        </h2>
        <p>
          If you have any questions about this Privacy Policy, our security architecture, or your
          data rights, please contact us:
        </p>
        <div className="rounded-xl bg-white border border-[#324E90]/16 p-5 space-y-1.5 text-sm">
          <p className="font-semibold text-[#1B2D5B]">SHAREX Privacy Support</p>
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
