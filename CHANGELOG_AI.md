# SHAREX — Project Change Log (Whole History & Last Change)

> Maintained automatically at the end of every task per `/AI_RULES.md`.
> Always read **Last Change Summary** first when starting a new session.

---

## Last Change Summary (2026-12-14 — Release 4)

- **AI Governance & Memory System:** Added `/AI_RULES.md` (living AI ruleset read before every task and updated on important architectural additions) and `/CHANGELOG_AI.md` (complete chronological history + latest change summary).
- **Visual Active File Transfer Queue:** Built `TransferQueuePanel` and pure queue engine (`src/utils/transferQueue.ts` + unit tests) displaying active P2P outgoing sends with real-time progress bars, combined throughput/ETA, per-file **Pause / Resume / Cancel**, and batch **Pause All / Resume All / Cancel All** controls.
- **Whole-App Google Sign-In + Bidirectional Firestore ↔ `localStorage` Sync:**
  - Added `<AccountHeaderControl />` across Landing, Room Dashboard, Join, and Google Connect pages so Google Sign-In works across the whole app (not only inside the Secret Chamber).
  - Added Firestore `/users/{uid}` sync profile schema (`firebase-blueprint.json`, `firestore.rules` hardened & deployed, `security_spec.md`) and pure merge engine (`src/utils/userCloudSync.ts` + unit tests) syncing SHAREX settings, trusted devices, and metadata-only recent transfer history bidirectionally between Google (Firestore) and `localStorage`, with manual "Sync Now" and offline-first fallback.

---

## Full Change History (Chronological)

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
