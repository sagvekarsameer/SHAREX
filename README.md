# SHAREX

Secure, real-time, cross-device file sharing platform built with React, TypeScript, Tailwind CSS, Express, Socket.IO, WebRTC DataChannels, and the browser-native Web Crypto API.

## Key Capabilities

- **Zero-Account Cross-Device Pairing**: Pair desktop and mobile browsers via 6-character Crockford Base32 room codes, shareable links, camera QR scanning, or automatic same-Wi-Fi discovery.
- **Genuine End-to-End Encryption**:
  - Ephemeral **ECDH (P-256)** keypairs generated locally via Web Crypto (private keys are non-extractable and never leave the browser).
  - Per-file **HKDF-SHA-256** key derivation and **AES-256-GCM** chunk encryption with unique 96-bit IVs and Additional Authenticated Data (AAD) binding `(transferId, chunkIndex, totalChunks)`.
  - Visual 6-digit **Safety Code** + client-only URL `#fp` fingerprint verification against man-in-the-middle attacks.
  - Whole-file **SHA-256** integrity verification upon reassembly.
- **Chunked WebRTC Transfers**: 32 KB SCTP-safe chunking with `bufferedAmountLowThreshold` backpressure, OPFS streaming storage for large files (>50 MB) when supported, Screen Wake Lock during transfers, pause/resume/cancel/retry, and encrypted relay fallback when direct ICE is blocked.
- **In-Browser Media Previews**: Full-screen zoomable image gallery (with sandboxed SVG rendering via `<img>`), HTML5 video/audio players, lazy-loaded PDF.js canvas viewer, safe plain-text preview, and client-side "Download All as ZIP".
- **Encrypted Clipboard**: Send end-to-end encrypted URLs, codes, and text snippets across connected devices.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and optionally configure TURN server credentials for strict NAT traversal:
   ```bash
   cp .env.example .env
   ```
3. Run the unified development server (Express + Socket.IO + Vite on port 3000):
   ```bash
   npm run dev
   ```
4. Build and run for production:
   ```bash
   npm run build
   npm start
   ```

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP & WebSocket server port |
| `APP_URL` | `http://localhost:3000` | Public application URL |
| `SESSION_TTL_MINUTES` | `60` | Temporary room lifetime in minutes |
| `TURN_URLS` | *(empty)* | Optional comma-separated STUN/TURN URLs |
| `TURN_SHARED_SECRET` | *(empty)* | Optional server-side HMAC secret for ephemeral TURN credentials (never sent to clients) |

## Running Automated Tests

```bash
npx --yes tsx --test server/src/services/roomManager.test.ts src/utils/protocol.test.ts src/crypto/e2ee.test.ts
```
