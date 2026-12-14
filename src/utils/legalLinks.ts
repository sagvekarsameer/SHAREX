import { PRIMARY_APP_ORIGIN } from './routeHistory';

export const PRIVACY_POLICY_PATH = '/privacy';
export const TERMS_OF_SERVICE_PATH = '/terms';
export const LEGAL_SUPPORT_EMAIL = 'sagvekarsameer2025@gmail.com';
export const LEGAL_EFFECTIVE_DATE = 'December 14, 2026';
export const CREATOR_NAME = 'Sameer';
export const CREATOR_WEBSITE_URL = 'https://www.samir.cc';
export const CREATOR_WEBSITE_LABEL = 'www.samir.cc';

export interface CanonicalLegalUrls {
  homeUrl: string;
  privacyPolicyUrl: string;
  termsOfServiceUrl: string;
}

export function getCanonicalLegalUrls(origin = PRIMARY_APP_ORIGIN): CanonicalLegalUrls {
  const cleanOrigin = origin.trim().replace(/\/+$/, '') || PRIMARY_APP_ORIGIN;
  return {
    homeUrl: cleanOrigin,
    privacyPolicyUrl: `${cleanOrigin}${PRIVACY_POLICY_PATH}`,
    termsOfServiceUrl: `${cleanOrigin}${TERMS_OF_SERVICE_PATH}`,
  };
}
