#!/usr/bin/env node
/**
 * SHAREX Master Production Test Runner
 *
 * Runs every testing layer across Backend, Frontend, TypeScript, Production Build,
 * and (optionally with --e2e) full two-peer Browser End-to-End verification.
 *
 * Usage:
 *   node tests/run-all-tests.mjs              # Unit + Backend Integration + Frontend Integration
 *   node tests/run-all-tests.mjs --production # + TypeScript Lint + Vite & Standalone Server Builds
 *   node tests/run-all-tests.mjs --all        # + Full Browser E2E Suite
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = new Set(process.argv.slice(2));
const runProduction = args.has('--production') || args.has('--all');
const runE2E = args.has('--e2e') || args.has('--all');

const UNIT_AND_INTEGRATION_FILES = [
  // Backend unit & full live REST/Socket.IO/CORS/Rate-Limit/Redis integration tests
  'server/src/services/roomManager.test.ts',
  'server/src/app.integration.test.ts',
  // Frontend core crypto, protocol, filesystem, sandboxed console & Redux store tests
  'src/crypto/e2ee.test.ts',
  'src/utils/protocol.test.ts',
  'src/utils/deviceIdentity.test.ts',
  'src/utils/commandEngine.test.ts',
  'src/store/store.test.ts',
  // Frontend Axios client + full Redux slices + React UI component tests
  'tests/frontend.production.test.tsx',
];

function runStep(title, cmd, cmdArgs) {
  console.log(`\n============================================================`);
  console.log(`  ${title}`);
  console.log(`============================================================`);
  const started = Date.now();
  const res = spawnSync(cmd, cmdArgs, {
    stdio: 'inherit',
    env: process.env,
  });
  const ms = Date.now() - started;
  if (res.status !== 0) {
    console.error(`\n[FAILED] ${title} (${ms}ms)`);
    process.exit(res.status || 1);
  }
  console.log(`[PASSED] ${title} (${ms}ms)`);
}

const totalStart = Date.now();

// 1. Run all unit & integration tests (Backend + Frontend)
runStep(
  'Backend + Frontend Unit & Integration Test Suite',
  'npx',
  ['--yes', 'tsx', '--test', ...UNIT_AND_INTEGRATION_FILES]
);

// 2. Production TypeScript & Build Verification (when --production or --all)
if (runProduction) {
  runStep('Frontend + Backend TypeScript Type Check', 'npm', ['run', 'lint']);
  runStep('Frontend Production Bundle (Vite)', 'npm', ['run', 'build']);
  runStep('Standalone Backend Production Bundle (esbuild)', 'npx', [
    'esbuild',
    'server/src/index.ts',
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--packages=external',
    '--outfile=server/dist/index.js',
  ]);
  // Clean up ephemeral server/dist bundle artifact after verifying build
  fs.rmSync(path.resolve('server/dist'), { recursive: true, force: true });
}

// 3. Real-Browser Two-Peer E2E Verification (when --e2e or --all)
if (runE2E) {
  runStep('Two-Peer Real Browser End-to-End Suite', 'node', ['tests/e2e.browser.mjs']);
}

const totalSec = ((Date.now() - totalStart) / 1000).toFixed(2);
console.log(`\n============================================================`);
console.log(`  ALL SHAREX TEST SUITES PASSED in ${totalSec}s`);
console.log(`============================================================\n`);
