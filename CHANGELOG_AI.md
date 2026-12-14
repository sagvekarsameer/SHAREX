# SHAREX — Project Change Log (Whole History & Last Change)

> Maintained automatically at the end of every task per `/AI_RULES.md`.
> Always read **Last Change Summary** first when starting a new session.

---

## Last Change Summary (2026-12-14 — Release 9)

- **Silent Auto-Connect Google Auth (Zero Email Selector Prompt):**
  - Enforced `browserLocalPersistence` in `src/firebase/firebase.ts` so returning devices stay signed in automatically across reloads and PWA launches.
  - Added graceful Google Identity Services FedCM / One-Tap silent auto-connect (`src/firebase/gisAutoConnect.ts`, `auto_select: true`) and silent in-memory OAuth token hydration (`prompt: ''`) for production top-level online windows, with clean `disableAutoSelect()` on manual sign-out.
  - Completely removed `prompt: 'select_account'` and `login_hint` from `GoogleAuthProvider`.
- **Zero URL or Hardcoded Owner Email Disclosures:**
  - Removed `primaryAdminEmail` from `GoogleAuthContext` and all remaining UI printouts in `AdminCmsPage.tsx`, keeping `ADMIN_EMAILS` strictly internal for verification only.
  - Stripped all remaining URL/domain disclosures from `UnauthorizedDomainNotice.tsx` and `src/firebase/authHelpers.ts` error messages, verified by updated unit tests in `src/firebase/authHelpers.test.ts`.

---

## Full Change History (Chronological)

### Release 9 — 2026-12-14: Silent FedCM/One-Tap Auto-Connect, `browserLocalPersistence` & Zero Email/URL Disclosures
- Created `src/firebase/gisAutoConnect.ts` and `shouldAttemptGisAutoConnect()` in `src/firebase/authHelpers.ts` (with unit tests) to automatically connect active device Google accounts on production top-level online windows via browser-native FedCM/One-Tap (`auto_select: true`) and hydrate in-memory Drive/Photos OAuth tokens silently (`prompt: ''`).
- Enforced `setPersistence(auth, browserLocalPersistence)` and completely removed `prompt: 'select_account'` from `src/firebase/firebase.ts`.
- Removed `primaryAdminEmail` from `GoogleAuthContext.tsx` and `AdminCmsPage.tsx`, and stripped all URL/domain disclosures from `UnauthorizedDomainNotice.tsx` and `authHelpers.ts`.
- Updated `/AI_RULES.md` with silent auto-connect and zero-disclosure invariants.

### Release 8 — 2026-12-14: Branded `www.sharex.in` Auth Proxy, Zero Exposed Firebase URLs & Direct Device Sign-In
- Added `/__/auth/:path*` and `/__/firebase/init.json` reverse-proxy rewrites in `vercel.json` and `resolveFirebaseAuthDomain()` in `src/firebase/authHelpers.ts` (with unit tests in `src/firebase/authHelpers.test.ts` and optional `VITE_FIREBASE_AUTH_DOMAIN` in `.env.example`) to mask `firebaseapp.com` behind `www.sharex.in` in production.
- Removed `prompt: 'select_account'` and `login_hint` from default Google sign-in in `src/firebase/firebase.ts` so browsers/devices already signed into Google connect directly without pre-filling any default email.
- Removed all Firebase Console URLs, project IDs, and Firebase text from `UnauthorizedDomainNotice.tsx`, `AccountHeaderControl.tsx`, and `authHelpers.ts`, and removed pre-login hardcoded owner emails from `AdminCmsPage.tsx` and `SecretChamberPage.tsx`.
- Updated `/AI_RULES.md` with branded custom authDomain proxy and zero-exposed-Firebase-URL invariants.

