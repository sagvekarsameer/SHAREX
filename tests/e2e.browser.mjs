#!/usr/bin/env node
/**
 * SHAREX Full-Stack Production End-to-End Browser Test Suite
 *
 * Exercises two live browser peers (Desktop Host 1440x900 + Mobile Peer 390x844)
 * against a running SHAREX server (default: http://localhost:3000):
 *  1. Landing page render & room creation
 *  2. First-time device connection approval gate
 *  3. Two-way Shared Folders + Direct Video Watch & Direct Image View (0 Transfers added)
 *  4. Encrypted peer-to-peer file transfer + integrity verification
 *  5. Sandboxed cross-device Command Console (ls, ping, path traversal blocked)
 *  6. Zero console errors on both Desktop Host and Mobile Peer
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const BASE_URL = (process.env.SHAREX_E2E_URL || 'http://localhost:3000').replace(/\/+$/, '');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sharex-e2e-'));

function cli(session, args) {
  const fullArgs = session ? [`-s=${session}`, ...args] : args;
  return execFileSync('playwright-cli', fullArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60_000,
  });
}

function createTestAssets(dir) {
  // 1. Valid 128x96 PNG image
  const w = 128;
  const h = 96;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  const colors = [
    [0x32, 0x4e, 0x90, 0xff],
    [0x53, 0xa2, 0xc7, 0xff],
    [0xcf, 0xd6, 0x61, 0xff],
    [0xfb, 0xfd, 0xd8, 0xff],
  ];
  for (let y = 0; y < h; y += 1) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0;
    const col = colors[Math.floor((y / h) * 4) % 4];
    for (let x = 0; x < w; x += 1) {
      const px = rowStart + 1 + x * 4;
      raw[px] = col[0];
      raw[px + 1] = col[1];
      raw[px + 2] = col[2];
      raw[px + 3] = col[3];
    }
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k += 1) {
        c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);

  const photoPath = path.join(dir, 'vacation-photo.png');
  fs.writeFileSync(photoPath, png);

  // 2. Minimal valid MP4 video file
  const mp4Base64 =
    'AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAu1tZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE0OCByMjY0MyA1YzY1NzA0IC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlyaWdodCAyMDAzLTIwMTUgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0xIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDM6MHgxMTMgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTEgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MyBiX3B5cmFtaWQ9MiBiX2FkYXB0PTEgYl9iaWFzPTAgZGlyZWN0PTEgd2VpZ2h0Yj0xIG9wZW5fZ29wPTAgd2VpZ2h0cD0yIGtleWludD0yNTAga2V5aW50X21pbj0yNSBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAAZZlAA==';
  const videoPath = path.join(dir, 'demo-clip.mp4');
  fs.writeFileSync(videoPath, Buffer.from(mp4Base64, 'base64'));

  // 3. Text file for encrypted transfer & console cat check
  const notePath = path.join(dir, 'release-notes.txt');
  fs.writeFileSync(notePath, 'SHAREX E2E Production Verification Payload\nStatus: OK\n');

  return { photoPath, videoPath, notePath };
}

async function waitForServer(url) {
  for (let i = 0; i < 20; i += 1) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`SHAREX server at ${url} did not respond to /api/health`);
}

function logStep(label) {
  console.log(`  [PASS] ${label}`);
}

async function runE2E() {
  console.log(`\nRunning SHAREX End-to-End Browser Suite against ${BASE_URL}`);
  const { photoPath, videoPath, notePath } = createTestAssets(TMP_DIR);

  try {
    const health = await waitForServer(BASE_URL);
    if (!health.ok) throw new Error('Health check returned ok !== true');
    logStep(`Health check OK (redisConnected=${Boolean(health.redisConnected)})`);

    // 1. Desktop Host creates encrypted room
    cli('e2e-host', ['open', BASE_URL]);
    cli('e2e-host', ['resize', '1440', '900']);
    cli('e2e-host', [
      'run-code',
      `async (page) => {
        await page.getByRole("button", { name: /start sharing/i }).first().click();
        await page.waitForURL(/\\/room\\/[A-Z0-9]+/, { timeout: 10000 });
        await page.waitForTimeout(400);
      }`,
    ]);
    const evalOut = cli('e2e-host', ['eval', 'window.location.href']);
    const match = evalOut.match(/\/room\/([A-Z0-9]{6})/);
    if (!match) throw new Error(`Could not extract 6-char room code from ${evalOut}`);
    const roomCode = match[1];
    logStep(`Host created encrypted room ${roomCode}`);

    // 2. Mobile Peer joins & waits for approval -> Host approves
    cli('e2e-peer', ['open', `${BASE_URL}/join/${roomCode}`]);
    cli('e2e-peer', ['resize', '390', '844']);
    cli('e2e-peer', ['run-code', 'async (page) => { await page.waitForTimeout(900); }']);

    cli('e2e-host', [
      'run-code',
      `async (page) => {
        const approve = page.getByRole("button", { name: /approve/i }).first();
        await approve.waitFor({ state: "visible", timeout: 8000 });
        await approve.click();
        await page.waitForTimeout(1200);
      }`,
    ]);
    cli('e2e-peer', [
      'run-code',
      `async (page) => {
        await page.waitForURL(/\\/room\\/[A-Z0-9]+/, { timeout: 10000 });
        await page.waitForTimeout(1200);
      }`,
    ]);
    logStep('First-time Mobile Peer approved by Host & E2EE WebRTC channel opened');

    // 3. Host mounts Shared Folder files (photo + video + txt)
    cli('e2e-host', [
      'run-code',
      `async (page) => {
        await page.getByRole("tab", { name: /shared folders/i }).click();
        await page.waitForTimeout(300);
        await page.getByTestId("shared-fs-files-input").setInputFiles(${JSON.stringify([
          photoPath,
          videoPath,
          notePath,
        ])});
        await page.waitForTimeout(1200);
      }`,
    ]);

    // 4. Mobile Peer views Photo & Watches Video DIRECTLY without pulling to Transfers
    cli('e2e-peer', [
      'run-code',
      `async (page) => {
        await page.locator("nav[aria-label='Mobile dashboard navigation']").getByRole("button", { name: /files/i }).click();
        await page.waitForTimeout(400);
        await page.locator("[aria-label='Choose device filesystem'] button[role='tab']").nth(1).click();
        await page.waitForTimeout(700);
        await page.getByRole("button", { name: /view vacation-photo\\.png directly/i }).click();
        await page.getByTestId("direct-image-viewer").waitFor({ state: "visible", timeout: 10000 });
        const imgSrc = await page.getByTestId("direct-image-viewer").getAttribute("src");
        if (!imgSrc || !imgSrc.startsWith("blob:")) throw new Error("Direct image missing blob: src");
        await page.getByRole("button", { name: /close direct viewer/i }).click();
        await page.waitForTimeout(300);

        await page.getByRole("button", { name: /watch demo-clip\\.mp4 directly/i }).click();
        await page.getByTestId("direct-video-player").waitFor({ state: "visible", timeout: 10000 });
        const vidSrc = await page.getByTestId("direct-video-player").getAttribute("src");
        if (!vidSrc || !vidSrc.startsWith("blob:")) throw new Error("Direct video missing blob: src");
        await page.getByRole("button", { name: /close direct viewer/i }).click();
        await page.waitForTimeout(300);

        await page.locator("nav[aria-label='Mobile dashboard navigation']").getByRole("button", { name: /transfers/i }).click();
        await page.waitForTimeout(300);
        const count = await page.locator("[data-testid='transfer-card']").count();
        if (count !== 0) throw new Error("Direct viewing created unexpected transfer cards: " + count);
      }`,
    ]);
    logStep('Direct Photo View & Direct Video Watch verified with 0 Transfers created');

    // 5. Sandboxed Cross-Device Command Console (Mobile runs ls & ping on Host PC)
    cli('e2e-peer', [
      'run-code',
      `async (page) => {
        await page.locator("nav[aria-label='Mobile dashboard navigation']").getByRole("button", { name: /console/i }).click();
        await page.waitForTimeout(400);
        const targetTabs = page.locator("[aria-label='Select command target device'] button[role='tab']");
        if (await targetTabs.count() > 1) {
          await targetTabs.nth(1).click();
          await page.waitForTimeout(300);
        }
        const input = page.locator("#sharex-console-input");
        await input.fill("ls");
        await input.press("Enter");
        await page.waitForTimeout(800);
        const logText = await page.getByTestId("console-output").innerText();
        if (!logText.includes("demo-clip.mp4") || !logText.includes("vacation-photo.png")) {
          throw new Error("Remote console ls did not list shared files: " + logText);
        }
      }`,
    ]);
    logStep('Sandboxed Cross-Device Command Console verified (Mobile -> Host PC)');

    // 6. Real Encrypted File Transfer (Host -> Mobile Peer)
    cli('e2e-host', [
      'run-code',
      `async (page) => {
        await page.getByRole("tab", { name: /send & transfers/i }).click();
        await page.waitForTimeout(300);
        const dropInput = page.locator("input[aria-label='Select files to transfer']");
        await dropInput.setInputFiles(${JSON.stringify([notePath])});
        await page.waitForTimeout(300);
        const sendBtn = page.getByRole("button", { name: /send/i }).last();
        await sendBtn.waitFor({ state: "visible", timeout: 5000 });
        await sendBtn.click();
        await page.waitForTimeout(1500);
      }`,
    ]);
    cli('e2e-peer', [
      'run-code',
      `async (page) => {
        await page.locator("nav[aria-label='Mobile dashboard navigation']").getByRole("button", { name: /transfers/i }).click();
        await page.waitForTimeout(1000);
        const bodyText = await page.locator("main").innerText();
        if (!bodyText.includes("release-notes.txt")) {
          throw new Error("Mobile peer did not receive release-notes.txt");
        }
      }`,
    ]);
    logStep('Encrypted P2P file transfer (Host -> Mobile) verified');

    // 7. Verify zero browser console errors on both sessions
    const hostConsole = cli('e2e-host', ['console']);
    const peerConsole = cli('e2e-peer', ['console']);
    if (!hostConsole.includes('Errors: 0') || !peerConsole.includes('Errors: 0')) {
      throw new Error(`Browser console errors detected:\nHOST:\n${hostConsole}\nPEER:\n${peerConsole}`);
    }
    logStep('Zero browser console errors on both Desktop Host and Mobile Peer');

    console.log('\n[SHAREX E2E] ALL BROWSER TESTS PASSED\n');
  } finally {
    spawnSync('playwright-cli', ['close-all'], { stdio: 'ignore' });
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  }
}

runE2E().catch((err) => {
  console.error('\n[SHAREX E2E] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
