import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSharedFsFromFiles,
  getBreadcrumbSegments,
  getEntriesAtFolder,
  normalizeRelativeFsPath,
} from './deviceIdentity';

test('normalizeRelativeFsPath strips path traversal segments and normalizes slashes', () => {
  assert.equal(normalizeRelativeFsPath('../../etc/passwd'), 'etc/passwd');
  assert.equal(normalizeRelativeFsPath('Photos\\2026\\./beach.png'), 'Photos/2026/beach.png');
});

test('buildSharedFsFromFiles builds nested directory tree and supports folder navigation', () => {
  const { index, pathById } = buildSharedFsFromFiles([
    {
      name: 'readme.md',
      size: 420,
      type: 'text/markdown',
      lastModified: 1000,
      webkitRelativePath: 'ProjectAlpha/readme.md',
    },
    {
      name: 'hero.png',
      size: 20480,
      type: 'image/png',
      lastModified: 2000,
      webkitRelativePath: 'ProjectAlpha/assets/images/hero.png',
    },
  ]);

  assert.equal(index.rootName, 'ProjectAlpha');
  assert.equal(pathById.size, 2);

  // Root contains "assets" directory and "readme.md" file
  const rootChildren = getEntriesAtFolder(index.entries, '');
  assert.equal(rootChildren.length, 2);
  assert.equal(rootChildren[0].kind, 'directory');
  assert.equal(rootChildren[0].name, 'assets');
  assert.equal(rootChildren[1].kind, 'file');
  assert.equal(rootChildren[1].name, 'readme.md');

  // Inside assets/images contains hero.png
  const imageChildren = getEntriesAtFolder(index.entries, 'assets/images');
  assert.equal(imageChildren.length, 1);
  assert.equal(imageChildren[0].name, 'hero.png');

  // Breadcrumbs build cleanly
  const crumbs = getBreadcrumbSegments('assets/images');
  assert.deepEqual(crumbs, [
    { label: 'assets', path: 'assets' },
    { label: 'images', path: 'assets/images' },
  ]);
});