### Release 7 — 2026-12-14: Google Sign-In Popup Auto-Close Fix, COOP Headers & Mobile PWA Redirect Fallback
- Created `src/firebase/authHelpers.ts` and `src/firebase/authHelpers.test.ts` for pure Firebase Auth error classification (`auth/unauthorized-domain`, `auth/popup-blocked`, `auth/popup-closed-by-user`, `auth/cancelled-popup-request`, `auth/operation-not-allowed`, `auth/network-request-failed`), iframe-safe redirect fallback gating, and non-throwing OAuth access token extraction.
- Hardened `src/firebase/firebase.ts` and `src/contexts/GoogleAuthContext.tsx`: removed hardcoded `login_hint`, deduplicated concurrent `googleSignIn()` requests, restored redirect sign-in credentials via `getRedirectResult(auth)` in memory only, allowed sign-in without throwing when Drive scope token is absent, and exposed top-level-only `signInWithRedirectFallback`.
- Wired 1-click **Copy Domain** and **Use Full-Page Sign-In** actions into `AccountHeaderControl.tsx`, `UnauthorizedDomainNotice.tsx`, `SettingsDrawer.tsx`, `AdminCmsPage.tsx`, and `SecretChamberPage.tsx`.
- Added `Cross-Origin-Opener-Policy: same-origin-allow-popups` to `vercel.json` and `server/src/app.ts`, excluded `/^\/__\//` from Workbox `navigateFallbackDenylist` in `vite.config.ts`, and updated `/AI_RULES.md`.

### Release 6 — 2026-12-14: Stealth Owner CMS Routes, Silent No-Cloud All-File-Type Auto-Sync & `www.sharex.in`
- Removed all visible Google/Local sync boxes, Drive Sync buttons, and Admin Device CMS entries from `AccountHeaderControl.tsx`, `SettingsDrawer.tsx`, `LandingPage.tsx`, `PWAInstallButton.tsx`, and removed `ConnectGooglePage.tsx`.
- Migrated Admin CMS to `/sx-portal-94x/*` and Secret Chamber to `/sx-chm-94x/*`; redirected `/cms*`, `/vault*`, and `/connect` to `/`.
- Retired 5-logo-tap, `Ctrl+Shift+V`, and console `vault`/`cms` shortcuts; introduced `<SilentClockTrigger />` (hold subtle `HH:MM` clock for 1.2s or 3 rapid clicks, with `resolveSecretTimeTrigger` restricting CMS to owner and redirecting mirrors to `https://www.sharex.in`) plus `Alt + Shift + 9`.
- Added built-in CORS allowlist support for `https://www.sharex.in` and `https://sharex.in` in `server/src/app.ts` and canonical/OG links in `index.html`.
- Upgraded `continuousSync.ts` and `ContinuousSyncContext.tsx` to immediately cache newly transferred P2P files and local shared folder files of ALL file types directly in IndexedDB (`local-direct:*`) with zero cloud dependency, plus added the `Local Direct` viewer/downloader inside `/sx-portal-94x/media`.

### Release 5 — 2026-12-14: Continuous Drive/Photos/Local/CMS Sync, Repeat-Write Rule Fixes & Domain Helper
- Built pure continuous sync engine (`src/utils/continuousSync.ts` + `src/utils/continuousSync.test.ts`) merging deduplicated Local Folder + Google Photos + Google Videos + Google Drive catalogs, computing create/update/delete/skip diffs, and enforcing online/visibility/cooldown gating.
- Added `<ContinuousSyncProvider />` (`src/contexts/ContinuousSyncContext.tsx`) mounted in `App.tsx` to continuously sync device online presence, device rename, local shared folder index, and Drive/Photos/Videos media catalogs across local storage, IndexedDB cache, and Firestore CMS.
- Fixed repeat-sync `PERMISSION_DENIED` issues in `src/services/cmsFirestoreService.ts` (`syncUnifiedDeviceCatalog` + `addVaultAllowlistEntry`) so existing Firestore documents use `update`/`updateDoc` without mutating immutable `createdAt`, and added live `subscribeDeviceCatalog` (`onSnapshot`) for `/cms/devices/:deviceId`.
- Added `<UnauthorizedDomainNotice />` (`src/components/auth/UnauthorizedDomainNotice.tsx`) with 1-click hostname copy and direct Firebase Auth settings link, wired into `ConnectGooglePage`, `AdminCmsPage`, `SecretChamberPage`, `SettingsDrawer`, and `AccountHeaderControl`.
- Updated `/AI_RULES.md` with Continuous Sync, diff-safe Firestore `createdAt` update invariant, and Firebase Authorized Domain guidance.

