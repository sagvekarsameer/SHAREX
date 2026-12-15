import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { fetchIceConfig } from '../api/httpClient';
import { generateLocalIdentity, type LocalIdentity } from '../crypto/e2ee';
import { emitWithAck, getSocket } from '../socket/socketClient';
import { useAppDispatch, useAppSelector } from '../store';
import {
  patchDirectMedia,
  removeRemoteSharedFs,
  resetRemoteFilesystemState,
  setActiveDirectPreviewKey,
  setLocalSharedFs as setLocalSharedFsAction,
  setRemoteSharedFs as setRemoteSharedFsAction,
  upsertDirectMedia,
  type DirectMediaEntry,
} from '../store/filesystemSlice';
import {
  removePeerLink,
  resetRoomSession,
  setHasTurnConfigured as setHasTurnConfiguredAction,
  setNearbyRooms as setNearbyRoomsAction,
  setPendingApprovalCode as setPendingApprovalCodeAction,
  setRoom as setRoomAction,
  setSelfPeerId as setSelfPeerIdAction,
  setSocketConnected as setSocketConnectedAction,
  setWakeLockActive as setWakeLockActiveAction,
  upsertPeerLink,
} from '../store/roomSlice';
import {
  SETTINGS_STORAGE_KEY,
  mergeSettings,
  setTrustedDevices as setTrustedDevicesAction,
} from '../store/settingsSlice';
import {
  addNote,
  clearAllNotes,
  clearAllTransfers,
  patchTransfer,
  upsertTransfer,
} from '../store/transfersSlice';
import type {
  CommandResult,
  EncryptedNote,
  NearbyRoomInfo,
  PeerInfo,
  PeerLinkState,
  RoomSnapshot,
  SharedFsEntry,
  SharedFsIndex,
  SharexSettings,
  TransferItem,
  TrustedDeviceRecord,
} from '../types/sharex';
import { executeSandboxedCommand } from '../utils/commandEngine';
import {
  buildSharedFsFromFiles,
  getOrCreatePersistentDeviceId,
  saveTrustedDevices,
} from '../utils/deviceIdentity';
import {
  detectDeviceType,
  getFileCategory,
  normalizeRoomCode,
  sanitizeFilename,
} from '../utils/protocol';
import { PeerManager } from '../webrtc/peerManager';
import { createClientLogger } from '../utils/logger';

const roomLog = createClientLogger('room');
const mediaLog = createClientLogger('media');

type LocalFileSource =
  | { kind: 'file'; file: File }
  | { kind: 'handle'; handle: FileSystemFileHandle };

async function indexDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  maxFiles = 500
): Promise<{
  index: SharedFsIndex;
  sources: Map<string, LocalFileSource>;
}> {
  const entries: SharedFsEntry[] = [];
  const sources = new Map<string, LocalFileSource>();
  let fileCount = 0;

  async function walk(handle: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    const iterable = handle as unknown as {
      entries: () => AsyncIterable<[string, FileSystemHandle]>;
    };
    for await (const [rawName, child] of iterable.entries()) {
      if (fileCount >= maxFiles) break;
      const cleanName = sanitizeFilename(rawName);
      const path = prefix ? `${prefix}/${cleanName}` : cleanName;

      if (child.kind === 'directory') {
        entries.push({
          id: `fsd_${entries.length}_${path.length}`,
          name: cleanName,
          path,
          kind: 'directory',
          size: 0,
          mimeType: 'inode/directory',
          lastModified: Date.now(),
        });
        await walk(child as FileSystemDirectoryHandle, path);
      } else if (child.kind === 'file') {
        const fileHandle = child as FileSystemFileHandle;
        try {
          const f = await fileHandle.getFile();
          const id = `fsf_${fileCount}_${path.length}`;
          entries.push({
            id,
            name: cleanName,
            path,
            kind: 'file',
            size: f.size,
            mimeType: f.type || 'application/octet-stream',
            lastModified: f.lastModified || Date.now(),
          });
          sources.set(id, { kind: 'handle', handle: fileHandle });
          fileCount += 1;
        } catch {
          // Skip unreadable OS-locked files cleanly
        }
      }
    }
  }

  await walk(dirHandle, '');

  return {
    index: {
      rootName: sanitizeFilename(dirHandle.name || 'Shared Folder'),
      updatedAt: Date.now(),
      writable: true,
      entries,
    },
    sources,
  };
}

export interface SharexContextValue {
  socketConnected: boolean;
  deviceId: string;
  identity: LocalIdentity | null;
  room: RoomSnapshot | null;
  selfPeerId: string | null;
  isHost: boolean;
  pendingApprovalCode: string | null;
  peerLinks: Record<string, PeerLinkState>;
  transfers: TransferItem[];
  notes: EncryptedNote[];
  nearbyRooms: NearbyRoomInfo[];
  trustedDevices: TrustedDeviceRecord[];
  localSharedFs: SharedFsIndex | null;
  remoteSharedFs: Record<string, SharedFsIndex | null>;
  directMediaCache: Record<string, DirectMediaEntry>;
  activeDirectPreviewKey: string | null;
  canWriteLocalFs: boolean;
  settings: SharexSettings;
  hasTurnConfigured: boolean;
  wakeLockActive: boolean;
  createRoom: (options?: {
    requireApproval?: boolean;
    discoverableOnNetwork?: boolean;
  }) => Promise<RoomSnapshot>;
  joinRoom: (params: {
    roomCode: string;
    joinToken?: string;
    expectedHostFingerprint?: string;
  }) => Promise<{ status: 'joined'; room: RoomSnapshot } | { status: 'pending'; roomCode: string }>;
  leaveRoom: () => Promise<void>;
  endRoom: () => Promise<void>;
  approvePendingPeer: (peerId: string, rememberDevice?: boolean) => Promise<void>;
  rejectPendingPeer: (peerId: string) => Promise<void>;
  revokeTrustedDevice: (deviceId: string) => Promise<void>;
  kickPeer: (peerId: string) => Promise<void>;
  disconnectAllPeers: () => Promise<void>;
  updateSettings: (patch: Partial<SharexSettings>) => Promise<void>;
  refreshNearbyRooms: () => Promise<void>;
  sendFiles: (files: File[], targetPeerIds: string[]) => Promise<void>;
  retryTransfer: (transferId: string) => Promise<void>;
  acceptTransfer: (transferId: string) => Promise<void>;
  declineTransfer: (transferId: string) => Promise<void>;
  pauseTransfer: (transferId: string) => void;
  resumeTransfer: (transferId: string) => void;
  cancelTransfer: (transferId: string) => void;
  sendNote: (text: string, targetPeerIds: string[]) => Promise<void>;
  mountLocalDirectory: () => Promise<boolean>;
  mountLocalFiles: (files: File[], rootName?: string) => Promise<void>;
  unmountLocalFs: () => Promise<void>;
  requestRemoteFile: (peerId: string, entryId: string, fileName: string) => Promise<void>;
  openDirectMedia: (target: 'local' | string, entry: SharedFsEntry) => Promise<void>;
  closeDirectMedia: () => void;
  saveBlobToMountedFolder: (blob: Blob, fileName: string) => Promise<boolean>;
  runConsoleCommand: (targetPeerId: string | 'local', command: string, cwd: string) => Promise<CommandResult>;
  getShareUrl: () => string;
}

