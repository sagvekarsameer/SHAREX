# SHAREX — AI Working Rules & Project Constitution

> **MANDATORY FOR EVERY AI SESSION:**
> 1. **Read `/AI_RULES.md` and the top ("Last Change Summary") of `/CHANGELOG_AI.md` BEFORE editing any file.**
> 2. **Follow every rule below strictly** unless the user explicitly instructs a change.
> 3. **Update `/AI_RULES.md`** whenever an important new architectural decision, security invariant, route, integration, or workflow rule is introduced.
> 4. **Update `/CHANGELOG_AI.md`** at the end of every task (refresh the `Last Change Summary` at the top and append a dated entry to the chronological history).

---

## 1. Product Identity & Architecture

- **Name:** SHAREX — secure, real-time, cross-device file sharing platform (Web + installable PC & Mobile PWA).
- **Core Stack:**
  - Frontend: React 19 + TypeScript + Vite + Tailwind CSS v4 + Redux Toolkit + React Router v7 + Lucide Icons + Sonner toasts.
  - Signaling & Security Server: Node.js + Express + Socket.IO (`server/src/app.ts`) with optional Redis adapter (`REDIS_URL`), WebRTC ICE/TURN config (`/api/ice-config`), and Vault passcode auth (`/api/vault/*`).
  - Cloud Auth & Database: Firebase Authentication (Google Sign-In) + Cloud Firestore (`firebase-applet-config.json`, database `ai-studio-sharex-15798439-52c6-479f-94b3-6fd57ad7f571`, project `gen-lang-client-0649928994`).
  - Google Workspace Read-Only Access: `drive.readonly` + `drive.photos.readonly` scopes.
- **Primary Owner / Admin Account:**
  - Primary Google & Admin email: `sagvekarsameer2025@gmail.com`
  - Fallback Owner Admin email: `sagvekarsameer03@gmail.com`

---

## 2. Security & Privacy Invariants (Never Violate)

1. **Zero Secret Persistence in Browser Storage:**
   - NEVER store Google OAuth `accessToken`, Firebase ID tokens, or Secret Chamber bearer tokens in `localStorage` or `sessionStorage`. Keep them strictly in JavaScript memory.
   - NEVER hardcode API keys, passcodes, or TURN secrets in source code. Use environment variables with `.env.example` placeholders.
2. **Hidden Owner-Only CMS & Secret Chamber Stealth (Zero Regular-User Exposure):**
   - BOTH the Admin Device CMS (`/sx-portal-94x`) AND the Secret Chamber (`/sx-chm-94x`) AND all Google/Local sync controls MUST remain completely invisible from regular user UI (`LandingPage`, `RoomDashboardPage`, `SettingsDrawer`, `AccountHeaderControl`, `PWAInstallButton`, `CommandConsolePanel`).
   - Old predictable paths (`/cms`, `/cms/*`, `/vault`, `/vault/*`, `/connect`) MUST redirect silently to `/` so probes reveal nothing.
   - Old triggers (5 logo taps, `Ctrl+Shift+V`, `vault`/`cms` console commands) are RETIRED.
   - **New Secret Entry Passages (Owner-only):**
     1. Press & hold the unobtrusive live clock (`HH:MM` via `<SilentClockTrigger />` in footer / account menu) for **1.2 seconds** OR click it **3 times rapidly** (redirects mirror domains to `https://www.sharex.in`; non-admin signed-in users NEVER enter CMS).
     2. Keyboard shortcut **`Alt + Shift + 9`**.
     3. Direct owner-only URLs: `https://www.sharex.in/sx-portal-94x` (Admin CMS) and `https://www.sharex.in/sx-chm-94x` (Secret Chamber).
   - Access requires BOTH server-verified scrypt passcode (`/api/vault/*` with brute-force lockout) AND verified owner Google Sign-In (`sagvekarsameer2025@gmail.com` / `sagvekarsameer03@gmail.com`, or allowlisted email for Secret Chamber).
3. **No Fake Cloud Data:**
   - NEVER render mock or fabricated Google Drive/Photos files when signed out or on API failure. Show clean sign-in / error states only.
