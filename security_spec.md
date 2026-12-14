# SHAREX Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Every unspecified path in `/databases/{database}/documents` is denied for both reads and writes.
2. **Verified Admin & Ownership**: Only email-verified Google accounts (`request.auth.token.email_verified == true`) may read or write data. Admin access is strictly limited to verified admin accounts (`sagvekarsameer2025@gmail.com`, `sagvekarsameer03@gmail.com`, or an existing doc in `/admins/{uid}`).
3. **Device Identity Integrity**: A device document `/devices/{deviceId}` can only be created with `ownerUid == request.auth.uid`, `ownerEmail == request.auth.token.email`, `deviceId == path deviceId`, and `createdAt == request.time`.
4. **Master Gate on Catalog Subcollection**: A catalog item `/devices/{deviceId}/catalog/{itemId}` cannot be created, read, or updated unless `/devices/{deviceId}` exists and belongs to `request.auth.uid` (or caller is Admin).
5. **PII Isolation**: `/devices/{deviceId}` stores `ownerEmail`, so `get` and `list` are strictly restricted to `isAdmin()` or `resource.data.ownerUid == request.auth.uid`.
6. **Immutable Fields & Strict Timestamps**: `deviceId`, `ownerUid`, `ownerEmail`, and `createdAt` are immutable after creation. `updatedAt == request.time` on all updates.
7. **Vault Allowlist Isolation**: `/vaultAllowlist/{entryId}` is writable only by `isAdmin()`, and readable only by `isAdmin()` or the specific email-verified user whose email matches `resource.data.email`.

## 2. The Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Device List**: `GET /devices` with `auth = null`.
2. **Spoofed Unverified Admin Email**: `GET /devices` with `auth.token.email = 'sagvekarsameer2025@gmail.com'` and `email_verified = false`.
3. **Cross-User Device Read (PII Leak)**: Non-admin User B calling `GET /devices/dev_user_a`.
4. **Cross-User Device List Scrape**: Non-admin User B calling `LIST /devices` without matching `ownerUid`.
5. **Identity Spoofing on Create**: User B creating `/devices/dev_fake` with `ownerUid = 'user_a_uid'`.
6. **Shadow Field Injection on Create**: User A creating `/devices/dev_1` with extra key `isAdmin: true`.
7. **Ghost Field Shadow Update**: User A updating `/devices/dev_1` adding `role: 'admin'`.
8. **Value Poisoning on Allowed Key**: User A updating `/devices/dev_1` setting `deviceName` to a 500-char string or boolean.
9. **Immutable Field Tampering**: User A updating `/devices/dev_1` changing `ownerUid` or `createdAt`.
10. **Client Timestamp Forgery**: User A creating `/devices/dev_1` with a backdated `createdAt` not equal to `request.time`.
11. **Orphaned Catalog Item Write**: User A creating `/devices/nonexistent_dev/catalog/item_1` where parent device does not exist.
12. **Non-Admin Vault Allowlist Escalation**: Non-admin User B creating `/vaultAllowlist/user_b` to grant themselves Secret Chamber access.
13. **Cross-User Sync Profile Read/List**: User B calling `GET /users/user_a_uid` or `LIST /users` (must always deny).
14. **User Sync Profile Oversized Payload / Shadow Key**: User A writing `trustedDevicesJson` > 16384 chars or adding shadow key `accessToken` to `/users/user_a_uid`.
15. **User Sync Settings Schema Tampering**: User A writing non-boolean values or extra keys inside `/users/{uid}.settings`.