const SharexContext = createContext<SharexContextValue | null>(null);

export function SharexProvider({ children }: { children: React.ReactNode }) {
  const dispatch = useAppDispatch();

  // Redux-backed domain state
  const socketConnected = useAppSelector((s) => s.room.socketConnected);
  const room = useAppSelector((s) => s.room.room);
  const selfPeerId = useAppSelector((s) => s.room.selfPeerId);
  const pendingApprovalCode = useAppSelector((s) => s.room.pendingApprovalCode);
  const peerLinks = useAppSelector((s) => s.room.peerLinks);
  const nearbyRooms = useAppSelector((s) => s.room.nearbyRooms);
  const hasTurnConfigured = useAppSelector((s) => s.room.hasTurnConfigured);
  const wakeLockActive = useAppSelector((s) => s.room.wakeLockActive);

  const transfers = useAppSelector((s) => s.transfers.items);
  const notes = useAppSelector((s) => s.transfers.notes);

  const localSharedFs = useAppSelector((s) => s.filesystem.localSharedFs);
  const remoteSharedFs = useAppSelector((s) => s.filesystem.remoteSharedFs);
  const directMediaCache = useAppSelector((s) => s.filesystem.directMediaCache);
  const activeDirectPreviewKey = useAppSelector((s) => s.filesystem.activeDirectPreviewKey);

  const settings = useAppSelector((s) => s.settings.settings);
  const trustedDevices = useAppSelector((s) => s.settings.trustedDevices);

  // Ephemeral crypto / hardware references kept local to provider
  const [deviceId] = useState<string>(() => getOrCreatePersistentDeviceId());
  const [identity, setIdentity] = useState<LocalIdentity | null>(null);
  const [canWriteLocalFs, setCanWriteLocalFs] = useState(false);
  const [iceServers, setIceServers] = useState<RTCIceServer[]>([
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]);

  const peerManagerRef = useRef<PeerManager | null>(null);
  const expectedHostFpRef = useRef<string | undefined>(undefined);
  const settingsRef = useRef(settings);
  const transfersRef = useRef(transfers);
  const trustedDevicesRef = useRef(trustedDevices);
  const localFsIndexRef = useRef<SharedFsIndex | null>(null);
  const localFsSourcesRef = useRef<Map<string, LocalFileSource>>(new Map());
  const localDirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const wakeLockSentinelRef = useRef<{ release: () => Promise<void> } | null>(null);
  const directMediaCacheRef = useRef(directMediaCache);

  const identityRef = useRef<LocalIdentity | null>(null);
  const identityPromiseRef = useRef<Promise<LocalIdentity> | null>(null);
  const roomRef = useRef(room);
  const selfPeerIdRef = useRef(selfPeerId);
  const peerLinksRef = useRef(peerLinks);

  settingsRef.current = settings;
  transfersRef.current = transfers;
  trustedDevicesRef.current = trustedDevices;
  localFsIndexRef.current = localSharedFs;
  directMediaCacheRef.current = directMediaCache;
  roomRef.current = room;
  selfPeerIdRef.current = selfPeerId;
  peerLinksRef.current = peerLinks;

  const isHost = Boolean(room && selfPeerId && room.hostId === selfPeerId);

  const ensureIdentityReady = useCallback(async (): Promise<LocalIdentity> => {
    if (identityRef.current) return identityRef.current;
    if (!identityPromiseRef.current) {
      identityPromiseRef.current = generateLocalIdentity()
        .then((id) => {
          identityRef.current = id;
          setIdentity(id);
          roomLog.info('Local ECDH identity ready', { fingerprintPrefix: id.fingerprint.slice(0, 8) });
          return id;
        })
        .catch((err) => {
          identityPromiseRef.current = null;
          roomLog.error('Failed to generate local crypto identity', {
            error: err instanceof Error ? err.message : 'Web Crypto unavailable',
          });
          throw err;
        });
    }
    return identityPromiseRef.current;
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    saveTrustedDevices(trustedDevices);
  }, [trustedDevices]);

  // Fetch ICE/TURN configuration through Axios API client
  useEffect(() => {
    let active = true;
    void ensureIdentityReady();
    void fetchIceConfig().then((data) => {
      if (!active || !data) return;
      setIceServers(data.iceServers);
      dispatch(setHasTurnConfiguredAction(data.hasTurnConfigured));
    });

    return () => {
      active = false;
    };
  }, [ensureIdentityReady, dispatch]);

  useEffect(() => {
    return () => {
      for (const tx of transfersRef.current) {
        if (tx.blobUrl) URL.revokeObjectURL(tx.blobUrl);
      }
      for (const entry of Object.values(directMediaCacheRef.current)) {
        if (entry.blobUrl) URL.revokeObjectURL(entry.blobUrl);
      }
      peerManagerRef.current?.destroy();
    };
  }, []);

  const hasActiveTransfers = useMemo(
    () => transfers.some((t) => t.status === 'transferring' || t.status === 'verifying'),
    [transfers]
  );

  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (hasActiveTransfers && nav.wakeLock && !wakeLockSentinelRef.current) {
      void nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLockSentinelRef.current = sentinel;
          dispatch(setWakeLockActiveAction(true));
        })
        .catch(() => {});
    } else if (!hasActiveTransfers && wakeLockSentinelRef.current) {
      void wakeLockSentinelRef.current
        .release()
        .catch(() => {})
        .finally(() => {
          wakeLockSentinelRef.current = null;
          dispatch(setWakeLockActiveAction(false));
        });
    }
  }, [hasActiveTransfers, dispatch]);

  const cleanupRoomState = useCallback(() => {
    peerManagerRef.current?.destroy();
    peerManagerRef.current = null;
    for (const tx of transfersRef.current) {
      if (tx.blobUrl) URL.revokeObjectURL(tx.blobUrl);
    }
    for (const entry of Object.values(directMediaCacheRef.current)) {
      if (entry.target !== 'local' && entry.blobUrl) {
        URL.revokeObjectURL(entry.blobUrl);
      }
    }
    dispatch(resetRoomSession());
    dispatch(clearAllTransfers());
    dispatch(clearAllNotes());
    dispatch(resetRemoteFilesystemState());
    expectedHostFpRef.current = undefined;
  }, [dispatch]);

  const ensurePeerManager = useCallback(
    (localPeerId: string, currentIdentity: LocalIdentity) => {
      if (peerManagerRef.current) return peerManagerRef.current;
      const socket = getSocket();
      const manager = new PeerManager({
        socket,
        localPeerId,
        identity: currentIdentity,
        iceServers,
        expectedHostFingerprint: expectedHostFpRef.current,
        callbacks: {
          onPeerLinkChange: (peerId, state) => {
            dispatch(upsertPeerLink({ peerId, link: state }));
          },
          onTransferUpsert: (item) => {
            dispatch(upsertTransfer(item));
            if (item.direction === 'incoming' && item.status === 'awaiting_approval') {
              toast.info(`${item.senderName} wants to send ${item.fileName}`);
            }
          },
          onTransferPatch: (transferId, patch) => {
            const existing = transfersRef.current.find((t) => t.id === transferId);
            if (existing) {
              if (patch.status === 'completed' && existing.status !== 'completed') {
                toast.success(
                  existing.direction === 'incoming'
                    ? `Received ${existing.fileName}`
                    : `Sent ${existing.fileName} to ${existing.receiverName}`
                );
              } else if (patch.status === 'failed' && existing.status !== 'failed') {
                toast.error(patch.errorMessage || `Transfer failed: ${existing.fileName}`);
              }
            }
            dispatch(patchTransfer({ id: transferId, patch }));
          },
          onNoteReceived: (note) => {
            dispatch(addNote(note));
            toast.success(`Encrypted note received from ${note.peerName}`);
          },
          onRemoteFsUpdated: (peerId, fsIndex) => {
            dispatch(setRemoteSharedFsAction({ peerId, index: fsIndex }));
            if (fsIndex) {
              toast.info(`Shared folder "${fsIndex.rootName}" is now browsable`);
            }
          },
          onDirectMediaProgress: (peerId, entryId, bytesLoaded, totalBytes) => {
            const cacheKey = `${peerId}:${entryId}`;
            const progress =
              totalBytes > 0 ? Math.min(99, Math.round((bytesLoaded / totalBytes) * 100)) : 0;
            dispatch(
              patchDirectMedia({
                cacheKey,
                patch: {
                  status: 'loading',
                  bytesLoaded,
                  progress,
                },
              })
            );
          },
          onDirectMediaReady: (peerId, entryId, blob, blobUrl) => {
            const cacheKey = `${peerId}:${entryId}`;
            const previous = directMediaCacheRef.current[cacheKey];
            if (previous?.blobUrl && previous.blobUrl !== blobUrl) {
              URL.revokeObjectURL(previous.blobUrl);
            }
            dispatch(
              patchDirectMedia({
                cacheKey,
                patch: {
                  status: 'ready',
                  progress: 100,
                  bytesLoaded: blob.size,
                  blob,
                  blobUrl,
                  errorMessage: undefined,
                },
              })
            );
          },
          onDirectMediaError: (peerId, entryId, message) => {
            const cacheKey = `${peerId}:${entryId}`;
            dispatch(
              patchDirectMedia({
                cacheKey,
                patch: {
                  status: 'error',
                  errorMessage: message,
                },
              })
            );
            toast.error(message);
          },
          getLocalFsIndex: () => localFsIndexRef.current,
          resolveLocalFsFile: async (entryId) => {
            const source = localFsSourcesRef.current.get(entryId);
            if (!source) return null;
            if (source.kind === 'file') return source.file;
            return source.handle.getFile();
          },
          onIncomingCommand: async (fromPeerId, command, cwd) => {
            if (!settingsRef.current.allowRemoteCommands) {
              return {
                ok: false,
                output: `Remote console access is disabled on ${settingsRef.current.deviceName}. Enable it in Settings or Console.`,
                cwd,
              };
            }
            const curRoom = roomRef.current;
            const myId = selfPeerIdRef.current;
            const remotePeers = curRoom ? curRoom.peers.filter((p) => p.id !== myId) : [];

            const refreshDirIndex = async (rootDir: FileSystemDirectoryHandle) => {
              const { index, sources } = await indexDirectoryHandle(rootDir);
              localFsSourcesRef.current = sources;
              localFsIndexRef.current = index;
              dispatch(setLocalSharedFsAction(index));
              await peerManagerRef.current?.broadcastSharedFsIndex(index);
            };

            const resolveSubDir = async (
              rootDir: FileSystemDirectoryHandle,
              relPath: string
            ): Promise<FileSystemDirectoryHandle> => {
              let cursor = rootDir;
              for (const seg of relPath.split('/').filter(Boolean)) {
                cursor = await cursor.getDirectoryHandle(seg, { create: false });
              }
              return cursor;
            };

            return executeSandboxedCommand(command, cwd, {
              deviceName: settingsRef.current.deviceName,
              deviceType: detectDeviceType(),
              isHost: Boolean(curRoom && myId && curRoom.hostId === myId),
              roomCode: curRoom?.code || null,
              peers: remotePeers,
              peerLinks: peerLinksRef.current,
              fsIndex: localFsIndexRef.current,
              canWriteFs: Boolean(localDirHandleRef.current),
              readTextFile: async (entryId, maxBytes) => {
                const source = localFsSourcesRef.current.get(entryId);
                if (!source) return null;
                const file = source.kind === 'file' ? source.file : await source.handle.getFile();
                return file.slice(0, maxBytes).text();
              },
              triggerPullFile: async (entryId) => {
                const source = localFsSourcesRef.current.get(entryId);
                if (!source || !peerManagerRef.current) return false;
                const file = source.kind === 'file' ? source.file : await source.handle.getFile();
                void peerManagerRef.current.sendFile(fromPeerId, file);
                return true;
              },
              createDirectory: async (parentPath, folderName) => {
                const rootDir = localDirHandleRef.current;
                if (!rootDir) return false;
                try {
                  const targetDir = await resolveSubDir(rootDir, parentPath);
                  await targetDir.getDirectoryHandle(folderName, { create: true });
                  await refreshDirIndex(rootDir);
                  return true;
                } catch {
                  return false;
                }
              },
              createTextFile: async (parentPath, fileName, content) => {
                const rootDir = localDirHandleRef.current;
                if (!rootDir) return false;
                try {
                  const targetDir = await resolveSubDir(rootDir, parentPath);
                  const fh = await targetDir.getFileHandle(fileName, { create: true });
                  const w = await fh.createWritable();
                  await w.write(content);
                  await w.close();
                  await refreshDirIndex(rootDir);
                  return true;
                } catch {
                  return false;
                }
              },
              sendClip: async (text) => {
                if (!peerManagerRef.current) return false;
                const sent = await peerManagerRef.current.sendEncryptedNote(fromPeerId, text);
                dispatch(addNote(sent));
                return true;
              },
            });
          },
          getAutoAccept: () => settingsRef.current.autoAcceptTransfers,
          getSelfDeviceName: () => settingsRef.current.deviceName,
        },
      });
      peerManagerRef.current = manager;
      return manager;
    },
    [iceServers, dispatch]
  );

  useEffect(() => {
    if (!room || !selfPeerId || !identity) return;
    const manager = ensurePeerManager(selfPeerId, identity);
    void manager.syncPeers(room.peers);
  }, [room, selfPeerId, identity, ensurePeerManager]);

  useEffect(() => {
    const socket = getSocket();

    const onConnect = () => dispatch(setSocketConnectedAction(true));
    const onDisconnect = () => dispatch(setSocketConnectedAction(false));

    const onRoomUpdated = ({ room: updatedRoom }: { room: RoomSnapshot }) => {
      dispatch(setRoomAction(updatedRoom));
    };

    const onPeerJoined = ({
      peer,
      autoApproved,
    }: {
      peer: PeerInfo;
      autoApproved?: boolean;
    }) => {
      roomLog.info('Peer joined room', {
        peerId: peer.id,
        deviceName: peer.deviceName,
        autoApproved: Boolean(autoApproved),
      });
      toast.success(
        autoApproved
          ? `${peer.deviceName} auto-connected (Trusted device)`
          : `${peer.deviceName} connected`
      );
    };

    const onPeerLeft = ({ peerId }: { peerId: string }) => {
      roomLog.info('Peer left room', { peerId });
      peerManagerRef.current?.removePeer(peerId);
      for (const entry of Object.values(directMediaCacheRef.current)) {
        if (entry.target === peerId && entry.blobUrl) {
          URL.revokeObjectURL(entry.blobUrl);
        }
      }
      dispatch(removePeerLink(peerId));
      dispatch(removeRemoteSharedFs(peerId));
    };

    const onApprovalRequested = ({
      pendingPeer,
      room: updatedRoom,
    }: {
      pendingPeer: { deviceName: string };
      room?: RoomSnapshot;
    }) => {
      roomLog.info('Approval requested by peer', { deviceName: pendingPeer.deviceName });
      if (updatedRoom) {
        dispatch(setRoomAction(updatedRoom));
      }
      toast.info(`${pendingPeer.deviceName} is requesting connection authorization`);
    };

    const onApproved = ({
      room: joinedRoom,
      selfPeerId: myId,
    }: {
      room: RoomSnapshot;
      selfPeerId: string;
    }) => {
      roomLog.info('Approved by host and entered room', {
        roomCode: joinedRoom.code,
        peerCount: joinedRoom.peers.length,
      });
      dispatch(setPendingApprovalCodeAction(null));
      dispatch(setSelfPeerIdAction(myId));
      dispatch(setRoomAction(joinedRoom));
      toast.success('Connection authorized — secure channel ready');
    };

    const onRejected = ({ message }: { message: string }) => {
      roomLog.warn('Join request declined by host', { message });
      dispatch(setPendingApprovalCodeAction(null));
      toast.error(message || 'Your connection request was declined.');
    };

    const onKicked = ({ message }: { message: string }) => {
      roomLog.warn('Disconnected from room by host', { message });
      cleanupRoomState();
      toast.error(message || 'You were disconnected by the host.');
    };

    const onEnded = ({ message }: { message: string }) => {
      roomLog.info('Session ended', { message });
      cleanupRoomState();
      toast.info(message || 'This session has ended.');
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:updated', onRoomUpdated);
    socket.on('room:peer-joined', onPeerJoined);
    socket.on('room:peer-left', onPeerLeft);
    socket.on('room:approval-requested', onApprovalRequested);
    socket.on('room:approved', onApproved);
    socket.on('room:rejected', onRejected);
    socket.on('room:kicked', onKicked);
    socket.on('room:ended', onEnded);

    if (socket.connected) dispatch(setSocketConnectedAction(true));

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:updated', onRoomUpdated);
      socket.off('room:peer-joined', onPeerJoined);
      socket.off('room:peer-left', onPeerLeft);
      socket.off('room:approval-requested', onApprovalRequested);
      socket.off('room:approved', onApproved);
      socket.off('room:rejected', onRejected);
      socket.off('room:kicked', onKicked);
      socket.off('room:ended', onEnded);
    };
  }, [cleanupRoomState, dispatch]);

  const createRoom = useCallback(
    async (options?: {
      requireApproval?: boolean;
      discoverableOnNetwork?: boolean;
    }): Promise<RoomSnapshot> => {
      const id = await ensureIdentityReady();
      const socket = getSocket();
      if (!socket.connected) {
        socket.connect();
      }

      cleanupRoomState();
      const res = await emitWithAck<{
        ok: boolean;
        room?: RoomSnapshot;
        selfPeerId?: string;
        message?: string;
      }>(socket, 'room:create', {
        deviceId,
        deviceName: settingsRef.current.deviceName,
        deviceType: detectDeviceType(),
        publicKeyJwk: id.publicKeyJwk,
        publicKeyFingerprint: id.fingerprint,
        requireApproval: options?.requireApproval ?? settingsRef.current.requireHostApproval,
        discoverableOnNetwork:
          options?.discoverableOnNetwork ?? settingsRef.current.discoverableOnNetwork,
        trustedDeviceIds: trustedDevicesRef.current.map((d) => d.deviceId),
      });

      if (!res.ok || !res.room || !res.selfPeerId) {
        roomLog.warn('Room creation failed', { message: res.message });
        throw new Error(res.message || 'Could not create transfer room.');
      }

      roomLog.info('Room created', { roomCode: res.room.code, selfPeerId: res.selfPeerId });
      dispatch(setSelfPeerIdAction(res.selfPeerId));
      dispatch(setRoomAction(res.room));
      return res.room;
    },
    [deviceId, ensureIdentityReady, cleanupRoomState, dispatch]
  );

  const joinRoom = useCallback(
    async (params: {
      roomCode: string;
      joinToken?: string;
      expectedHostFingerprint?: string;
    }): Promise<
      { status: 'joined'; room: RoomSnapshot } | { status: 'pending'; roomCode: string }
    > => {
      const id = await ensureIdentityReady();
      const socket = getSocket();
      if (!socket.connected) {
        socket.connect();
      }

      cleanupRoomState();
      expectedHostFpRef.current = params.expectedHostFingerprint;

      const cleanCode = normalizeRoomCode(params.roomCode);
      const res = await emitWithAck<{
        ok: boolean;
        status?: 'joined' | 'pending';
        autoApproved?: boolean;
        room?: RoomSnapshot;
        roomCode?: string;
        selfPeerId?: string;
        message?: string;
      }>(socket, 'room:join', {
        roomCode: cleanCode,
        deviceId,
        joinToken: params.joinToken,
        deviceName: settingsRef.current.deviceName,
        deviceType: detectDeviceType(),
        publicKeyJwk: id.publicKeyJwk,
        publicKeyFingerprint: id.fingerprint,
      });

      if (!res.ok) {
        roomLog.warn('Room join failed', { roomCode: cleanCode, message: res.message });
        throw new Error(res.message || 'Unable to join room.');
      }

      if (res.status === 'pending' && res.roomCode) {
        roomLog.info('Awaiting host approval to join room', { roomCode: res.roomCode });
        dispatch(setPendingApprovalCodeAction(res.roomCode));
        dispatch(setSelfPeerIdAction(res.selfPeerId || null));
        return { status: 'pending', roomCode: res.roomCode };
      }

      if (res.room && res.selfPeerId) {
        roomLog.info('Joined room', {
          roomCode: res.room.code,
          autoApproved: Boolean(res.autoApproved),
          peerCount: res.room.peers.length,
        });
        dispatch(setSelfPeerIdAction(res.selfPeerId));
        dispatch(setRoomAction(res.room));
        if (res.autoApproved) {
          toast.success('Recognized trusted device — connected automatically');
        }
        return { status: 'joined', room: res.room };
      }

      throw new Error('Unexpected join response from server.');
    },
    [deviceId, ensureIdentityReady, cleanupRoomState, dispatch]
  );

  const leaveRoom = useCallback(async () => {
    const socket = getSocket();
    await emitWithAck(socket, 'room:leave', {}).catch(() => {});
    cleanupRoomState();
  }, [cleanupRoomState]);

  const endRoom = useCallback(async () => {
    const socket = getSocket();
    await emitWithAck(socket, 'room:end', {}).catch(() => {});
    cleanupRoomState();
    toast.info('Session ended');
  }, [cleanupRoomState]);

  const approvePendingPeer = useCallback(
    async (peerId: string, rememberDevice = true) => {
      const res = await emitWithAck<{ ok: boolean; peer?: PeerInfo; message?: string }>(
        getSocket(),
        'room:approve',
        { peerId, rememberDevice }
      );
      if (!res.ok) {
        toast.error(res.message || 'Could not approve device.');
        return;
      }

      if (rememberDevice && res.peer) {
        const approvedPeer = res.peer;
        const filtered = trustedDevicesRef.current.filter(
          (d) => d.deviceId !== approvedPeer.deviceId
        );
        dispatch(
          setTrustedDevicesAction([
            {
              deviceId: approvedPeer.deviceId,
              deviceName: approvedPeer.deviceName,
              deviceType: approvedPeer.deviceType,
              trustedAt: Date.now(),
            },
            ...filtered,
          ])
        );
        toast.success(
          `${approvedPeer.deviceName} approved and remembered for direct future connections`
        );
      } else if (res.peer) {
        toast.success(`${res.peer.deviceName} approved for this session`);
      }
    },
    [dispatch]
  );

  const rejectPendingPeer = useCallback(async (peerId: string) => {
    const res = await emitWithAck<{ ok: boolean; message?: string }>(getSocket(), 'room:reject', {
      peerId,
    });
    if (!res.ok) toast.error(res.message || 'Could not decline device.');
  }, []);

  const revokeTrustedDevice = useCallback(
    async (targetDeviceId: string) => {
      const updated = trustedDevicesRef.current.filter((d) => d.deviceId !== targetDeviceId);
      dispatch(setTrustedDevicesAction(updated));
      if (isHost && room) {
        await emitWithAck(getSocket(), 'room:trusted-update', {
          trustedDeviceIds: updated.map((d) => d.deviceId),
        }).catch(() => {});
      }
      toast.info('Device trust removed — it will require approval on future connections');
    },
    [isHost, room, dispatch]
  );

  const kickPeer = useCallback(async (peerId: string) => {
    const res = await emitWithAck<{ ok: boolean; message?: string }>(getSocket(), 'room:kick', {
      peerId,
    });
    if (!res.ok) {
      toast.error(res.message || 'Could not disconnect device.');
    } else {
      toast.info('Device disconnected');
    }
  }, []);

  const disconnectAllPeers = useCallback(async () => {
    if (!room || !isHost) return;
    const remotePeers = room.peers.filter((p) => p.id !== selfPeerId);
    for (const p of remotePeers) {
      await emitWithAck(getSocket(), 'room:kick', { peerId: p.id }).catch(() => {});
    }
    toast.info('All connected devices were disconnected');
  }, [room, isHost, selfPeerId]);

  const updateSettings = useCallback(
    async (patch: Partial<SharexSettings>) => {
      dispatch(mergeSettings(patch));
      const socket = getSocket();

      if (patch.deviceName && room) {
        const res = await emitWithAck<{ ok: boolean; message?: string }>(socket, 'room:rename', {
          deviceName: patch.deviceName,
        }).catch(() => ({ ok: false, message: 'Failed to update device name.' }));
        if (res.ok) toast.success('Device name updated');
      }

      if (
        isHost &&
        room &&
        (typeof patch.requireHostApproval === 'boolean' ||
          typeof patch.discoverableOnNetwork === 'boolean')
      ) {
        await emitWithAck(socket, 'room:settings', {
          requireApproval: patch.requireHostApproval,
          discoverableOnNetwork: patch.discoverableOnNetwork,
        }).catch(() => {});
      }
    },
    [room, isHost, dispatch]
  );

  const refreshNearbyRooms = useCallback(async () => {
    const socket = getSocket();
    if (!socket.connected) return;
    const res = await emitWithAck<{ ok: boolean; rooms?: NearbyRoomInfo[] }>(
      socket,
      'nearby:discover',
      {}
    ).catch(() => ({ ok: false, rooms: [] }));
    if (res.ok && Array.isArray(res.rooms)) {
      dispatch(setNearbyRoomsAction(res.rooms));
    }
  }, [dispatch]);

  const sendFiles = useCallback(async (files: File[], targetPeerIds: string[]) => {
    const manager = peerManagerRef.current;
    if (!manager) {
      toast.error('Connect another device before sending files.');
      return;
    }
    if (targetPeerIds.length === 0) {
      toast.error('Select at least one connected device.');
      return;
    }
    const jobs: Promise<void>[] = [];
    for (const peerId of targetPeerIds) {
      for (const file of files) {
        jobs.push(
          manager.sendFile(peerId, file).catch((err) => {
            toast.error(err instanceof Error ? err.message : `Failed to send ${file.name}`);
          })
        );
      }
    }
    await Promise.allSettled(jobs);
  }, []);

  const retryTransfer = useCallback(async (transferId: string) => {
    const tx = transfersRef.current.find((t) => t.id === transferId);
    if (!tx || !tx.sourceFile || !peerManagerRef.current) {
      toast.error('Original file is no longer available to retry.');
      return;
    }
    await peerManagerRef.current.sendFile(tx.peerId, tx.sourceFile, tx.id);
  }, []);

  const acceptTransfer = useCallback(async (transferId: string) => {
    await peerManagerRef.current?.acceptIncomingTransfer(transferId);
  }, []);

  const declineTransfer = useCallback(async (transferId: string) => {
    await peerManagerRef.current?.declineIncomingTransfer(transferId);
  }, []);

  const pauseTransfer = useCallback((transferId: string) => {
    peerManagerRef.current?.pauseTransfer(transferId);
  }, []);

  const resumeTransfer = useCallback((transferId: string) => {
    peerManagerRef.current?.resumeTransfer(transferId);
  }, []);

  const cancelTransfer = useCallback((transferId: string) => {
    peerManagerRef.current?.cancelTransfer(transferId);
  }, []);

  const sendNote = useCallback(
    async (text: string, targetPeerIds: string[]) => {
      const manager = peerManagerRef.current;
      if (!manager || targetPeerIds.length === 0) {
        toast.error('Connect a device first to send an encrypted note.');
        return;
      }
      const trimmed = text.trim();
      if (!trimmed) return;
      for (const peerId of targetPeerIds) {
        const sent = await manager.sendEncryptedNote(peerId, trimmed);
        dispatch(addNote(sent));
      }
      toast.success('Encrypted note sent');
    },
    [dispatch]
  );

  // Two-Way Shared File System Operations
  const revokeLocalDirectMediaCache = useCallback(() => {
    for (const entry of Object.values(directMediaCacheRef.current)) {
      if (entry.target === 'local' && entry.blobUrl) {
        URL.revokeObjectURL(entry.blobUrl);
      }
    }
  }, []);

  const mountLocalDirectory = useCallback(async (): Promise<boolean> => {
    const win = window as Window & {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    };
    if (typeof win.showDirectoryPicker !== 'function') {
      return false;
    }

    try {
      let handle: FileSystemDirectoryHandle;
      let writable = true;
      try {
        handle = await win.showDirectoryPicker({ mode: 'readwrite' });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return true;
        handle = await win.showDirectoryPicker({ mode: 'read' });
        writable = false;
      }

      revokeLocalDirectMediaCache();
      const { index, sources } = await indexDirectoryHandle(handle);
      index.writable = writable;
      localDirHandleRef.current = writable ? handle : null;
      localFsSourcesRef.current = sources;
      localFsIndexRef.current = index;
      setCanWriteLocalFs(writable);
      dispatch(setLocalSharedFsAction(index));

      await peerManagerRef.current?.broadcastSharedFsIndex(index);
      mediaLog.info('Mounted local directory for sharing', {
        rootName: index.rootName,
        fileCount: sources.size,
        writable,
      });
      toast.success(`Sharing folder "${index.rootName}" (${sources.size} files)`);
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return true;
      mediaLog.warn('Local directory mount failed', {
        error: err instanceof Error ? err.message : 'Unknown error',
      });
      return false;
    }
  }, [dispatch, revokeLocalDirectMediaCache]);

  const mountLocalFiles = useCallback(
    async (files: File[], rootName?: string) => {
      if (files.length === 0) return;
      revokeLocalDirectMediaCache();
      const { index, pathById } = buildSharedFsFromFiles(files, rootName || 'Shared Folder');
      const sources = new Map<string, LocalFileSource>();
      for (const [entryId, fileIdx] of pathById.entries()) {
        const f = files[fileIdx];
        if (f) sources.set(entryId, { kind: 'file', file: f });
      }
      localDirHandleRef.current = null;
      localFsSourcesRef.current = sources;
      localFsIndexRef.current = index;
      setCanWriteLocalFs(false);
      dispatch(setLocalSharedFsAction(index));

      await peerManagerRef.current?.broadcastSharedFsIndex(index);
      mediaLog.info('Mounted local files for sharing', {
        rootName: index.rootName,
        fileCount: sources.size,
      });
      toast.success(
        `Shared "${index.rootName}" (${sources.size} ${sources.size === 1 ? 'file' : 'files'})`
      );
    },
    [dispatch, revokeLocalDirectMediaCache]
  );

  const unmountLocalFs = useCallback(async () => {
    revokeLocalDirectMediaCache();
    localDirHandleRef.current = null;
    localFsSourcesRef.current = new Map();
    localFsIndexRef.current = null;
    setCanWriteLocalFs(false);
    dispatch(setLocalSharedFsAction(null));
    await peerManagerRef.current?.broadcastSharedFsIndex(null);
    mediaLog.info('Unmounted local shared folder');
    toast.info('Local folder sharing stopped');
  }, [dispatch, revokeLocalDirectMediaCache]);

  const requestRemoteFile = useCallback(
    async (peerId: string, entryId: string, fileName: string) => {
      const manager = peerManagerRef.current;
      if (!manager) {
        toast.error('Device is not connected.');
        return;
      }
      try {
        await manager.requestRemoteFile(peerId, entryId);
        toast.info(`Pulling ${fileName}...`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to request file.');
      }
    },
    []
  );

  // Instant Direct Access Media Streaming (Watch videos & view images without pulling!)
  const openDirectMedia = useCallback(
    async (target: 'local' | string, entry: SharedFsEntry): Promise<void> => {
      if (entry.kind !== 'file') return;
      const cacheKey = `${target}:${entry.id}`;
      const category = getFileCategory(entry.mimeType, entry.name);
      const sourceLabel =
        target === 'local'
          ? settingsRef.current.deviceName
          : roomRef.current?.peers.find((p) => p.id === target)?.deviceName || 'Remote device';

      // Open the viewer immediately
      dispatch(setActiveDirectPreviewKey(cacheKey));

      const cached = directMediaCacheRef.current[cacheKey];
      if (cached && cached.status === 'ready' && cached.blobUrl) {
        mediaLog.info('Serving direct media from Redux cache', {
          fileName: entry.name,
          category,
          target,
        });
        return; // Instant 0ms playback from Redux memory cache!
      }
      if (cached && cached.status === 'loading') {
        return; // Already streaming in-flight
      }

      mediaLog.info('Opening direct media viewer', {
        fileName: entry.name,
        fileSize: entry.size,
        category,
        target,
      });

      if (target === 'local') {
        dispatch(
          upsertDirectMedia({
            cacheKey,
            target: 'local',
            entryId: entry.id,
            fileName: entry.name,
            fileSize: entry.size,
            fileType: entry.mimeType,
            category,
            sourceLabel,
            status: 'loading',
            progress: 10,
            bytesLoaded: 0,
          })
        );
        try {
          const source = localFsSourcesRef.current.get(entry.id);
          if (!source) {
            throw new Error('This file is no longer mounted in your shared folder.');
          }
          const file = source.kind === 'file' ? source.file : await source.handle.getFile();
          const blobUrl = URL.createObjectURL(file);
          dispatch(
            patchDirectMedia({
              cacheKey,
              patch: {
                status: 'ready',
                progress: 100,
                bytesLoaded: file.size,
                blob: file,
                blobUrl,
              },
            })
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Could not open local file.';
          mediaLog.warn('Local direct media open failed', { fileName: entry.name, message });
          dispatch(
            patchDirectMedia({
              cacheKey,
              patch: {
                status: 'error',
                errorMessage: message,
              },
            })
          );
        }
        return;
      }

      // Remote peer direct stream (silent encrypted P2P stream — skips Transfers queue)
      dispatch(
        upsertDirectMedia({
          cacheKey,
          target,
          entryId: entry.id,
          fileName: entry.name,
          fileSize: entry.size,
          fileType: entry.mimeType,
          category,
          sourceLabel,
          status: 'loading',
          progress: 0,
          bytesLoaded: 0,
        })
      );

      const manager = peerManagerRef.current;
      if (!manager) {
        mediaLog.warn('Direct media stream requested without active peer connection', {
          target,
          fileName: entry.name,
        });
        dispatch(
          patchDirectMedia({
            cacheKey,
            patch: {
              status: 'error',
              errorMessage: 'Peer connection is not active.',
            },
          })
        );
        return;
      }

      try {
        await manager.requestRemoteDirectPreview(target, entry.id);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to stream media from remote device.';
        mediaLog.warn('Remote direct media request failed', {
          target,
          fileName: entry.name,
          message,
        });
        dispatch(
          patchDirectMedia({
            cacheKey,
            patch: {
              status: 'error',
              errorMessage: message,
            },
          })
        );
        toast.error(message);
      }
    },
    [dispatch]
  );

  const closeDirectMedia = useCallback(() => {
    dispatch(setActiveDirectPreviewKey(null));
  }, [dispatch]);

  const saveBlobToMountedFolder = useCallback(
    async (blob: Blob, fileName: string): Promise<boolean> => {
      const dir = localDirHandleRef.current;
      if (!dir) return false;
      try {
        const safeName = sanitizeFilename(fileName);
        const fileHandle = await dir.getFileHandle(safeName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        const { index, sources } = await indexDirectoryHandle(dir);
        localFsSourcesRef.current = sources;
        localFsIndexRef.current = index;
        dispatch(setLocalSharedFsAction(index));
        await peerManagerRef.current?.broadcastSharedFsIndex(index);
        toast.success(`Saved ${safeName} directly into "${index.rootName}"`);
        return true;
      } catch {
        toast.error('Could not write directly to the mounted folder. Use Download instead.');
        return false;
      }
    },
    [dispatch]
  );

  const runConsoleCommand = useCallback(
    async (
      targetPeerId: string | 'local',
      command: string,
      cwd: string
    ): Promise<CommandResult> => {
      if (targetPeerId !== 'local') {
        const manager = peerManagerRef.current;
        if (!manager) {
          return { ok: false, output: 'No active peer connection.', cwd };
        }
        try {
          return await manager.executeRemoteCommand(targetPeerId, command, cwd);
        } catch (err) {
          return {
            ok: false,
            output: err instanceof Error ? err.message : 'Remote command failed.',
            cwd,
          };
        }
      }

      const curRoom = roomRef.current;
      const myId = selfPeerIdRef.current;
      const remotePeers = curRoom ? curRoom.peers.filter((p) => p.id !== myId) : [];

      const refreshDirIndex = async (rootDir: FileSystemDirectoryHandle) => {
        const { index, sources } = await indexDirectoryHandle(rootDir);
        localFsSourcesRef.current = sources;
        localFsIndexRef.current = index;
        dispatch(setLocalSharedFsAction(index));
        await peerManagerRef.current?.broadcastSharedFsIndex(index);
      };

      const resolveSubDir = async (
        rootDir: FileSystemDirectoryHandle,
        relPath: string
      ): Promise<FileSystemDirectoryHandle> => {
        let cursor = rootDir;
        for (const seg of relPath.split('/').filter(Boolean)) {
          cursor = await cursor.getDirectoryHandle(seg, { create: false });
        }
        return cursor;
      };

      return executeSandboxedCommand(command, cwd, {
        deviceName: settingsRef.current.deviceName,
        deviceType: detectDeviceType(),
        isHost: Boolean(curRoom && myId && curRoom.hostId === myId),
        roomCode: curRoom?.code || null,
        peers: remotePeers,
        peerLinks: peerLinksRef.current,
        fsIndex: localFsIndexRef.current,
        canWriteFs: Boolean(localDirHandleRef.current),
        readTextFile: async (entryId, maxBytes) => {
          const source = localFsSourcesRef.current.get(entryId);
          if (!source) return null;
          const file = source.kind === 'file' ? source.file : await source.handle.getFile();
          return file.slice(0, maxBytes).text();
        },
        createDirectory: async (parentPath, folderName) => {
          const rootDir = localDirHandleRef.current;
          if (!rootDir) return false;
          try {
            const targetDir = await resolveSubDir(rootDir, parentPath);
            await targetDir.getDirectoryHandle(folderName, { create: true });
            await refreshDirIndex(rootDir);
            return true;
          } catch {
            return false;
          }
        },
        createTextFile: async (parentPath, fileName, content) => {
          const rootDir = localDirHandleRef.current;
          if (!rootDir) return false;
          try {
            const targetDir = await resolveSubDir(rootDir, parentPath);
            const fh = await targetDir.getFileHandle(fileName, { create: true });
            const w = await fh.createWritable();
            await w.write(content);
            await w.close();
            await refreshDirIndex(rootDir);
            return true;
          } catch {
            return false;
          }
        },
        sendClip: async (text) => {
          const manager = peerManagerRef.current;
          const targets = remotePeers
            .filter((p) => {
              const link = peerLinksRef.current[p.id];
              return link && (link.status === 'connected' || link.status === 'relay');
            })
            .map((p) => p.id);
          if (!manager || targets.length === 0) return false;
          for (const pid of targets) {
            const sent = await manager.sendEncryptedNote(pid, text);
            dispatch(addNote(sent));
          }
          return true;
        },
      });
    },
    [dispatch]
  );

  const getShareUrl = useCallback(() => {
    if (!room) return window.location.origin;
    const hostPeer = room.peers.find((p) => p.id === room.hostId);
    const url = new URL(`/room/${room.code}`, window.location.origin);
    url.searchParams.set('t', room.joinToken);
    if (hostPeer?.publicKeyFingerprint) {
      url.hash = `fp=${hostPeer.publicKeyFingerprint}`;
    }
    return url.toString();
  }, [room]);

  const value: SharexContextValue = {
    socketConnected,
    deviceId,
    identity,
    room,
    selfPeerId,
    isHost,
    pendingApprovalCode,
    peerLinks,
    transfers,
    notes,
    nearbyRooms,
    trustedDevices,
    localSharedFs,
    remoteSharedFs,
    directMediaCache,
    activeDirectPreviewKey,
    canWriteLocalFs,
    settings,
    hasTurnConfigured,
    wakeLockActive,
    createRoom,
    joinRoom,
    leaveRoom,
    endRoom,
    approvePendingPeer,
    rejectPendingPeer,
    revokeTrustedDevice,
    kickPeer,
    disconnectAllPeers,
    updateSettings,
    refreshNearbyRooms,
    sendFiles,
    retryTransfer,
    acceptTransfer,
    declineTransfer,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    sendNote,
    mountLocalDirectory,
    mountLocalFiles,
    unmountLocalFs,
    requestRemoteFile,
    openDirectMedia,
    closeDirectMedia,
    saveBlobToMountedFolder,
    runConsoleCommand,
    getShareUrl,
  };

  return <SharexContext.Provider value={value}>{children}</SharexContext.Provider>;
}

export function useSharex(): SharexContextValue {
  const ctx = useContext(SharexContext);
  if (!ctx) throw new Error('useSharex must be used inside <SharexProvider>');
  return ctx;
}