4. **Hardened Firestore Security Rules (Eight Pillars):**
   - Every Firestore schema change MUST update `firebase-blueprint.json`, `security_spec.md`, and `firestore.rules`.
   - Always keep the default-deny catch-all `match /{document=**} { allow read, write: if false; }`.
   - Always require verified email (`request.auth.token.email_verified == true`), strict key validation (`hasAll` + `hasOnly`), path variable ID checks (`isValidId`), immutable `createdAt`/`ownerUid`, and strict PII isolation (`users/{uid}` readable/writable ONLY by `request.auth.uid == uid`).
   - Always lint with `npx eslint firestore.rules` and deploy live via `DeployRules` after any change.
5. **CORS Policy (`www.sharex.in` + Vercel ↔ Render):**
   - Never use wildcard `*` with credentials. Built-in allowlist includes `https://www.sharex.in`, `https://sharex.in`, `CORS_ORIGINS`, `APP_URL`, `localhost`, and `*.run.app`.
   - Always allow `Content-Type, Authorization, Cache-Control, Pragma` in `Access-Control-Allow-Headers` and avoid unnecessary custom request headers on simple `GET` requests.

---

## 3. Routing & Navigation Rules

- All workspace views MUST use real URL routes so browser Back/Forward stays cleanly inside SHAREX and never accidentally kicks the user out of the app:
  - `/` — Landing / Standalone PWA Launcher
  - `/join` and `/join/:code` — Join Room
  - `/room/:code/:tab` — Room Dashboard (`transfers` | `files` | `console`)
  - `/sx-chm-94x/:section` — Hidden Secret Chamber (`drive` | `photos` | `videos`) — unlinked in public UI
  - `/sx-portal-94x/:section` and `/sx-portal-94x/devices/:deviceId` — Hidden Owner Admin CMS (`devices` | `media` | `access`) — unlinked in public UI
- Always render `<AppBackForwardControls />` in sub-page headers so in-app Back/Forward never exits the app.

---

## 4. Whole-App Google Auth, Firestore Sync & LocalStorage Rules

- **Whole-App Google Sign-In:** Google Sign-In is available across the entire app via `<AccountHeaderControl />` (and `/connect` + Settings drawer), not only inside the Secret Chamber.
- **Offline-First Bidirectional Sync (Google Firestore ↔ `localStorage`):**
  - Local changes (SHAREX preferences, trusted devices, recent transfer metadata history) save immediately to `localStorage` so the app works offline and without forcing login.
  - When signed in with Google, `/users/{uid}` in Firestore automatically merges and syncs preferences, trusted devices (capped at 50), and metadata-only recent transfer history (capped at 30, never blobs/secrets) with `localStorage`.
  - Keep `deviceName` per-device (do not overwrite a phone's name with a laptop's name during cloud sync); sync behavioral preferences across devices.
  - Debounce Firestore writes (`>= 1000ms`), skip no-op writes via sync signature comparison, and clean up `onSnapshot` listeners on unmount/sign-out for free-tier quota efficiency.
- **Silent Always-On Auto-Sync + Direct No-Cloud All-File-Type Support (`ContinuousSyncContext` & `src/utils/continuousSync.ts`):**
  - Runs automatically and silently in the background (no "Google + Local Sync", "Sync Now", "Drive Sync", or "Admin Device CMS" banners/buttons shown to regular users).
  - **Direct No-Cloud Support (All File Types):** Whenever new images, videos, audio, PDFs, Office docs, spreadsheets, code, ZIP archives, or ANY other file type are shared locally or transferred P2P, immediately index them in `localStorage` (`sharex:local-catalog-index:v1`) and cache blobs directly in IndexedDB (`local-direct:${itemId}`) so everything works directly even with ZERO cloud / offline.
  - When signed in & online, also silently syncs Google Drive (all file types), Google Photos, Google Videos, Local Folder, and direct transferred files to Firestore Device CMS (`/devices/{deviceId}` + `/devices/{deviceId}/catalog`) on a quota-safe 2-minute interval (20s cooldown).
  - **Immutable `createdAt` Firestore Rule Invariant:** Repeat catalog writes (`syncUnifiedDeviceCatalog`) and allowlist writes (`addVaultAllowlistEntry`) MUST diff against existing Firestore docs and use `update`/`updateDoc` (updating only mutable fields, NEVER overwriting `createdAt`) while skipping unchanged items and pruning stale `local_folder` entries.
