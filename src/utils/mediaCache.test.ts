import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryLruCache } from './mediaCache';

test('MemoryLruCache tracks hits, misses, TTL expiry, and byte-budget LRU eviction', () => {
  const evicted: string[] = [];
  const cache = new MemoryLruCache<string>({
    maxBytes: 100,
    maxEntries: 5,
    onEvict: (key) => evicted.push(key),
  });

  assert.equal(cache.get('missing', 1000), null);
  assert.equal(cache.misses, 1);

  cache.set('a', 'alpha', { bytes: 40, ttlMs: 5000, now: 1000 });
  cache.set('b', 'beta', { bytes: 40, ttlMs: 5000, now: 1000 });
  assert.equal(cache.get('a', 1500), 'alpha'); // refreshes 'a' as most recent
  assert.equal(cache.hits, 1);

  // Adding 'c' (40 bytes) exceeds 100 byte budget -> should evict 'b' (least recently used), keeping 'a' and 'c'
  cache.set('c', 'gamma', { bytes: 40, ttlMs: 5000, now: 1600 });
  assert.deepEqual(evicted, ['b']);
  assert.equal(cache.get('a', 2000), 'alpha');
  assert.equal(cache.get('c', 2000), 'gamma');

  // Expired entries return null and trigger eviction
  assert.equal(cache.get('a', 7000), null);
  assert.equal(evicted.includes('a'), true);
});
