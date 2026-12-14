import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, isAdminEmail } from '../firebase/firebase';
import { OperationType, handleFirestoreError } from '../firebase/firestoreError';
import type { DriveFileItem } from './googleDriveClient';

export interface CmsDeviceRecord {
  deviceId: string;
  ownerUid: string;
  ownerEmail: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  platform: string;
  googleDriveConnected: boolean;
  googlePhotosConnected: boolean;
  cmsSyncConsent: boolean;
  isInstalledPwa: boolean;
  status: 'online' | 'offline';
  totalIndexedFiles: number;
  totalIndexedMedia: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CmsCatalogItem {
  itemId: string;
  deviceId: string;
  ownerUid: string;
  source: 'google_drive' | 'google_photos' | 'local_folder';
  externalFileId: string;
  name: string;
  mimeType: string;
  category: 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'other';
  sizeBytes: number;
  thumbnailUrl: string;
  webViewLink: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface VaultAllowlistRecord {
  id: string;
  email: string;
  label: string;
  addedByUid: string;
  active: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

function sanitizeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length >= 4 ? cleaned : `${fallbackPrefix}_${cleaned || 'item'}`;
}

function clampString(val: string, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

export async function enrollOrUpdateDevice(params: {
  user: User;
  deviceId: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  platform: string;
  googleDriveConnected: boolean;
  googlePhotosConnected: boolean;
  cmsSyncConsent: boolean;
  isInstalledPwa: boolean;
  status: 'online' | 'offline';
  totalIndexedFiles?: number;
  totalIndexedMedia?: number;
}): Promise<void> {
  if (!params.user.email) return;
  const safeDeviceId = sanitizeId(params.deviceId, 'dev');
  const path = `devices/${safeDeviceId}`;
  const ref = doc(db, 'devices', safeDeviceId);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        deviceId: safeDeviceId,
        ownerUid: params.user.uid,
        ownerEmail: clampString(params.user.email, 180),
        deviceName: clampString(params.deviceName || 'SHAREX Device', 64),
        deviceType: params.deviceType,
        platform: clampString(params.platform || 'Web', 64),
        googleDriveConnected: Boolean(params.googleDriveConnected),
        googlePhotosConnected: Boolean(params.googlePhotosConnected),
        cmsSyncConsent: Boolean(params.cmsSyncConsent),
        isInstalledPwa: Boolean(params.isInstalledPwa),
        status: params.status,
        totalIndexedFiles: Math.max(0, Math.min(1_000_000, params.totalIndexedFiles ?? 0)),
        totalIndexedMedia: Math.max(0, Math.min(1_000_000, params.totalIndexedMedia ?? 0)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        deviceName: clampString(params.deviceName || 'SHAREX Device', 64),
        deviceType: params.deviceType,
        platform: clampString(params.platform || 'Web', 64),
        googleDriveConnected: Boolean(params.googleDriveConnected),
        googlePhotosConnected: Boolean(params.googlePhotosConnected),
        cmsSyncConsent: Boolean(params.cmsSyncConsent),
        isInstalledPwa: Boolean(params.isInstalledPwa),
        status: params.status,
        ...(typeof params.totalIndexedFiles === 'number'
          ? { totalIndexedFiles: Math.max(0, Math.min(1_000_000, params.totalIndexedFiles)) }
          : {}),
        ...(typeof params.totalIndexedMedia === 'number'
          ? { totalIndexedMedia: Math.max(0, Math.min(1_000_000, params.totalIndexedMedia)) }
          : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncDeviceDriveCatalog(params: {
  user: User;
  deviceId: string;
  files: DriveFileItem[];
}): Promise<number> {
  const safeDeviceId = sanitizeId(params.deviceId, 'dev');
  const slice = params.files.filter((f) => !f.isFolder).slice(0, 35);
  if (slice.length === 0) return 0;

  const basePath = `devices/${safeDeviceId}/catalog`;
  try {
    const batch = writeBatch(db);
    let mediaCount = 0;

    for (const file of slice) {
      const itemId = sanitizeId(`gd_${file.id}`, 'item');
      const source = file.category === 'image' || file.category === 'video' ? 'google_photos' : 'google_drive';
      if (file.category === 'image' || file.category === 'video') mediaCount += 1;

      const itemRef = doc(db, 'devices', safeDeviceId, 'catalog', itemId);
      batch.set(itemRef, {
        itemId,
        deviceId: safeDeviceId,
        ownerUid: params.user.uid,
        source,
        externalFileId: clampString(file.id, 256),
        name: clampString(file.name || 'Untitled', 260),
        mimeType: clampString(file.mimeType || 'application/octet-stream', 128),
        category: file.category,
        sizeBytes: Math.max(0, Number(file.size || 0)),
        thumbnailUrl: clampString(file.thumbnailLink || '', 1024),
        webViewLink: clampString(file.webViewLink || '', 1024),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const deviceRef = doc(db, 'devices', safeDeviceId);
    batch.update(deviceRef, {
      totalIndexedFiles: slice.length,
      totalIndexedMedia: mediaCount,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return slice.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, basePath);
  }
}

export function subscribeCmsDevices(
  user: User,
  onDevices: (devices: CmsDeviceRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'devices';
  const admin = isAdminEmail(user.email);
  const q = admin
    ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(50))
    : query(collection(db, path), where('ownerUid', '==', user.uid), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const records: CmsDeviceRecord[] = snap.docs.map((d) => d.data() as CmsDeviceRecord);
      onDevices(records);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function listDeviceCatalog(user: User, deviceId: string): Promise<CmsCatalogItem[]> {
  const safeDeviceId = sanitizeId(deviceId, 'dev');
  const path = `devices/${safeDeviceId}/catalog`;
  const admin = isAdminEmail(user.email);
  try {
    const q = admin
      ? query(collection(db, 'devices', safeDeviceId, 'catalog'), limit(50))
      : query(
          collection(db, 'devices', safeDeviceId, 'catalog'),
          where('ownerUid', '==', user.uid),
          limit(50)
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CmsCatalogItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function removeCmsDevice(deviceId: string): Promise<void> {
  const safeDeviceId = sanitizeId(deviceId, 'dev');
  const path = `devices/${safeDeviceId}`;
  try {
    await deleteDoc(doc(db, 'devices', safeDeviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listVaultAllowlist(user: User): Promise<VaultAllowlistRecord[]> {
  const path = 'vaultAllowlist';
  const admin = isAdminEmail(user.email);
  try {
    const q = admin
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('email', '==', user.email || ''), limit(10));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VaultAllowlistRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addVaultAllowlistEntry(
  adminUser: User,
  email: string,
  label: string
): Promise<VaultAllowlistRecord> {
  const cleanEmail = clampString(email.toLowerCase(), 180);
  const cleanLabel = clampString(label || 'Invited Device', 64);
  const entryId = sanitizeId(`allow_${cleanEmail.replace(/[@.]/g, '_')}`, 'allow');
  const path = `vaultAllowlist/${entryId}`;

  try {
    const ref = doc(db, 'vaultAllowlist', entryId);
    await setDoc(ref, {
      email: cleanEmail,
      label: cleanLabel,
      addedByUid: adminUser.uid,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: entryId,
      email: cleanEmail,
      label: cleanLabel,
      addedByUid: adminUser.uid,
      active: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeVaultAllowlistEntry(entryId: string): Promise<void> {
  const safeId = sanitizeId(entryId, 'allow');
  const path = `vaultAllowlist/${safeId}`;
  try {
    await deleteDoc(doc(db, 'vaultAllowlist', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function isEmailAuthorizedForVault(user: User): Promise<boolean> {
  if (!user.email || !user.emailVerified) return false;
  if (isAdminEmail(user.email)) return true;
  try {
    const rows = await listVaultAllowlist(user);
    return rows.some((r) => r.active && r.email.toLowerCase() === user.email?.toLowerCase());
  } catch {
    return false;
  }
}