- **Purchased Custom Domain (`www.sharex.in`) & Silent Auto-Connect Google Sign-In:**
  - Primary production domain is `https://www.sharex.in` (and `https://sharex.in`).
  - `vercel.json` MUST proxy `/__/auth/:path*` and `/__/firebase/init.json` to `https://gen-lang-client-0649928994.firebaseapp.com/...`, and `resolveFirebaseAuthDomain()` switches `authDomain` to `www.sharex.in` / `sharex.in` on production so Google Sign-In runs under **`www.sharex.in`** instead of exposing raw `firebaseapp.com` URLs (keeping default `authDomain` on localhost / preview hosts).
  - Enforce `browserLocalPersistence` on `auth`, use Google Identity Services FedCM/One-Tap (`auto_select: true` via `src/firebase/gisAutoConnect.ts`) on production top-level online windows to auto-connect active device Google accounts without an email selector prompt, and silently hydrate in-memory Drive/Photos OAuth tokens (`prompt: ''`) for returning sessions (`disableAutoSelect()` on manual sign-out).
  - NEVER expose raw Firebase URLs, external URL disclosures, project IDs, or hardcoded owner emails (`sagvekarsameer2025@gmail.com`) in any user-facing UI, notice, toast, or `login_hint`, and NEVER set `prompt: 'select_account'` on `GoogleAuthProvider`.
  - Keep `Cross-Origin-Opener-Policy: same-origin-allow-popups` in both `vercel.json` and `server/src/app.ts`, keep `/^\/__\//` in Workbox `navigateFallbackDenylist` (`vite.config.ts`), deduplicate concurrent `signInWithPopup` calls, allow sign-in without throwing when Drive access token is omitted, and keep `signInWithRedirect` strictly as a top-level (`window.self === window.top`) fallback only.
- **Multi-Tier Media Caching:**
  - Google Drive/Photos blobs and direct local files use L1 in-memory LRU + L2 IndexedDB (`sharex-media-cache-v1`, 140 MB budget, TTL eviction, automatic `URL.revokeObjectURL`).

---

## 5. P2P Transfers & Active Send Queue Rules

- All peer-to-peer file chunks and notes use ECDH P-256 + HKDF-SHA-256 + AES-256-GCM encryption over WebRTC DataChannels with encrypted Socket.IO relay fallback.
- Active outgoing P2P sends (`queued`, `awaiting_approval`, `transferring`, `paused`, `verifying`) MUST be surfaced in the visual **Active Send Queue** (`TransferQueuePanel`) with:
  - Per-file **Pause**, **Resume**, and **Cancel** controls wired to `PeerManager`.
  - Aggregate progress, combined throughput, ETA, and batch **Pause All** / **Resume All** / **Cancel All** controls.

---

## 6. Design System & Deployment Checklist

- **Palette:** Warm Cream canvas (`#FAFDF2` / `#FBFDD8`), Crisp White cards (`#FFFFFF`), Royal Indigo primary (`#324E90`), Ink (`#1B2D5B`), Muted Ink (`#4A628A`), Cerulean accent (`#53A2C7`), Chartreuse highlight (`#CFD661`).
- **Typography:** Plus Jakarta Sans (display), DM Sans (body), JetBrains Mono (`tabular-nums` for codes, bytes, speeds, ETAs).
- **UI Discipline:** Zero telemetry/system logs in UI, no horizontal overflow on mobile (`390px`), `>= 44px` touch targets, single-line nav items (`whitespace-nowrap`).
- **External Deploy Checklist (Vercel + Render + Firebase):**
  - Vercel frontend sets `VITE_SIGNALING_URL` to Render backend URL (`https://sharex-zkuc.onrender.com`).
  - Render backend sets `CORS_ORIGINS` to include the Vercel domain (`https://sharex-brown.vercel.app` or `https://*.vercel.app`) and optional `SECRET_CHAMBER_PASSCODE`.
  - Firebase Console (`gen-lang-client-0649928994`) → Authentication → Settings → Authorized domains MUST include the live Vercel domain (`sharex-brown.vercel.app`) for Google Sign-In pop-ups.

---

## 7. Verification Gate Before Finishing Any Task

1. Run pure unit tests (`npx --yes tsx --test ...`) — 0 failures.
2. If `firestore.rules` changed: run `npx eslint firestore.rules` (0 errors) and deploy via `DeployRules`.
3. Co-execute `compile_applet` and `lint_applet` (`tsc --noEmit`) — 0 errors.
4. Restart dev server and visually/interactively verify in real headless Chromium (`playwright-cli`) across desktop (`1440x900`) and mobile (`390x844`) with zero console errors.
5. Refresh `/CHANGELOG_AI.md` (and `/AI_RULES.md` if any important new rule was added).
