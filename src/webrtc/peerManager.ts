import type { Socket } from 'socket.io-client';
import {
  base64ToBytes,
  bytesToBase64,
  computeBufferSha256,
  decryptChunk,
  decryptNoteText,
  deriveTransferAesKey,
  encryptChunk,
  encryptNoteText,
  establishPeerCryptoSession,
  randomBytes,
  type LocalIdentity,
  type PeerCryptoSession,
} from '../crypto/e2ee';
import type {
  CommandResult,
  EncryptedNote,
  PeerInfo,
  PeerLinkState,
  SharedFsIndex,
  TransferItem,
} from '../types/sharex';
import {
  CHUNK_SIZE_BYTES,
  OPFS_THRESHOLD_BYTES,
  getFileCategory,
  packBinaryChunk,
  sanitizeFilename,
  unpackBinaryChunk,
} from '../utils/protocol';
import { createClientLogger } from '../utils/logger';

const rtcLog = createClientLogger('webrtc');
const txLog = createClientLogger('transfer');
const RELAY_ACK_TIMEOUT_MS = 15_000;

type ControlMessage =
  | {
      type: 'transfer-offer';
      transferId: string;
      fileName: string;
      fileSize: number;
      fileType: string;
      totalChunks: number;
      saltBase64: string;
      purpose?: 'transfer' | 'direct-preview';
      previewEntryId?: string;
    }
  | { type: 'transfer-accept'; transferId: string }
  | { type: 'transfer-decline'; transferId: string; reason?: string }
  | { type: 'transfer-ack'; transferId: string; ackedChunks: number; ackedBytes: number }
  | { type: 'transfer-pause'; transferId: string }
  | { type: 'transfer-resume'; transferId: string }
  | { type: 'transfer-cancel'; transferId: string }
  | { type: 'transfer-complete'; transferId: string; sha256?: string }
  | { type: 'transfer-error'; transferId: string; message: string }
  | {
      type: 'note';
      noteId: string;
      saltBase64: string;
      ivBase64: string;
      ciphertextBase64: string;
      createdAt: number;
    }
  | {
      type: 'fs-index';
      msgId: string;
      saltBase64: string;
      ivBase64: string;
      ciphertextBase64: string;
    }
  | {
      type: 'fs-unmounted';
    }
  | {
      type: 'fs-pull-request';
      entryId: string;
      purpose?: 'transfer' | 'direct-preview';
    }
  | {
      type: 'cmd-exec';
      reqId: string;
      saltBase64: string;
      ivBase64: string;
      ciphertextBase64: string;
    }
  | {
      type: 'cmd-result';
      reqId: string;
      saltBase64: string;
      ivBase64: string;
      ciphertextBase64: string;
    };

interface PeerConnectionBundle {
  peer: PeerInfo;
  pc: RTCPeerConnection | null;
  dc: RTCDataChannel | null;
  pendingIce: RTCIceCandidateInit[];
  crypto: PeerCryptoSession | null;
  linkState: PeerLinkState;
  relayFallbackTimer?: number;
}

interface OutgoingTransferJob {
  transferId: string;
  peerId: string;
  file: File;
  aesKey: CryptoKey;
  totalChunks: number;
  purpose: 'transfer' | 'direct-preview';
  previewEntryId?: string;
  paused: boolean;
  cancelled: boolean;
  accepted: boolean;
  resumeResolver: (() => void) | null;
  acceptResolver: ((accepted: boolean) => void) | null;
  speedSamples: Array<{ t: number; bytes: number }>;
}

interface IncomingTransferJob {
  transferId: string;
  peerId: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  totalChunks: number;
  purpose: 'transfer' | 'direct-preview';
  previewEntryId?: string;
  aesKey: CryptoKey;
  chunksReceived: number;
  bytesReceived: number;
  paused: boolean;
  cancelled: boolean;
  accepted: boolean;
  memoryChunks: Uint8Array[];
  opfsWriter: FileSystemWritableFileStream | null;
  opfsFileHandle: FileSystemFileHandle | null;
  opfsFileName: string | null;
  expectedChunkIndex: number;
  writeChain: Promise<void>;
  speedSamples: Array<{ t: number; bytes: number }>;
}

export interface PeerManagerCallbacks {
  onPeerLinkChange: (peerId: string, state: PeerLinkState) => void;
  onTransferUpsert: (item: TransferItem) => void;
  onTransferPatch: (transferId: string, patch: Partial<TransferItem>) => void;
  onNoteReceived: (note: EncryptedNote) => void;
  onRemoteFsUpdated: (peerId: string, fsIndex: SharedFsIndex | null) => void;
  getLocalFsIndex: () => SharedFsIndex | null;
  resolveLocalFsFile: (entryId: string) => Promise<File | null>;
  onIncomingCommand: (peerId: string, command: string, cwd: string) => Promise<CommandResult>;
  onDirectMediaProgress?: (peerId: string, entryId: string, bytesLoaded: number, totalBytes: number) => void;
  onDirectMediaReady?: (peerId: string, entryId: string, blob: Blob, blobUrl: string) => void;
  onDirectMediaError?: (peerId: string, entryId: string, message: string) => void;
  getAutoAccept: () => boolean;
  getSelfDeviceName: () => string;
}

const BUFFER_HIGH_WATERMARK = 4 * 1024 * 1024; // 4 MB high-speed WebRTC pipeline window
const BUFFER_LOW_THRESHOLD = 1 * 1024 * 1024;  // 1 MB resume threshold keeps SCTP pipe saturated
const ENCRYPT_PIPELINE_BATCH = 4;              // 4-chunk parallel AES-GCM pipeline

function computeRollingSpeed(
  samples: Array<{ t: number; bytes: number }>,
  currentBytes: number,
  now = Date.now()
): number {
  samples.push({ t: now, bytes: currentBytes });
  const cutoff = now - 1600;
  while (samples.length > 2 && samples[0].t < cutoff) {
    samples.shift();
  }
  if (samples.length < 2) return 0;
  const dtSec = (samples[samples.length - 1].t - samples[0].t) / 1000;
  if (dtSec <= 0.05) return 0;
  const dBytes = samples[samples.length - 1].bytes - samples[0].bytes;
  return Math.max(0, dBytes / dtSec);
}

export class PeerManager {
  private readonly socket: Socket;
  private readonly localPeerId: string;
  private readonly identity: LocalIdentity;
  private readonly iceServers: RTCIceServer[];
  private readonly expectedHostFingerprint?: string;
  private readonly callbacks: PeerManagerCallbacks;

  private readonly peers = new Map<string, PeerConnectionBundle>();
  private readonly outgoingJobs = new Map<string, OutgoingTransferJob>();
  private readonly incomingJobs = new Map<string, IncomingTransferJob>();
  private readonly pendingCommands = new Map<
    string,
    { peerId: string; resolve: (res: CommandResult) => void; reject: (err: Error) => void; timer: number }
  >();
  private destroyed = false;

