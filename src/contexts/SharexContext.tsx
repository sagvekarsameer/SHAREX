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
import { generateLocalIdentity, type LocalIdentity } from '../crypto/e2ee';
import { emitWithAck, getApiUrl, getSocket } from '../socket/socketClient';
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
  loadTrustedDevices,
  saveTrustedDevices,
} from '../utils/deviceIdentity';
import {
  detectDeviceType,
  generateDefaultDeviceName,
  normalizeRoomCode,
  sanitizeFilename,
} from '../utils/protocol';
import { PeerManager } from '../webrtc/peerManager';

const SETTINGS_STORAGE_KEY = 'sharex:settings:v2';

type LocalFileSource =
  | { kind: 'file'; file: File }
  | { kind: 'handle'; handle: FileSystemFileHandle };

function loadInitialSettings(): SharexSettings {
  const fallback: SharexSettings = {
    deviceName: generateDefaultDeviceName(),
    autoAcceptTransfers: true,
    requireHostApproval: true, // Ask connection auth for new devices; already-trusted devices auto-connect!
    discoverableOnNetwork: true,
    allowRemoteCommands: true,
    showTechnicalDetails: false,
  };
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SharexSettings>;
    return {
      ...fallback,
      ...parsed,
      deviceName: (parsed.deviceName || fallback.deviceName).slice(0, 40),
    };
  } catch {
    return fallback;
  }
}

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
  canWriteLocalFs: boolean;
  settings: SharexSettings;
  hasTurnConfigured: boolean;
  wakeLockActive: boolean;
  createRoom: () => Promise<RoomSnapshot>;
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
  saveBlobToMountedFolder: (blob: Blob, fileName: string) => Promise<boolean>;
  runConsoleCommand: (targetPeerId: string | 'local', command: string, cwd: string) => Promise<CommandResult>;
  getShareUrl: () => string;
}

const SharexContext = createContext<SharexContextValue | null>(null);

