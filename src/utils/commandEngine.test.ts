import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSharedFsFromFiles } from './deviceIdentity';
import {
  executeSandboxedCommand,
  resolveSandboxedPath,
  tokenizeCommand,
  type CommandRuntime,
} from './commandEngine';

function createMockRuntime(): CommandRuntime {
  const { index } = buildSharedFsFromFiles([
    {
      name: 'clip.mp4',
      size: 4_500_000,
      type: 'video/mp4',
      lastModified: 1700000000000,
      webkitRelativePath: 'Workspace/Videos/clip.mp4',
    },
    {
      name: 'readme.md',
      size: 120,
      type: 'text/markdown',
      lastModified: 1700000000000,
      webkitRelativePath: 'Workspace/readme.md',
    },
  ]);

  return {
    deviceName: 'MacBook Pro',
    deviceType: 'desktop',
    isHost: true,
    roomCode: 'AB2CD9',
    peers: [],
    peerLinks: {},
    fsIndex: index,
    canWriteFs: false,
    readTextFile: async () => '# Hello from SHAREX',
    triggerPullFile: async () => true,
  };
}

test('tokenizeCommand handles quoted filenames without shell expansion', () => {
  assert.deepEqual(tokenizeCommand('cat "my report.md"'), ['cat', 'my report.md']);
  assert.deepEqual(tokenizeCommand("find 'vacation clip.mp4'"), ['find', 'vacation clip.mp4']);
});

test('resolveSandboxedPath blocks directory traversal above shared root', () => {
  assert.equal(resolveSandboxedPath('Videos', '../../../../etc/passwd'), 'etc/passwd');
  assert.equal(resolveSandboxedPath('Videos', '..'), '');
  assert.equal(resolveSandboxedPath('', '../../..'), '');
});

test('sandboxed command engine runs ls, cd, find, cat, stat and rejects unrestricted shell commands', async () => {
  const rt = createMockRuntime();

  const lsRoot = await executeSandboxedCommand('ls', '', rt);
  assert.equal(lsRoot.ok, true);
  assert.match(lsRoot.output, /Videos\//);
  assert.match(lsRoot.output, /readme\.md/);

  const cdVideos = await executeSandboxedCommand('cd Videos', '', rt);
  assert.equal(cdVideos.ok, true);
  assert.equal(cdVideos.cwd, 'Videos');

  const lsVideos = await executeSandboxedCommand('dir', cdVideos.cwd, rt);
  assert.equal(lsVideos.ok, true);
  assert.match(lsVideos.output, /VIDEO/);
  assert.match(lsVideos.output, /clip\.mp4/);

  const catMd = await executeSandboxedCommand('cat /readme.md', cdVideos.cwd, rt);
  assert.equal(catMd.ok, true);
  assert.match(catMd.output, /Hello from SHAREX/);

  const catVideo = await executeSandboxedCommand('cat clip.mp4', cdVideos.cwd, rt);
  assert.equal(catVideo.ok, false);
  assert.match(catVideo.output, /pull clip\.mp4/);

  const blocked = await executeSandboxedCommand('cmd.exe /c dir', '', rt);
  assert.equal(blocked.ok, false);
  assert.match(blocked.output, /restricted/i);
});