  constructor(params: {
    socket: Socket;
    localPeerId: string;
    identity: LocalIdentity;
    iceServers: RTCIceServer[];
    expectedHostFingerprint?: string;
    callbacks: PeerManagerCallbacks;
  }) {
    this.socket = params.socket;
    this.localPeerId = params.localPeerId;
    this.identity = params.identity;
    this.iceServers = params.iceServers;
    this.expectedHostFingerprint = params.expectedHostFingerprint;
    this.callbacks = params.callbacks;

    this.socket.on('signal:offer', this.handleSignalOffer);
    this.socket.on('signal:answer', this.handleSignalAnswer);
    this.socket.on('signal:ice', this.handleSignalIce);
    this.socket.on('relay:ciphertext', this.handleRelayCiphertext);
  }

  async syncPeers(roomPeers: PeerInfo[]): Promise<void> {
    if (this.destroyed) return;
    const remoteIds = new Set<string>();

    for (const peer of roomPeers) {
      if (peer.id === this.localPeerId) continue;
      remoteIds.add(peer.id);

      const existing = this.peers.get(peer.id);
      if (existing) {
        existing.peer = peer;
      } else {
        await this.connectToPeer(peer);
      }
    }

    for (const peerId of Array.from(this.peers.keys())) {
      if (!remoteIds.has(peerId)) {
        this.removePeer(peerId);
      }
    }
  }

  private async connectToPeer(peer: PeerInfo): Promise<void> {
    const bundle: PeerConnectionBundle = {
      peer,
      pc: null,
      dc: null,
      pendingIce: [],
      crypto: null,
      linkState: {
        peerId: peer.id,
        status: 'connecting',
        transport: 'none',
        encryptionReady: false,
        safetyCode: null,
        fingerprintVerified: null,
        iceConnectionState: 'new',
      },
    };
    this.peers.set(peer.id, bundle);
    this.emitLink(bundle);

    // 1. Perform genuine ECDH P-256 key agreement immediately
    try {
      const cryptoSession = await establishPeerCryptoSession(this.identity, peer.publicKeyJwk);
      bundle.crypto = cryptoSession;
      bundle.linkState.encryptionReady = true;
      bundle.linkState.safetyCode = cryptoSession.safetyCode;

      if (peer.isHost && this.expectedHostFingerprint) {
        bundle.linkState.fingerprintVerified =
          cryptoSession.remoteFingerprint.toLowerCase() ===
          this.expectedHostFingerprint.toLowerCase();
      }
      rtcLog.info('ECDH P-256 session established', {
        peerId: peer.id,
        deviceName: peer.deviceName,
        safetyCode: cryptoSession.safetyCode,
        fingerprintVerified: bundle.linkState.fingerprintVerified,
      });
      this.emitLink(bundle);
    } catch (err) {
      rtcLog.error('Failed to establish ECDH session', {
        peerId: peer.id,
        error: err instanceof Error ? err.message : 'Unknown crypto error',
      });
      bundle.linkState.status = 'failed';
      this.emitLink(bundle);
      return;
    }

    // 2. Establish WebRTC RTCPeerConnection
    if (typeof RTCPeerConnection === 'undefined') {
      this.activateEncryptedRelay(bundle);
      return;
    }

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    bundle.pc = pc;

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.socket.emit('signal:ice', {
          targetPeerId: peer.id,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.oniceconnectionstatechange = () => {
      bundle.linkState.iceConnectionState = pc.iceConnectionState;
      rtcLog.info('ICE connection state changed', {
        peerId: peer.id,
        state: pc.iceConnectionState,
      });
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        void this.inspectSelectedCandidate(bundle);
      } else if (pc.iceConnectionState === 'disconnected') {
        if (bundle.linkState.transport === 'p2p') {
          bundle.linkState.status = 'reconnecting';
          this.emitLink(bundle);
        }
      } else if (pc.iceConnectionState === 'failed') {
        rtcLog.warn('Direct WebRTC ICE failed; switching to encrypted relay', { peerId: peer.id });
        this.activateEncryptedRelay(bundle);
      }
      this.emitLink(bundle);
    };

    pc.ondatachannel = (event) => {
      this.attachDataChannel(bundle, event.channel);
    };

    // Deterministic initiator avoids SDP offer glare
    const isInitiator = this.localPeerId < peer.id;
    if (isInitiator) {
      const dc = pc.createDataChannel('sharex-data', { ordered: true });
      this.attachDataChannel(bundle, dc);

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.socket.emit('signal:offer', {
          targetPeerId: peer.id,
          sdp: { type: offer.type, sdp: offer.sdp },
        });
      } catch {
        this.activateEncryptedRelay(bundle);
      }
    }

    // Fallback to strictly end-to-end encrypted relay if direct P2P ICE doesn't open within 5.5s
    bundle.relayFallbackTimer = window.setTimeout(() => {
      if (
        !this.destroyed &&
        this.peers.has(peer.id) &&
        bundle.linkState.transport === 'none' &&
        bundle.crypto
      ) {
        this.activateEncryptedRelay(bundle);
      }
    }, 5500);
  }