### Release 4 — 2026-12-14: Active Send Queue, Whole-App Google Auth & Cloud/Local Sync, AI Rules
- Created `/AI_RULES.md` and `/CHANGELOG_AI.md` to establish persistent AI rules and change tracking across sessions.
- Built visual **Active Send Queue** (`src/components/transfers/TransferQueuePanel.tsx`, `src/utils/transferQueue.ts`, `src/utils/transferQueue.test.ts`) with per-transfer and batch Pause, Resume, and Cancel controls for active P2P sends (`queued`, `awaiting_approval`, `transferring`, `paused`, `verifying`).
- Extended Google Sign-In from Secret Vault-only to the **entire app** via `<AccountHeaderControl />` in app headers and Settings drawer.
- Added bidirectional **Google (Firestore `/users/{uid}`) ↔ `localStorage`** sync (`src/utils/userCloudSync.ts`, `src/services/userSyncFirestoreService.ts`) for preferences (keeping `deviceName` per-device), trusted devices (capped at 50), and metadata-only recent transfer history (capped at 30).
- Updated `firebase-blueprint.json`, `security_spec.md`, and `firestore.rules` with strict Eight Pillars rules for `/users/{uid}` (`request.auth.uid == uid`, verified email, key/size guards), linted with ESLint, and deployed live.

### Release 3 — 2026-12-14: Cross-Origin CORS Fix & Firebase Domain Error Guidance
- Removed `Cache-Control` request header from `fetchIceConfig()` (`src/api/httpClient.ts`) and aligned `vaultApiClient.ts` headers to prevent cross-origin preflight failures against Render (`sharex-zkuc.onrender.com`).
- Expanded `Access-Control-Allow-Headers` in `server/src/app.ts` to allow `Content-Type, Authorization, Cache-Control, Pragma` and added regression assertions in `server/src/app.integration.test.ts`.
- Improved `googleSignIn()` error handling in `src/firebase/firebase.ts` to give clear guidance for `auth/unauthorized-domain`, `auth/popup-blocked`, and `auth/popup-closed-by-user`.

### Release 2 — 2026-12-14: In-App Routes, Hidden Secret Chamber, Google Drive/Photos, Multi-Tier Caching & Admin CMS
- Converted room workspace tabs to URL routes (`/room/:code/transfers`, `/room/:code/files`, `/room/:code/console`), added `/connect`, `/vault/:section`, `/cms/:section`, `/cms/devices/:deviceId`, and `<AppBackForwardControls />` so Back/Forward stays strictly inside SHAREX.
- Provisioned Google Workspace read-only OAuth (`drive.readonly`, `drive.photos.readonly`) and Firebase Firestore (`gen-lang-client-0649928994`), configured with `sagvekarsameer2025@gmail.com` as primary admin & Google access account.
- Built server-verified scrypt Vault authentication (`server/src/services/vaultAuth.ts` + `/api/vault/*` routes with brute-force lockout and in-memory HMAC bearer tokens).
- Built the hidden **Secret Chamber** (`/vault/:section`, accessible only via 5 logo taps, `Ctrl+Shift+V`, `vault` console command, or `/vault`) with Drive folder browsing, Photos gallery, Videos library, lightbox playback, download, and send-to-room-peers.
- Built the Firebase-backed **Admin Device CMS** (`/cms/:section`) to view enrolled devices, browse/download Drive/Photos/Videos & live room folders, manage the Secret Chamber email allowlist, and rotate passcodes.
- Built L1 LRU + L2 IndexedDB (`sharex-media-cache-v1`) multi-tier media cache (`src/utils/mediaCache.ts`) with stats and Clear Cache controls in Settings and Secret Chamber.

### Release 1 — Initial SHAREX Platform
- End-to-end encrypted (ECDH P-256 + HKDF-SHA-256 + AES-256-GCM) peer-to-peer file sharing over WebRTC DataChannels with encrypted Socket.IO relay fallback.
- 6-character Crockford Base32 room codes, QR pairing & scanning, same-Wi-Fi discovery, trusted-device auto-connect, two-way shared local folders, direct media streaming viewer (images, videos, audio, PDF), encrypted clipboard notes, sandboxed remote command console, and installable PC/Mobile PWA.
