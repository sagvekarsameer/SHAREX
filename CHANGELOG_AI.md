# SHAREX — Project Change Log (Whole History & Last Change)

> Maintained automatically at the end of every task per `/AI_RULES.md`.
> Always read **Last Change Summary** first when starting a new session.

---

## Last Change Summary (2026-12-14 — Release 6)

- **Zero Regular-User Exposure of Sync & Admin CMS:** Removed the `Synced · Google + Local` box, `Google Drive & Photos Sync` buttons, and `Admin Device CMS` menu items from `AccountHeaderControl`, `SettingsDrawer`, `LandingPage`, and `PWAInstallButton`. Auto-sync now runs completely silently in the background.
- **New Unobtrusive Owner Secret Passage + Hidden Routes + `www.sharex.in` Domain:**
  - Moved Admin Device CMS to hidden owner-only route `/sx-portal-94x` and Secret Chamber to `/sx-chm-94x` (old `/cms*`, `/vault*`, and `/connect` paths now silently redirect to `/`).
  - Retired old triggers (5 logo taps, `Ctrl+Shift+V`, `vault`/`cms` console commands) and replaced them with: (1) pressing & holding the quiet live clock (`HH:MM` via `SilentClockTrigger` in footer / account menu) for 1.2s or clicking it 3 times rapidly (owner-only; redirects mirror domains to `https://www.sharex.in`), (2) `Alt + Shift + 9`, and (3) direct owner URL `https://www.sharex.in/sx-portal-94x`.
  - Built `https://www.sharex.in` and `https://sharex.in` directly into Render backend CORS allowlist (`server/src/app.ts`), canonical HTML tags (`index.html`), and Firebase domain authorization notices.
- **Direct No-Cloud Auto-Sync for New Images & All File Types:** Upgraded `continuousSync.ts` + `ContinuousSyncContext.tsx` + `AdminCmsPage.tsx` so new images, videos, PDFs, audio, Office documents, code, ZIP archives, and every other file type auto-sync directly into local IndexedDB + `localStorage` even with ZERO cloud / offline, with direct download in the hidden CMS `Local Direct` tab.

---

## Full Change History (Chronological)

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