export function SharexProvider({ children }: { children: React.ReactNode }) {
  const [deviceId] = useState<string>(() => getOrCreatePersistentDeviceId());
  const [socketConnected, setSocketConnected] = useState(false);
  const [identity, setIdentity] = useState<LocalIdentity | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [selfPeerId, setSelfPeerId] = useState<string | null>(null);
  const [pendingApprovalCode, setPendingApprovalCode] = useState<string | null>(null);
  const [peerLinks, setPeerLinks] = useState<Record<string, PeerLinkState>>({});
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [notes, setNotes] = useState<EncryptedNote[]>([]);
  const [nearbyRooms, setNearbyRooms] = useState<NearbyRoomInfo[]>([]);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceRecord[]>(loadTrustedDevices);
  const [localSharedFs, setLocalSharedFs] = useState<SharedFsIndex | null>(null);
  const [remoteSharedFs, setRemoteSharedFs] = useState<Record<string, SharedFsIndex | null>>({});
  const [canWriteLocalFs, setCanWriteLocalFs] = useState(false);
  const [settings, setSettings] = useState<SharexSettings>(loadInitialSettings);
  const [iceServers, setIceServers] = useState<RTCIceServer[]>([
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]);
  const [hasTurnConfigured, setHasTurnConfigured] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const peerManagerRef = useRef<PeerManager | null>(null);
  const expectedHostFpRef = useRef<string | undefined>(undefined);
  const settingsRef = useRef(settings);
  const transfersRef = useRef(transfers);
  const trustedDevicesRef = useRef(trustedDevices);
  const localFsIndexRef = useRef<SharedFsIndex | null>(null);
  const localFsSourcesRef = useRef<Map<string, LocalFileSource>>(new Map());
  const localDirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const wakeLockSentinelRef = useRef<{ release: () => Promise<void> } | null>(null);

  const identityRef = useRef<LocalIdentity | null>(null);
  const identityPromiseRef = useRef<Promise<LocalIdentity> | null>(null);
  const roomRef = useRef(room);
  const selfPeerIdRef = useRef(selfPeerId);
  const peerLinksRef = useRef(peerLinks);

  settingsRef.current = settings;
  transfersRef.current = transfers;
  trustedDevicesRef.current = trustedDevices;
  localFsIndexRef.current = localSharedFs;
  roomRef.current = room;
  selfPeerIdRef.current = selfPeerId;
  peerLinksRef.current = peerLinks;

  const isHost = Boolean(room && selfPeerId && room.hostId === selfPeerId);

  const ensureIdentityReady = useCallback(async (): Promise<LocalIdentity> => {
    if (identityRef.current) return identityRef.current;
    if (!identityPromiseRef.current) {
      identityPromiseRef.current = generateLocalIdentity().then((id) => {
        identityRef.current = id;
        setIdentity(id);
        return id;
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

  useEffect(() => {
    let active = true;
    void ensureIdentityReady();
    void fetch(getApiUrl('/api/ice-config'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (Array.isArray(data.iceServers)) setIceServers(data.iceServers);
        setHasTurnConfigured(Boolean(data.hasTurnConfigured));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [ensureIdentityReady]);

  useEffect(() => {
    return () => {
      for (const tx of transfersRef.current) {
        if (tx.blobUrl) URL.revokeObjectURL(tx.blobUrl);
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
          setWakeLockActive(true);
        })
        .catch(() => {});
    } else if (!hasActiveTransfers && wakeLockSentinelRef.current) {
      void wakeLockSentinelRef.current
        .release()
        .catch(() => {})
        .finally(() => {
          wakeLockSentinelRef.current = null;
          setWakeLockActive(false);
        });
    }
  }, [hasActiveTransfers]);

  const cleanupRoomState = useCallback(() => {
    peerManagerRef.current?.destroy();
    peerManagerRef.current = null;
    for (const tx of transfersRef.current) {
      if (tx.blobUrl) URL.revokeObjectURL(tx.blobUrl);
    }
    setRoom(null);
    setSelfPeerId(null);
    setPendingApprovalCode(null);
    setPeerLinks({});
    setTransfers([]);
    setNotes([]);
    setRemoteSharedFs({});
    expectedHostFpRef.current = undefined;
  }, []);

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
            setPeerLinks((prev) => ({ ...prev, [peerId]: state }));
          },
          onTransferUpsert: (item) => {
            setTransfers((prev) => {
              const exists = prev.some((t) => t.id === item.id);
              if (exists) {
                return prev.map((t) => (t.id === item.id ? { ...t, ...item } : t));
              }
              return [item, ...prev];
            });
            if (item.direction === 'incoming' && item.status === 'awaiting_approval') {
              toast.info(`${item.senderName} wants to send ${item.fileName}`);
            }
          },
          onTransferPatch: (transferId, patch) => {
            setTransfers((prev) =>
              prev.map((t) => {
                if (t.id !== transferId) return t;
                const updated = { ...t, ...patch };
                if (patch.status === 'completed' && t.status !== 'completed') {
                  toast.success(
                    t.direction === 'incoming'
                      ? `Received ${t.fileName}`
                      : `Sent ${t.fileName} to ${t.receiverName}`
                  );
                } else if (patch.status === 'failed' && t.status !== 'failed') {
                  toast.error(patch.errorMessage || `Transfer failed: ${t.fileName}`);
                }
                return updated;
              })
            );
          },
          onNoteReceived: (note) => {
            setNotes((prev) => [note, ...prev]);
            toast.success(`Encrypted note received from ${note.peerName}`);
          },
          onRemoteFsUpdated: (peerId, fsIndex) => {
            setRemoteSharedFs((prev) => ({ ...prev, [peerId]: fsIndex }));
            if (fsIndex) {
              toast.info(`Shared folder "${fsIndex.rootName}" is now browsable`);
            }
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
              setLocalSharedFs(index);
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
                setNotes((prev) => [sent, ...prev]);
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
    [iceServers]
  );

  useEffect(() => {
    if (!room || !selfPeerId || !identity) return;
    const manager = ensurePeerManager(selfPeerId, identity);
    void manager.syncPeers(room.peers);
  }, [room, selfPeerId, identity, ensurePeerManager]);

  useEffect(() => {
    const socket = getSocket();

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);

    const onRoomUpdated = ({ room: updatedRoom }: { room: RoomSnapshot }) => {
      setRoom(updatedRoom);
    };

    const onPeerJoined = ({
      peer,
      autoApproved,
    }: {
      peer: PeerInfo;
      autoApproved?: boolean;
    }) => {
      toast.success(
        autoApproved
          ? `${peer.deviceName} auto-connected (Trusted device)`
          : `${peer.deviceName} connected`
      );
    };

    const onPeerLeft = ({ peerId }: { peerId: string }) => {
      peerManagerRef.current?.removePeer(peerId);
      setPeerLinks((prev) => {
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      setRemoteSharedFs((prev) => {
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
    };

    const onApprovalRequested = ({
      pendingPeer,
      room: updatedRoom,
    }: {
      pendingPeer: { deviceName: string };
      room?: RoomSnapshot;
    }) => {
      if (updatedRoom) {
        setRoom(updatedRoom);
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
      setPendingApprovalCode(null);
      setSelfPeerId(myId);
      setRoom(joinedRoom);
      toast.success('Connection authorized — secure channel ready');
    };

    const onRejected = ({ message }: { message: string }) => {
      setPendingApprovalCode(null);
      toast.error(message || 'Your connection request was declined.');
    };

    const onKicked = ({ message }: { message: string }) => {
      cleanupRoomState();
      toast.error(message || 'You were disconnected by the host.');
    };

    const onEnded = ({ message }: { message: string }) => {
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

    if (socket.connected) setSocketConnected(true);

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
  }, [cleanupRoomState]);

  const createRoom = useCallback(async (): Promise<RoomSnapshot> => {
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
      requireApproval: settingsRef.current.requireHostApproval,
      discoverableOnNetwork: settingsRef.current.discoverableOnNetwork,
      trustedDeviceIds: trustedDevicesRef.current.map((d) => d.deviceId),
    });

    if (!res.ok || !res.room || !res.selfPeerId) {
      throw new Error(res.message || 'Could not create transfer room.');
    }

    setSelfPeerId(res.selfPeerId);
    setRoom(res.room);
    return res.room;
  }, [deviceId, ensureIdentityReady, cleanupRoomState]);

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
        throw new Error(res.message || 'Unable to join room.');
      }

      if (res.status === 'pending' && res.roomCode) {
        setPendingApprovalCode(res.roomCode);
        setSelfPeerId(res.selfPeerId || null);
        return { status: 'pending', roomCode: res.roomCode };
      }

      if (res.room && res.selfPeerId) {
        setSelfPeerId(res.selfPeerId);
        setRoom(res.room);
        if (res.autoApproved) {
          toast.success('Recognized trusted device — connected automatically');
        }
        return { status: 'joined', room: res.room };
      }

      throw new Error('Unexpected join response from server.');
    },
    [deviceId, ensureIdentityReady, cleanupRoomState]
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

  const approvePendingPeer = useCallback(async (peerId: string, rememberDevice = true) => {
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
      setTrustedDevices((prev) => {
        const filtered = prev.filter((d) => d.deviceId !== approvedPeer.deviceId);
        return [
          {
            deviceId: approvedPeer.deviceId,
            deviceName: approvedPeer.deviceName,
            deviceType: approvedPeer.deviceType,
            trustedAt: Date.now(),
          },
          ...filtered,
        ];
      });
      toast.success(`${approvedPeer.deviceName} approved and remembered for direct future connections`);
    } else if (res.peer) {
      toast.success(`${res.peer.deviceName} approved for this session`);
    }
  }, []);

  const rejectPendingPeer = useCallback(async (peerId: string) => {
    const res = await emitWithAck<{ ok: boolean; message?: string }>(getSocket(), 'room:reject', {
      peerId,
    });
    if (!res.ok) toast.error(res.message || 'Could not decline device.');
  }, []);

  const revokeTrustedDevice = useCallback(
    async (targetDeviceId: string) => {
      const updated = trustedDevicesRef.current.filter((d) => d.deviceId !== targetDeviceId);
      setTrustedDevices(updated);
      if (isHost && room) {
        await emitWithAck(getSocket(), 'room:trusted-update', {
          trustedDeviceIds: updated.map((d) => d.deviceId),
        }).catch(() => {});
      }
      toast.info('Device trust removed — it will require approval on future connections');
    },
    [isHost, room]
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
      setSettings((prev) => ({ ...prev, ...patch }));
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
    [room, isHost]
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
      setNearbyRooms(res.rooms);
    }
  }, []);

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

  const sendNote = useCallback(async (text: string, targetPeerIds: string[]) => {
    const manager = peerManagerRef.current;
    if (!manager || targetPeerIds.length === 0) {
      toast.error('Connect a device first to send an encrypted note.');
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    for (const peerId of targetPeerIds) {
      const sent = await manager.sendEncryptedNote(peerId, trimmed);
      setNotes((prev) => [sent, ...prev]);
    }
    toast.success('Encrypted note sent');
  }, []);

  // Two-Way Shared File System Operations
  const mountLocalDirectory = useCallback(async (): Promise<boolean> => {
    const win = window as Window & {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    };
    if (typeof win.showDirectoryPicker !== 'function') {
      return false; // Caller triggers universal folder/file input fallback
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

      const { index, sources } = await indexDirectoryHandle(handle);
      index.writable = writable;
      localDirHandleRef.current = writable ? handle : null;
      localFsSourcesRef.current = sources;
      localFsIndexRef.current = index;
      setCanWriteLocalFs(writable);
      setLocalSharedFs(index);

      await peerManagerRef.current?.broadcastSharedFsIndex(index);
      toast.success(`Sharing folder "${index.rootName}" (${sources.size} files)`);
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return true;
      return false;
    }
  }, []);

  const mountLocalFiles = useCallback(async (files: File[], rootName?: string) => {
    if (files.length === 0) return;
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
    setLocalSharedFs(index);

    await peerManagerRef.current?.broadcastSharedFsIndex(index);
    toast.success(`Shared "${index.rootName}" (${sources.size} ${sources.size === 1 ? 'file' : 'files'})`);
  }, []);

  const unmountLocalFs = useCallback(async () => {
    localDirHandleRef.current = null;
    localFsSourcesRef.current = new Map();
    localFsIndexRef.current = null;
    setCanWriteLocalFs(false);
    setLocalSharedFs(null);
    await peerManagerRef.current?.broadcastSharedFsIndex(null);
    toast.info('Local folder sharing stopped');
  }, []);

  const requestRemoteFile = useCallback(
    async (peerId: string, entryId: string, fileName: string) => {
      const manager = peerManagerRef.current;
      if (!manager) {
        toast.error('Device is not connected.');
        return;
      }
      try {
        await manager.requestRemoteFile(peerId, entryId);
        toast.info(`Requesting ${fileName}...`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to request file.');
      }
    },
    []
  );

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
        // Refresh shared folder index so remote peers also see the newly saved file
        const { index, sources } = await indexDirectoryHandle(dir);
        localFsSourcesRef.current = sources;
        localFsIndexRef.current = index;
        setLocalSharedFs(index);
        await peerManagerRef.current?.broadcastSharedFsIndex(index);
        toast.success(`Saved ${safeName} directly into "${index.rootName}"`);
        return true;
      } catch {
        toast.error('Could not write directly to the mounted folder. Use Download instead.');
        return false;
      }
    },
    []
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
        setLocalSharedFs(index);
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
            setNotes((prev) => [sent, ...prev]);
          }
          return true;
        },
      });
    },
    []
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