  private async inspectSelectedCandidate(bundle: PeerConnectionBundle): Promise<void> {
    if (!bundle.pc) return;
    try {
      const stats = await bundle.pc.getStats();
      stats.forEach((report) => {
        if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          const local = stats.get(report.localCandidateId);
          if (local && typeof local.candidateType === 'string') {
            bundle.linkState.iceCandidateType = local.candidateType;
          }
        }
      });
      this.emitLink(bundle);
    } catch {
      // Optional diagnostics only
    }
  }

  private activateEncryptedRelay(bundle: PeerConnectionBundle): void {
    if (!bundle.crypto) return;
    if (bundle.relayFallbackTimer) {
      window.clearTimeout(bundle.relayFallbackTimer);
      bundle.relayFallbackTimer = undefined;
    }
    if (bundle.linkState.transport === 'p2p') return;
    if (bundle.linkState.transport !== 'relay') {
      rtcLog.info('Encrypted relay transport active', { peerId: bundle.peer.id });
    }
    bundle.linkState.transport = 'relay';
    bundle.linkState.status = 'relay';
    this.emitLink(bundle);
    const localFs = this.callbacks.getLocalFsIndex();
    if (localFs) {
      void this.sendSharedFsIndexToPeer(bundle.peer.id, localFs).catch(() => {});
    }
  }

  private attachDataChannel(bundle: PeerConnectionBundle, dc: RTCDataChannel): void {
    bundle.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD;

    dc.onopen = () => {
      if (bundle.relayFallbackTimer) {
        window.clearTimeout(bundle.relayFallbackTimer);
        bundle.relayFallbackTimer = undefined;
      }
      bundle.linkState.transport = 'p2p';
      bundle.linkState.status = 'connected';
      rtcLog.info('Direct P2P DataChannel opened', {
        peerId: bundle.peer.id,
        deviceName: bundle.peer.deviceName,
      });
      this.emitLink(bundle);
      const localFs = this.callbacks.getLocalFsIndex();
      if (localFs) {
        void this.sendSharedFsIndexToPeer(bundle.peer.id, localFs).catch(() => {});
      }
    };

    dc.onclose = () => {
      if (this.peers.has(bundle.peer.id) && !this.destroyed) {
        rtcLog.info('Direct P2P DataChannel closed; falling back to encrypted relay', {
          peerId: bundle.peer.id,
        });
        this.activateEncryptedRelay(bundle);
      }
    };

    dc.onmessage = (event) => {
      if (typeof event.data === 'string') {
        this.handleControlString(bundle.peer.id, event.data);
      } else if (event.data instanceof ArrayBuffer) {
        this.handleEncryptedChunkFrame(bundle.peer.id, event.data);
      } else if (event.data instanceof Blob) {
        void event.data.arrayBuffer().then((buf) => {
          this.handleEncryptedChunkFrame(bundle.peer.id, buf);
        });
      }
    };
  }

  private handleSignalOffer = async (payload: {
    fromPeerId: string;
    sdp: RTCSessionDescriptionInit;
  }) => {
    const bundle = this.peers.get(payload.fromPeerId);
    if (!bundle || !bundle.pc) return;
    try {
      await bundle.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      for (const candidate of bundle.pendingIce) {
        await bundle.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
      bundle.pendingIce = [];

      const answer = await bundle.pc.createAnswer();
      await bundle.pc.setLocalDescription(answer);
      this.socket.emit('signal:answer', {
        targetPeerId: payload.fromPeerId,
        sdp: { type: answer.type, sdp: answer.sdp },
      });
    } catch {
      this.activateEncryptedRelay(bundle);
    }
  };

  private handleSignalAnswer = async (payload: {
    fromPeerId: string;
    sdp: RTCSessionDescriptionInit;
  }) => {
    const bundle = this.peers.get(payload.fromPeerId);
    if (!bundle || !bundle.pc) return;
    try {
      await bundle.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      for (const candidate of bundle.pendingIce) {
        await bundle.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
      bundle.pendingIce = [];
    } catch {
      this.activateEncryptedRelay(bundle);
    }
  };

  private handleSignalIce = async (payload: {
    fromPeerId: string;
    candidate: RTCIceCandidateInit;
  }) => {
    const bundle = this.peers.get(payload.fromPeerId);
    if (!bundle || !bundle.pc) return;
    if (!bundle.pc.remoteDescription) {
      bundle.pendingIce.push(payload.candidate);
      return;
    }
    await bundle.pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
  };

  private handleRelayCiphertext = (payload: {
    fromPeerId: string;
    kind: 'control' | 'chunk';
    data: string | ArrayBuffer | Uint8Array;
  }) => {
    const bundle = this.peers.get(payload.fromPeerId);
    if (!bundle) return;
    if (bundle.linkState.transport === 'none') {
      this.activateEncryptedRelay(bundle);
    }
    if (payload.kind === 'control' && typeof payload.data === 'string') {
      this.handleControlString(payload.fromPeerId, payload.data);
    } else if (payload.kind === 'chunk') {
      let buffer: ArrayBuffer;
      if (typeof payload.data === 'string') {
        const bytes = base64ToBytes(payload.data);
        buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      } else if (payload.data instanceof ArrayBuffer) {
        buffer = payload.data;
      } else {
        buffer = payload.data.buffer.slice(
          payload.data.byteOffset,
          payload.data.byteOffset + payload.data.byteLength
        ) as ArrayBuffer;
      }
      this.handleEncryptedChunkFrame(payload.fromPeerId, buffer);
    }
  };

  private async sendControl(peerId: string, msg: ControlMessage): Promise<void> {
    const bundle = this.peers.get(peerId);
    if (!bundle) throw new Error('Target device is disconnected.');
    const serialized = JSON.stringify(msg);

    if (bundle.dc && bundle.dc.readyState === 'open') {
      bundle.dc.send(serialized);
      return;
    }

    if (bundle.linkState.transport === 'relay') {
      if (!this.socket.connected) {
        throw new Error('Signaling relay is disconnected. Reconnecting...');
      }
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(new Error('Encrypted relay timed out waiting for acknowledgment.'));
        }, RELAY_ACK_TIMEOUT_MS);
        this.socket.emit(
          'relay:ciphertext',
          { targetPeerId: peerId, kind: 'control', data: serialized },
          (ack?: { ok?: boolean }) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            if (ack?.ok === false) reject(new Error('Relay delivery failed.'));
            else resolve();
          }
        );
      });
      return;
    }

    throw new Error('Secure link is still connecting. Please try again in a moment.');
  }

  private async sendEncryptedFrame(peerId: string, frame: ArrayBuffer): Promise<void> {
    const bundle = this.peers.get(peerId);
    if (!bundle) throw new Error('Target device disconnected during transfer.');

    if (bundle.dc && bundle.dc.readyState === 'open') {
      // Event-driven DataChannel backpressure using bufferedAmountLowThreshold
      if (bundle.dc.bufferedAmount > BUFFER_HIGH_WATERMARK) {
        await new Promise<void>((resolve, reject) => {
          const dc = bundle.dc!;
          const onLow = () => {
            dc.removeEventListener('bufferedamountlow', onLow);
            dc.removeEventListener('close', onClose);
            resolve();
          };
          const onClose = () => {
            dc.removeEventListener('bufferedamountlow', onLow);
            dc.removeEventListener('close', onClose);
            reject(new Error('Direct channel closed while transferring.'));
          };
          dc.addEventListener('bufferedamountlow', onLow);
          dc.addEventListener('close', onClose);
        });
      }
      bundle.dc.send(frame);
      return;
    }

    if (bundle.linkState.transport === 'relay') {
      if (!this.socket.connected) {
        throw new Error('Signaling relay disconnected during transfer.');
      }
      const b64 = bytesToBase64(new Uint8Array(frame));
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(new Error('Encrypted relay chunk delivery timed out.'));
        }, RELAY_ACK_TIMEOUT_MS);
        this.socket.emit(
          'relay:ciphertext',
          { targetPeerId: peerId, kind: 'chunk', data: b64 },
          (ack?: { ok?: boolean }) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            if (ack?.ok === false) reject(new Error('Encrypted relay interrupted.'));
            else resolve();
          }
        );
      });
      return;
    }

    throw new Error('Connection lost during transfer.');
  }

  async sendEncryptedNote(peerId: string, text: string): Promise<EncryptedNote> {
    const bundle = this.peers.get(peerId);
    if (!bundle || !bundle.crypto) {
      throw new Error('End-to-end encryption is not ready for this device yet.');
    }
    const noteId = `note_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const encrypted = await encryptNoteText(bundle.crypto.hkdfBaseKey, noteId, text);
    const createdAt = Date.now();

    await this.sendControl(peerId, {
      type: 'note',
      noteId,
      ...encrypted,
      createdAt,
    });

    return {
      id: noteId,
      text,
      direction: 'outgoing',
      peerId,
      peerName: bundle.peer.deviceName,
      createdAt,
    };
  }

  async sendSharedFsIndexToPeer(peerId: string, fsIndex: SharedFsIndex | null): Promise<void> {
    const bundle = this.peers.get(peerId);
    if (!bundle || !bundle.crypto) return;
    if (bundle.linkState.transport === 'none') return;

    if (!fsIndex) {
      await this.sendControl(peerId, { type: 'fs-unmounted' });
      return;
    }

    const msgId = `fs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const encrypted = await encryptNoteText(
      bundle.crypto.hkdfBaseKey,
      msgId,
      JSON.stringify(fsIndex)
    );
    await this.sendControl(peerId, {
      type: 'fs-index',
      msgId,
      ...encrypted,
    });
  }

  async broadcastSharedFsIndex(fsIndex: SharedFsIndex | null): Promise<void> {
    const jobs = Array.from(this.peers.keys()).map((peerId) =>
      this.sendSharedFsIndexToPeer(peerId, fsIndex).catch(() => {})
    );
    await Promise.allSettled(jobs);
  }

  async requestRemoteFile(peerId: string, entryId: string): Promise<void> {
    await this.sendControl(peerId, {
      type: 'fs-pull-request',
      entryId,
      purpose: 'transfer',
    });
  }

  async requestRemoteDirectPreview(peerId: string, entryId: string): Promise<void> {
    await this.sendControl(peerId, {
      type: 'fs-pull-request',
      entryId,
      purpose: 'direct-preview',
    });
  }

  async executeRemoteCommand(peerId: string, command: string, cwd: string): Promise<CommandResult> {
    const bundle = this.peers.get(peerId);
    if (!bundle || !bundle.crypto || bundle.linkState.transport === 'none') {
      throw new Error('Target device is not ready for encrypted commands yet.');
    }

    const reqId = `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const startedAt = performance.now();
    const encrypted = await encryptNoteText(
      bundle.crypto.hkdfBaseKey,
      reqId,
      JSON.stringify({ command, cwd })
    );

    const responsePromise = new Promise<CommandResult>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pendingCommands.delete(reqId);
        reject(new Error('Remote command timed out after 10 seconds.'));
      }, 10_000);
      this.pendingCommands.set(reqId, { peerId, resolve, reject, timer });
    });

    await this.sendControl(peerId, {
      type: 'cmd-exec',
      reqId,
      ...encrypted,
    });

    const result = await responsePromise;
    return {
      ...result,
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
    };
  }

  async sendFile(
    peerId: string,
    file: File,
    existingTransferId?: string,
    options?: { purpose?: 'transfer' | 'direct-preview'; previewEntryId?: string }
  ): Promise<void> {
    const bundle = this.peers.get(peerId);
    if (!bundle || !bundle.crypto) {
      throw new Error('Device is not connected with end-to-end encryption yet.');
    }

    const purpose = options?.purpose ?? 'transfer';
    const isDirectPreview = purpose === 'direct-preview';
    const transferId =
      existingTransferId ||
      `${isDirectPreview ? 'dp' : 'tx'}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const safeName = sanitizeFilename(file.name);
    const fileType = file.type || 'application/octet-stream';
    const totalChunks = file.size === 0 ? 0 : Math.ceil(file.size / CHUNK_SIZE_BYTES);
    const salt = randomBytes(16);
    const aesKey = await deriveTransferAesKey(bundle.crypto.hkdfBaseKey, transferId, salt);

    const job: OutgoingTransferJob = {
      transferId,
      peerId,
      file,
      aesKey,
      totalChunks,
      purpose,
      previewEntryId: options?.previewEntryId,
      paused: false,
      cancelled: false,
      accepted: false,
      resumeResolver: null,
      acceptResolver: null,
      speedSamples: [{ t: Date.now(), bytes: 0 }],
    };
    this.outgoingJobs.set(transferId, job);

    if (!isDirectPreview) {
      const initialItem: TransferItem = {
        id: transferId,
        fileName: safeName,
        fileSize: file.size,
        fileType,
        category: getFileCategory(fileType, safeName),
        direction: 'outgoing',
        peerId,
        peerName: bundle.peer.deviceName,
        senderName: this.callbacks.getSelfDeviceName(),
        receiverName: bundle.peer.deviceName,
        status: 'awaiting_approval',
        bytesTransferred: 0,
        totalChunks,
        chunksCompleted: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        startedAt: Date.now(),
        sourceFile: file,
      };
      this.callbacks.onTransferUpsert(initialItem);
    }

    txLog.info(isDirectPreview ? 'Starting direct media stream' : 'Starting outgoing transfer', {
      transferId,
      peerId,
      fileName: safeName,
      fileSize: file.size,
      totalChunks,
      transport: bundle.linkState.transport,
    });

    try {
      await this.sendControl(peerId, {
        type: 'transfer-offer',
        transferId,
        fileName: safeName,
        fileSize: file.size,
        fileType,
        totalChunks,
        saltBase64: bytesToBase64(salt),
        purpose,
        previewEntryId: options?.previewEntryId,
      });

      // Wait for receiver acceptance (auto-accepted immediately for direct-preview or auto-accept)
      const accepted = await new Promise<boolean>((resolve) => {
        job.acceptResolver = resolve;
      });

      if (!accepted || job.cancelled) {
        this.outgoingJobs.delete(transferId);
        return;
      }

      if (!isDirectPreview) {
        this.callbacks.onTransferPatch(transferId, { status: 'transferring' });
      }

      // Stream file in 4-chunk pipelined AES-GCM batches using File.slice() — saturates WebRTC DataChannel!
      for (let batchStart = 0; batchStart < totalChunks; batchStart += ENCRYPT_PIPELINE_BATCH) {
        if (job.cancelled) {
          this.outgoingJobs.delete(transferId);
          return;
        }
        if (job.paused) {
          this.callbacks.onTransferPatch(transferId, {
            status: 'paused',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
          await new Promise<void>((resolve) => {
            job.resumeResolver = resolve;
          });
          if (job.cancelled) {
            this.outgoingJobs.delete(transferId);
            return;
          }
          this.callbacks.onTransferPatch(transferId, { status: 'transferring' });
        }

        const batchEnd = Math.min(totalChunks, batchStart + ENCRYPT_PIPELINE_BATCH);
        const batchIndices: number[] = [];
        for (let idx = batchStart; idx < batchEnd; idx++) {
          batchIndices.push(idx);
        }

        // Read and AES-256-GCM encrypt up to 4 chunks in parallel
        const preparedFrames = await Promise.all(
          batchIndices.map(async (chunkIndex) => {
            const start = chunkIndex * CHUNK_SIZE_BYTES;
            const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
            const sliceBuffer = await file.slice(start, end).arrayBuffer();
            const plaintext = new Uint8Array(sliceBuffer);
            const { iv, ciphertext } = await encryptChunk({
              aesKey,
              plaintext,
              transferId,
              chunkIndex,
              totalChunks,
            });
            const frame = packBinaryChunk({
              transferId,
              chunkIndex,
              totalChunks,
              iv,
              ciphertext,
            });
            return { chunkIndex, end, frame };
          })
        );

        // Transmit strictly in ascending chunk order with backpressure
        for (const item of preparedFrames) {
          if (job.cancelled) {
            this.outgoingJobs.delete(transferId);
            return;
          }
          await this.sendEncryptedFrame(peerId, item.frame);

          if (
            !isDirectPreview &&
            (totalChunks <= 12 ||
              item.chunkIndex % 8 === 0 ||
              item.chunkIndex === totalChunks - 1)
          ) {
            const speed = computeRollingSpeed(job.speedSamples, item.end);
            const remaining = Math.max(0, file.size - item.end);
            this.callbacks.onTransferPatch(transferId, {
              bytesTransferred: item.end,
              chunksCompleted: item.chunkIndex + 1,
              speedBytesPerSec: speed,
              etaSeconds: speed > 0 ? remaining / speed : null,
            });
          }
        }
      }

      if (!isDirectPreview) {
        this.callbacks.onTransferPatch(transferId, {
          status: 'verifying',
          bytesTransferred: file.size,
          chunksCompleted: totalChunks,
          etaSeconds: 0,
        });
      }

      // Compute full SHA-256 integrity hash for files <= 50 MB (larger files are per-chunk AES-GCM authenticated)
      let sha256: string | undefined;
      if (file.size <= 50 * 1024 * 1024) {
        const fullBuf = await file.arrayBuffer();
        sha256 = await computeBufferSha256(fullBuf);
      }

      await this.sendControl(peerId, {
        type: 'transfer-complete',
        transferId,
        sha256,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Transfer failed unexpectedly.';
      txLog.warn('Outgoing transfer failed', {
        transferId,
        peerId,
        purpose,
        message,
      });
      if (!isDirectPreview) {
        this.callbacks.onTransferPatch(transferId, {
          status: 'failed',
          errorMessage: message,
          speedBytesPerSec: 0,
          etaSeconds: null,
        });
      }
      this.outgoingJobs.delete(transferId);
    }
  }

  async acceptIncomingTransfer(transferId: string): Promise<void> {
    const job = this.incomingJobs.get(transferId);
    if (!job || job.accepted) return;
    job.accepted = true;

    // Initialize OPFS streaming file for large transfers (> 50 MB) when browser supports it
    if (
      job.fileSize >= OPFS_THRESHOLD_BYTES &&
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.getDirectory === 'function'
    ) {
      try {
        const root = await navigator.storage.getDirectory();
        const opfsName = `sharex_${transferId}`;
        const handle = await root.getFileHandle(opfsName, { create: true });
        if (typeof handle.createWritable === 'function') {
          job.opfsFileHandle = handle;
          job.opfsWriter = await handle.createWritable();
          job.opfsFileName = opfsName;
        }
      } catch {
        // Fallback to in-memory chunk array
      }
    }

    if (job.purpose !== 'direct-preview') {
      this.callbacks.onTransferPatch(transferId, { status: 'transferring' });
    }
    await this.sendControl(job.peerId, { type: 'transfer-accept', transferId });
  }

  async declineIncomingTransfer(transferId: string): Promise<void> {
    const job = this.incomingJobs.get(transferId);
    if (!job) return;
    job.cancelled = true;
    await this.cleanupIncomingOpfs(job);
    this.incomingJobs.delete(transferId);
    this.callbacks.onTransferPatch(transferId, {
      status: 'declined',
      speedBytesPerSec: 0,
      etaSeconds: null,
    });
    await this.sendControl(job.peerId, {
      type: 'transfer-decline',
      transferId,
      reason: 'Declined by receiver',
    }).catch(() => {});
  }

  pauseTransfer(transferId: string): void {
    const out = this.outgoingJobs.get(transferId);
    if (out && !out.paused) {
      out.paused = true;
      this.callbacks.onTransferPatch(transferId, {
        status: 'paused',
        speedBytesPerSec: 0,
        etaSeconds: null,
      });
      void this.sendControl(out.peerId, { type: 'transfer-pause', transferId }).catch(() => {});
      return;
    }

    const inc = this.incomingJobs.get(transferId);
    if (inc && !inc.paused) {
      inc.paused = true;
      this.callbacks.onTransferPatch(transferId, {
        status: 'paused',
        speedBytesPerSec: 0,
        etaSeconds: null,
      });
      void this.sendControl(inc.peerId, { type: 'transfer-pause', transferId }).catch(() => {});
    }
  }

  resumeTransfer(transferId: string): void {
    const out = this.outgoingJobs.get(transferId);
    if (out && out.paused) {
      out.paused = false;
      out.resumeResolver?.();
      out.resumeResolver = null;
      this.callbacks.onTransferPatch(transferId, { status: 'transferring' });
      void this.sendControl(out.peerId, { type: 'transfer-resume', transferId }).catch(() => {});
      return;
    }

    const inc = this.incomingJobs.get(transferId);
    if (inc && inc.paused) {
      inc.paused = false;
      this.callbacks.onTransferPatch(transferId, { status: 'transferring' });
      void this.sendControl(inc.peerId, { type: 'transfer-resume', transferId }).catch(() => {});
    }
  }

  cancelTransfer(transferId: string): void {
    const out = this.outgoingJobs.get(transferId);
    if (out) {
      out.cancelled = true;
      out.acceptResolver?.(false);
      out.resumeResolver?.();
      this.outgoingJobs.delete(transferId);
      this.callbacks.onTransferPatch(transferId, {
        status: 'cancelled',
        speedBytesPerSec: 0,
        etaSeconds: null,
      });
      void this.sendControl(out.peerId, { type: 'transfer-cancel', transferId }).catch(() => {});
      return;
    }

    const inc = this.incomingJobs.get(transferId);
    if (inc) {
      inc.cancelled = true;
      void this.cleanupIncomingOpfs(inc);
      this.incomingJobs.delete(transferId);
      this.callbacks.onTransferPatch(transferId, {
        status: 'cancelled',
        speedBytesPerSec: 0,
        etaSeconds: null,
      });
      void this.sendControl(inc.peerId, { type: 'transfer-cancel', transferId }).catch(() => {});
    }
  }

  private handleControlString(peerId: string, raw: string): void {
    let msg: ControlMessage;
    try {
      msg = JSON.parse(raw) as ControlMessage;
    } catch {
      return;
    }

    const bundle = this.peers.get(peerId);
    if (!bundle) return;

    switch (msg.type) {
      case 'transfer-offer':
        void this.onIncomingOffer(bundle, msg);
        break;

      case 'transfer-accept': {
        const out = this.outgoingJobs.get(msg.transferId);
        if (out && !out.accepted) {
          out.accepted = true;
          out.acceptResolver?.(true);
          out.acceptResolver = null;
        }
        break;
      }

      case 'transfer-decline': {
        const out = this.outgoingJobs.get(msg.transferId);
        if (out) {
          out.cancelled = true;
          out.acceptResolver?.(false);
          out.acceptResolver = null;
          this.outgoingJobs.delete(msg.transferId);
          this.callbacks.onTransferPatch(msg.transferId, {
            status: 'declined',
            errorMessage: msg.reason || 'Transfer declined by receiver.',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        break;
      }

      case 'transfer-ack': {
        const out = this.outgoingJobs.get(msg.transferId);
        if (out) {
          const speed = computeRollingSpeed(out.speedSamples, msg.ackedBytes);
          const remaining = Math.max(0, out.file.size - msg.ackedBytes);
          this.callbacks.onTransferPatch(msg.transferId, {
            bytesTransferred: msg.ackedBytes,
            chunksCompleted: msg.ackedChunks,
            speedBytesPerSec: speed,
            etaSeconds: speed > 0 ? remaining / speed : null,
          });
        }
        break;
      }

      case 'transfer-pause': {
        const out = this.outgoingJobs.get(msg.transferId);
        if (out) {
          out.paused = true;
          this.callbacks.onTransferPatch(msg.transferId, {
            status: 'paused',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        const inc = this.incomingJobs.get(msg.transferId);
        if (inc) {
          inc.paused = true;
          this.callbacks.onTransferPatch(msg.transferId, {
            status: 'paused',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        break;
      }

      case 'transfer-resume': {
        const out = this.outgoingJobs.get(msg.transferId);
        if (out && out.paused) {
          out.paused = false;
          out.resumeResolver?.();
          out.resumeResolver = null;
          this.callbacks.onTransferPatch(msg.transferId, { status: 'transferring' });
        }
        const inc = this.incomingJobs.get(msg.transferId);
        if (inc && inc.paused) {
          inc.paused = false;
          this.callbacks.onTransferPatch(msg.transferId, { status: 'transferring' });
        }
        break;
      }

      case 'transfer-cancel': {
        const out = this.outgoingJobs.get(msg.transferId);
        if (out) {
          out.cancelled = true;
          out.acceptResolver?.(false);
          out.resumeResolver?.();
          this.outgoingJobs.delete(msg.transferId);
          this.callbacks.onTransferPatch(msg.transferId, {
            status: 'cancelled',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        const inc = this.incomingJobs.get(msg.transferId);
        if (inc) {
          inc.cancelled = true;
          void this.cleanupIncomingOpfs(inc);
          this.incomingJobs.delete(msg.transferId);
          this.callbacks.onTransferPatch(msg.transferId, {
            status: 'cancelled',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        break;
      }

      case 'transfer-complete': {
        // Receiver receives this from sender when all chunks are sent, OR sender receives confirmation back!
        const inc = this.incomingJobs.get(msg.transferId);
        if (inc) {
          void this.finalizeIncomingTransfer(inc, msg.sha256);
          return;
        }
        const out = this.outgoingJobs.get(msg.transferId);
        if (out) {
          this.outgoingJobs.delete(msg.transferId);
          if (out.purpose !== 'direct-preview') {
            this.callbacks.onTransferPatch(msg.transferId, {
              status: 'completed',
              bytesTransferred: out.file.size,
              chunksCompleted: out.totalChunks,
              integrityVerified: true,
              speedBytesPerSec: 0,
              etaSeconds: 0,
              completedAt: Date.now(),
            });
          }
        }
        break;
      }

      case 'transfer-error': {
        const out = this.outgoingJobs.get(msg.transferId);
        const wasDirect = out?.purpose === 'direct-preview';
        if (out) {
          out.cancelled = true;
          out.resumeResolver?.();
          this.outgoingJobs.delete(msg.transferId);
        }
        if (!wasDirect) {
          this.callbacks.onTransferPatch(msg.transferId, {
            status: 'failed',
            errorMessage: msg.message,
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        break;
      }

      case 'note': {
        void this.onIncomingNote(bundle, msg);
        break;
      }

      case 'fs-index': {
        void this.onIncomingFsIndex(bundle, msg);
        break;
      }

      case 'fs-unmounted': {
        this.callbacks.onRemoteFsUpdated(bundle.peer.id, null);
        break;
      }

      case 'fs-pull-request': {
        void this.onIncomingFsPullRequest(bundle, msg.entryId, msg.purpose);
        break;
      }

      case 'cmd-exec': {
        void this.onIncomingCmdExec(bundle, msg);
        break;
      }

      case 'cmd-result': {
        void this.onIncomingCmdResult(bundle, msg);
        break;
      }
    }
  }

  private async onIncomingOffer(
    bundle: PeerConnectionBundle,
    msg: Extract<ControlMessage, { type: 'transfer-offer' }>
  ): Promise<void> {
    if (!bundle.crypto) return;
    const salt = base64ToBytes(msg.saltBase64);
    const aesKey = await deriveTransferAesKey(bundle.crypto.hkdfBaseKey, msg.transferId, salt);
    const safeName = sanitizeFilename(msg.fileName);

    const purpose = msg.purpose ?? 'transfer';
    const isDirectPreview = purpose === 'direct-preview';

    const job: IncomingTransferJob = {
      transferId: msg.transferId,
      peerId: bundle.peer.id,
      fileName: safeName,
      fileSize: msg.fileSize,
      fileType: msg.fileType || 'application/octet-stream',
      totalChunks: msg.totalChunks,
      purpose,
      previewEntryId: msg.previewEntryId,
      aesKey,
      chunksReceived: 0,
      bytesReceived: 0,
      paused: false,
      cancelled: false,
      accepted: false,
      memoryChunks: [],
      opfsWriter: null,
      opfsFileHandle: null,
      opfsFileName: null,
      expectedChunkIndex: 0,
      writeChain: Promise.resolve(),
      speedSamples: [{ t: Date.now(), bytes: 0 }],
    };

    this.incomingJobs.set(msg.transferId, job);

    if (!isDirectPreview) {
      const item: TransferItem = {
        id: msg.transferId,
        fileName: safeName,
        fileSize: msg.fileSize,
        fileType: job.fileType,
        category: getFileCategory(job.fileType, safeName),
        direction: 'incoming',
        peerId: bundle.peer.id,
        peerName: bundle.peer.deviceName,
        senderName: bundle.peer.deviceName,
        receiverName: this.callbacks.getSelfDeviceName(),
        status: 'awaiting_approval',
        bytesTransferred: 0,
        totalChunks: msg.totalChunks,
        chunksCompleted: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        startedAt: Date.now(),
      };
      this.callbacks.onTransferUpsert(item);
    }

    if (isDirectPreview || this.callbacks.getAutoAccept()) {
      await this.acceptIncomingTransfer(msg.transferId);
    }
  }

  private handleEncryptedChunkFrame(peerId: string, frame: ArrayBuffer): void {
    let unpacked;
    try {
      unpacked = unpackBinaryChunk(frame);
    } catch {
      return;
    }

    const job = this.incomingJobs.get(unpacked.transferId);
    if (!job || job.peerId !== peerId || job.cancelled || !job.accepted) return;

    // Serialize decryption & ordered writes per transfer
    job.writeChain = job.writeChain.then(async () => {
      if (job.cancelled) return;
      try {
        if (unpacked.chunkIndex !== job.expectedChunkIndex) {
          throw new Error(
            `Out-of-order chunk detected (expected ${job.expectedChunkIndex}, got ${unpacked.chunkIndex}).`
          );
        }

        const plaintext = await decryptChunk({
          aesKey: job.aesKey,
          iv: unpacked.iv,
          ciphertext: unpacked.ciphertext,
          transferId: job.transferId,
          chunkIndex: unpacked.chunkIndex,
          totalChunks: job.totalChunks,
        });

        if (job.opfsWriter) {
          await job.opfsWriter.write(new Uint8Array(plaintext));
        } else {
          job.memoryChunks.push(plaintext);
        }

        job.expectedChunkIndex += 1;
        job.chunksReceived += 1;
        job.bytesReceived += plaintext.byteLength;

        const speed = computeRollingSpeed(job.speedSamples, job.bytesReceived);
        const remaining = Math.max(0, job.fileSize - job.bytesReceived);

        if (
          job.totalChunks <= 8 ||
          job.chunksReceived % 4 === 0 ||
          job.chunksReceived === job.totalChunks
        ) {
          if (job.purpose === 'direct-preview' && job.previewEntryId) {
            this.callbacks.onDirectMediaProgress?.(
              job.peerId,
              job.previewEntryId,
              job.bytesReceived,
              job.fileSize
            );
          } else {
            this.callbacks.onTransferPatch(job.transferId, {
              bytesTransferred: job.bytesReceived,
              chunksCompleted: job.chunksReceived,
              speedBytesPerSec: speed,
              etaSeconds: speed > 0 ? remaining / speed : null,
            });
          }
        }

        if (job.chunksReceived % 16 === 0 || job.chunksReceived === job.totalChunks) {
          void this.sendControl(job.peerId, {
            type: 'transfer-ack',
            transferId: job.transferId,
            ackedChunks: job.chunksReceived,
            ackedBytes: job.bytesReceived,
          }).catch(() => {});
        }
      } catch (err) {
        job.cancelled = true;
        await this.cleanupIncomingOpfs(job);
        this.incomingJobs.delete(job.transferId);
        const message =
          err instanceof Error
            ? `Integrity verification failed: ${err.message}`
            : 'Encrypted chunk failed authentication.';
        txLog.warn('Incoming chunk verification failed', {
          transferId: job.transferId,
          peerId: job.peerId,
          purpose: job.purpose,
          message,
        });
        if (job.purpose === 'direct-preview' && job.previewEntryId) {
          this.callbacks.onDirectMediaError?.(job.peerId, job.previewEntryId, message);
        } else {
          this.callbacks.onTransferPatch(job.transferId, {
            status: 'failed',
            errorMessage: message,
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        void this.sendControl(job.peerId, {
          type: 'transfer-error',
          transferId: job.transferId,
          message,
        }).catch(() => {});
      }
    });
  }

  private async finalizeIncomingTransfer(
    job: IncomingTransferJob,
    expectedSha256?: string
  ): Promise<void> {
    await job.writeChain;
    if (job.cancelled) return;

    const isDirectPreview = job.purpose === 'direct-preview' && Boolean(job.previewEntryId);
    if (!isDirectPreview) {
      this.callbacks.onTransferPatch(job.transferId, { status: 'verifying' });
    }

    try {
      if (job.chunksReceived !== job.totalChunks) {
        throw new Error(
          `Incomplete file received (${job.chunksReceived}/${job.totalChunks} chunks).`
        );
      }

      let blob: Blob;
      if (job.opfsWriter && job.opfsFileHandle) {
        await job.opfsWriter.close();
        job.opfsWriter = null;
        const opfsFile = await job.opfsFileHandle.getFile();
        blob = new Blob([opfsFile], { type: job.fileType });
      } else {
        const blobParts = job.memoryChunks.map(
          (u) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer
        );
        blob = new Blob(blobParts, { type: job.fileType });
        job.memoryChunks = [];
      }

      if (expectedSha256) {
        const actualSha256 = await computeBufferSha256(await blob.arrayBuffer());
        if (actualSha256 !== expectedSha256) {
          throw new Error('SHA-256 checksum mismatch. File may have been corrupted in transit.');
        }
      }

      const blobUrl = URL.createObjectURL(blob);
      this.incomingJobs.delete(job.transferId);

      txLog.info(
        isDirectPreview ? 'Direct media stream ready' : 'Incoming transfer verified and complete',
        {
          transferId: job.transferId,
          peerId: job.peerId,
          fileName: job.fileName,
          fileSize: job.fileSize,
        }
      );

      if (isDirectPreview && job.previewEntryId) {
        this.callbacks.onDirectMediaReady?.(job.peerId, job.previewEntryId, blob, blobUrl);
      } else {
        this.callbacks.onTransferPatch(job.transferId, {
          status: 'completed',
          bytesTransferred: job.fileSize,
          chunksCompleted: job.totalChunks,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          integrityVerified: true,
          blob,
          blobUrl,
          completedAt: Date.now(),
        });
      }

      // Confirm completion back to sender
      await this.sendControl(job.peerId, {
        type: 'transfer-complete',
        transferId: job.transferId,
      }).catch(() => {});
    } catch (err) {
      await this.cleanupIncomingOpfs(job);
      this.incomingJobs.delete(job.transferId);
      const message = err instanceof Error ? err.message : 'Failed to verify received file.';
      txLog.warn('Incoming transfer finalization failed', {
        transferId: job.transferId,
        peerId: job.peerId,
        purpose: job.purpose,
        message,
      });
      if (isDirectPreview && job.previewEntryId) {
        this.callbacks.onDirectMediaError?.(job.peerId, job.previewEntryId, message);
      } else {
        this.callbacks.onTransferPatch(job.transferId, {
          status: 'failed',
          errorMessage: message,
          speedBytesPerSec: 0,
          etaSeconds: null,
        });
      }
      void this.sendControl(job.peerId, {
        type: 'transfer-error',
        transferId: job.transferId,
        message,
      }).catch(() => {});
    }
  }

  private async onIncomingNote(
    bundle: PeerConnectionBundle,
    msg: Extract<ControlMessage, { type: 'note' }>
  ): Promise<void> {
    if (!bundle.crypto) return;
    try {
      const plaintext = await decryptNoteText(bundle.crypto.hkdfBaseKey, msg.noteId, {
        saltBase64: msg.saltBase64,
        ivBase64: msg.ivBase64,
        ciphertextBase64: msg.ciphertextBase64,
      });
      this.callbacks.onNoteReceived({
        id: msg.noteId,
        text: plaintext,
        direction: 'incoming',
        peerId: bundle.peer.id,
        peerName: bundle.peer.deviceName,
        createdAt: msg.createdAt,
      });
    } catch {
      // Ignore notes that fail AES-GCM authentication
    }
  }

  private async onIncomingFsIndex(
    bundle: PeerConnectionBundle,
    msg: Extract<ControlMessage, { type: 'fs-index' }>
  ): Promise<void> {
    if (!bundle.crypto) return;
    try {
      const json = await decryptNoteText(bundle.crypto.hkdfBaseKey, msg.msgId, {
        saltBase64: msg.saltBase64,
        ivBase64: msg.ivBase64,
        ciphertextBase64: msg.ciphertextBase64,
      });
      const parsed = JSON.parse(json) as SharedFsIndex;
      if (parsed && typeof parsed.rootName === 'string' && Array.isArray(parsed.entries)) {
        this.callbacks.onRemoteFsUpdated(bundle.peer.id, parsed);
      }
    } catch {
      // Ignore tampered or unreadable folder indices
    }
  }

  private async onIncomingFsPullRequest(
    bundle: PeerConnectionBundle,
    entryId: string,
    purpose?: 'transfer' | 'direct-preview'
  ): Promise<void> {
    try {
      const file = await this.callbacks.resolveLocalFsFile(entryId);
      if (!file) return;
      await this.sendFile(
        bundle.peer.id,
        file,
        undefined,
        purpose === 'direct-preview'
          ? { purpose: 'direct-preview', previewEntryId: entryId }
          : undefined
      );
    } catch {
      // Ignore failed local file reads
    }
  }

  private async onIncomingCmdExec(
    bundle: PeerConnectionBundle,
    msg: Extract<ControlMessage, { type: 'cmd-exec' }>
  ): Promise<void> {
    if (!bundle.crypto) return;
    try {
      const raw = await decryptNoteText(bundle.crypto.hkdfBaseKey, msg.reqId, {
        saltBase64: msg.saltBase64,
        ivBase64: msg.ivBase64,
        ciphertextBase64: msg.ciphertextBase64,
      });
      const parsed = JSON.parse(raw) as { command?: string; cwd?: string };
      const command = typeof parsed.command === 'string' ? parsed.command.slice(0, 400) : '';
      const cwd = typeof parsed.cwd === 'string' ? parsed.cwd.slice(0, 400) : '';
      const result = await this.callbacks.onIncomingCommand(bundle.peer.id, command, cwd);
      const encrypted = await encryptNoteText(
        bundle.crypto.hkdfBaseKey,
        `${msg.reqId}:res`,
        JSON.stringify(result)
      );
      await this.sendControl(bundle.peer.id, {
        type: 'cmd-result',
        reqId: msg.reqId,
        ...encrypted,
      });
    } catch {
      // Ignore malformed or unauthenticated command frames
    }
  }

  private async onIncomingCmdResult(
    bundle: PeerConnectionBundle,
    msg: Extract<ControlMessage, { type: 'cmd-result' }>
  ): Promise<void> {
    const pending = this.pendingCommands.get(msg.reqId);
    if (!pending || !bundle.crypto) return;
    window.clearTimeout(pending.timer);
    this.pendingCommands.delete(msg.reqId);
    try {
      const raw = await decryptNoteText(bundle.crypto.hkdfBaseKey, `${msg.reqId}:res`, {
        saltBase64: msg.saltBase64,
        ivBase64: msg.ivBase64,
        ciphertextBase64: msg.ciphertextBase64,
      });
      const parsed = JSON.parse(raw) as CommandResult;
      pending.resolve({
        ok: Boolean(parsed.ok),
        output: typeof parsed.output === 'string' ? parsed.output : '',
        cwd: typeof parsed.cwd === 'string' ? parsed.cwd : '',
      });
    } catch {
      pending.reject(new Error('Failed to decrypt remote command response.'));
    }
  }

  private async cleanupIncomingOpfs(job: IncomingTransferJob): Promise<void> {
    try {
      if (job.opfsWriter) {
        await job.opfsWriter.abort();
        job.opfsWriter = null;
      }
      if (job.opfsFileName && navigator.storage?.getDirectory) {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(job.opfsFileName).catch(() => {});
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  private emitLink(bundle: PeerConnectionBundle): void {
    this.callbacks.onPeerLinkChange(bundle.peer.id, { ...bundle.linkState });
  }

  removePeer(peerId: string): void {
    const bundle = this.peers.get(peerId);
    if (!bundle) return;
    rtcLog.info('Cleaning up disconnected peer session', {
      peerId,
      deviceName: bundle.peer.deviceName,
    });
    if (bundle.relayFallbackTimer) {
      window.clearTimeout(bundle.relayFallbackTimer);
    }
    try {
      bundle.dc?.close();
      bundle.pc?.close();
    } catch {
      // Ignore close errors
    }
    this.peers.delete(peerId);

    // Reject any pending remote commands addressed to this peer
    for (const [reqId, pending] of this.pendingCommands.entries()) {
      if (pending.peerId === peerId) {
        window.clearTimeout(pending.timer);
        this.pendingCommands.delete(reqId);
        pending.reject(new Error('Target device disconnected before command completed.'));
      }
    }

    // Fail any in-flight jobs to this peer
    for (const [id, job] of this.outgoingJobs.entries()) {
      if (job.peerId === peerId) {
        job.cancelled = true;
        job.acceptResolver?.(false);
        job.resumeResolver?.();
        this.outgoingJobs.delete(id);
        if (job.purpose !== 'direct-preview') {
          this.callbacks.onTransferPatch(id, {
            status: 'failed',
            errorMessage: 'Receiving device disconnected.',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
      }
    }
    for (const [id, job] of this.incomingJobs.entries()) {
      if (job.peerId === peerId) {
        job.cancelled = true;
        void this.cleanupIncomingOpfs(job);
        this.incomingJobs.delete(id);
        if (job.purpose === 'direct-preview' && job.previewEntryId) {
          this.callbacks.onDirectMediaError?.(
            job.peerId,
            job.previewEntryId,
            'Sending device disconnected.'
          );
        } else {
          this.callbacks.onTransferPatch(id, {
            status: 'failed',
            errorMessage: 'Sending device disconnected.',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
      }
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.socket.off('signal:offer', this.handleSignalOffer);
    this.socket.off('signal:answer', this.handleSignalAnswer);
    this.socket.off('signal:ice', this.handleSignalIce);
    this.socket.off('relay:ciphertext', this.handleRelayCiphertext);

    for (const [reqId, pending] of this.pendingCommands.entries()) {
      window.clearTimeout(pending.timer);
      this.pendingCommands.delete(reqId);
      pending.reject(new Error('Session closed before command completed.'));
    }

    for (const peerId of Array.from(this.peers.keys())) {
      this.removePeer(peerId);
    }
  }
}
