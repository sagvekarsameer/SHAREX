import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase/firebase';
import { OperationType, handleFirestoreError } from '../firebase/firestoreError';
import {
  type CloudSyncSnapshot,
  type SyncedBehavioralSettings,
  type SyncedTransferSummary,
  parseRecentTransfersJson,
  parseTrustedDevicesJson,
  serializeBoundedJsonArray,
} from '../utils/userCloudSync';
import type { TrustedDeviceRecord } from '../types/sharex';

const USERS_COLLECTION = 'users';

function parseCloudDocData(data: Record<string, unknown>): CloudSyncSnapshot | null {
  const s = data.settings as Partial<SyncedBehavioralSettings> | undefined;
  if (!s || typeof s !== 'object') return null;
  const clientUpdatedAt =
    typeof data.clientUpdatedAt === 'number' && Number.isFinite(data.clientUpdatedAt)
      ? data.clientUpdatedAt
      : 0;

  return {
    settings: {
      autoAcceptTransfers: Boolean(s.autoAcceptTransfers),
      requireHostApproval: Boolean(s.requireHostApproval),
      discoverableOnNetwork: Boolean(s.discoverableOnNetwork),
      allowRemoteCommands: Boolean(s.allowRemoteCommands),
      showTechnicalDetails: Boolean(s.showTechnicalDetails),
    },
    trustedDevices: parseTrustedDevicesJson(data.trustedDevicesJson),
    recentTransfers: parseRecentTransfersJson(data.recentTransfersJson),
    clientUpdatedAt,
  };
}

export async function loadUserSyncProfile(uid: string): Promise<CloudSyncSnapshot | null> {
  const path = `${USERS_COLLECTION}/${uid}`;
  try {
    const snap = await getDoc(doc(db, USERS_COLLECTION, uid));
    if (!snap.exists()) return null;
    return parseCloudDocData(snap.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserSyncProfile(params: {
  user: User;
  settings: SyncedBehavioralSettings;
  trustedDevices: TrustedDeviceRecord[];
  recentTransfers: SyncedTransferSummary[];
  clientUpdatedAt: number;
}): Promise<void> {
  const { user, settings, trustedDevices, recentTransfers, clientUpdatedAt } = params;
  if (!user.email) return;

  const ref = doc(db, USERS_COLLECTION, user.uid);
  const path = `${USERS_COLLECTION}/${user.uid}`;

  const cleanSettings: SyncedBehavioralSettings = {
    autoAcceptTransfers: Boolean(settings.autoAcceptTransfers),
    requireHostApproval: Boolean(settings.requireHostApproval),
    discoverableOnNetwork: Boolean(settings.discoverableOnNetwork),
    allowRemoteCommands: Boolean(settings.allowRemoteCommands),
    showTechnicalDetails: Boolean(settings.showTechnicalDetails),
  };

  const displayName = (user.displayName || user.email.split('@')[0] || 'SHAREX User').slice(0, 100);
  const photoURL = (user.photoURL || '').slice(0, 1024);
  const trustedDevicesJson = serializeBoundedJsonArray(trustedDevices.slice(0, 50));
  const recentTransfersJson = serializeBoundedJsonArray(recentTransfers.slice(0, 30));

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        displayName,
        photoURL,
        settings: cleanSettings,
        trustedDevicesJson,
        recentTransfersJson,
        clientUpdatedAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: user.uid,
        email: user.email,
        displayName,
        photoURL,
        settings: cleanSettings,
        trustedDevicesJson,
        recentTransfersJson,
        clientUpdatedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeUserSyncProfile(
  uid: string,
  onUpdate: (snapshot: CloudSyncSnapshot | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ref = doc(db, USERS_COLLECTION, uid);
  const path = `${USERS_COLLECTION}/${uid}`;
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(parseCloudDocData(snap.data() as Record<string, unknown>));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
