import test from 'node:test';
import assert from 'node:assert/strict';
import { VaultAuthService } from './vaultAuth';

test('VaultAuthService supports one-time first-run claim and rejects second claim', () => {
  const vault = new VaultAuthService({ envPasscode: '' });
  assert.equal(vault.getStatus('client-1').configured, false);
  assert.equal(vault.getStatus('client-1').source, 'unconfigured');

  const shortClaim = vault.claimPasscode('123');
  assert.equal(shortClaim.ok, false);

  const firstClaim = vault.claimPasscode('my-secret-chamber-42');
  assert.equal(firstClaim.ok, true);
  if (firstClaim.ok) {
    assert.equal(vault.verifyToken(firstClaim.token).valid, true);
  }

  const secondClaim = vault.claimPasscode('another-passcode');
  assert.equal(secondClaim.ok, false);
  assert.equal(vault.getStatus('client-1').source, 'claimed');
});

test('VaultAuthService enforces env passcode override and brute-force lockout', () => {
  const vault = new VaultAuthService({
    envPasscode: 'env-master-key-99',
    maxFailedAttempts: 3,
    lockoutWindowMs: 60_000,
  });

  assert.equal(vault.getStatus('net-a').configured, true);
  assert.equal(vault.getStatus('net-a').source, 'env');

  assert.equal(vault.unlock('wrong1', 'net-a').ok, false);
  assert.equal(vault.unlock('wrong2', 'net-a').ok, false);
  const third = vault.unlock('wrong3', 'net-a');
  assert.equal(third.ok, false);
  if (!third.ok) {
    assert.equal(third.code, 'LOCKED_OUT');
  }

  // Even the right passcode is blocked while locked out
  const blocked = vault.unlock('env-master-key-99', 'net-a');
  assert.equal(blocked.ok, false);

  // Another client can still unlock with the valid passcode
  const valid = vault.unlock('env-master-key-99', 'net-b');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(vault.verifyToken(valid.token).valid, true);
    vault.revokeToken(valid.token);
    assert.equal(vault.verifyToken(valid.token).valid, false);
  }
});
