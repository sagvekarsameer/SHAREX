import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATOR_NAME,
  CREATOR_WEBSITE_LABEL,
  CREATOR_WEBSITE_URL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_SUPPORT_EMAIL,
  PRIVACY_POLICY_PATH,
  TERMS_OF_SERVICE_PATH,
  getCanonicalLegalUrls,
} from './legalLinks';

test('getCanonicalLegalUrls returns verified sharex.in legal URLs by default', () => {
  const urls = getCanonicalLegalUrls();
  assert.equal(urls.homeUrl, 'https://www.sharex.in');
  assert.equal(urls.privacyPolicyUrl, 'https://www.sharex.in/privacy');
  assert.equal(urls.termsOfServiceUrl, 'https://www.sharex.in/terms');
});

test('getCanonicalLegalUrls normalizes trailing slashes on custom origins', () => {
  const urls = getCanonicalLegalUrls('https://www.sharex.in///');
  assert.equal(urls.privacyPolicyUrl, `https://www.sharex.in${PRIVACY_POLICY_PATH}`);
  assert.equal(urls.termsOfServiceUrl, `https://www.sharex.in${TERMS_OF_SERVICE_PATH}`);
  assert.ok(LEGAL_SUPPORT_EMAIL.includes('@'));
  assert.ok(LEGAL_EFFECTIVE_DATE.length > 0);
  assert.equal(CREATOR_NAME, 'Sameer');
  assert.equal(CREATOR_WEBSITE_URL, 'https://www.samir.cc');
  assert.equal(CREATOR_WEBSITE_LABEL, 'www.samir.cc');
});
