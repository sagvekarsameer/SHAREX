export type DeviceType = 'desktop' | 'mobile' | 'tablet';

export interface PublicKeyJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
  ext?: boolean;
  key_ops?: string[];
}

export interface PeerInfo {
  id: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  isHost: boolean;
  isTrusted: boolean;
  connectedAt: number;
  publicKeyJwk: PublicKeyJwk;
  publicKeyFingerprint: string;
}

export interface PendingPeerInfo {
  id: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  requestedAt: number;
  publicKeyFingerprint: string;
}

export interface TrustedDeviceRecord {
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  trustedAt: number;
}

export interface SharedFsEntry {
  id: string;
  name: string;
  /** Relative POSIX-style path inside the shared root, e.g. "Photos/vacation.jpg" */
  path: string;
  kind: 'file' | 'directory';
  size: number;
  mimeType: string;
  lastModified: number;
}

export interface SharedFsIndex {
  rootName: string;
  updatedAt: number;
  writable: boolean;
  entries: SharedFsEntry[];
}

export interface RoomSnapshot {
  code: string;
  joinToken: string;
  hostId: string;
  createdAt: number;
  expiresAt: number;
  requireApproval: boolean;
  discoverableOnNetwork: boolean;
  peers: PeerInfo[];
  pendingPeers: PendingPeerInfo[];
}

export interface NearbyRoomInfo {
  code: string;
  hostDeviceName: string;
  hostDeviceType: DeviceType;
  peerCount: number;
  requireApproval: boolean;
}

export type PeerConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'relay'
  | 'reconnecting'
  | 'failed'
  | 'disconnected';

export interface PeerLinkState {
  peerId: string;
  status: PeerConnectionStatus;
  transport: 'p2p' | 'relay' | 'none';
  encryptionReady: boolean;
  safetyCode: string | null;
  fingerprintVerified: boolean | null; // true if matched URL #fp, false if mismatch, null if not applicable
  iceConnectionState: string;
  iceCandidateType?: string;
}

export type TransferDirection = 'outgoing' | 'incoming';

export type TransferStatus =
  | 'awaiting_approval'
  | 'queued'
  | 'transferring'
  | 'paused'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'declined';

export type FileCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'code'
  | 'spreadsheet'
  | 'text'
  | 'archive'
  | 'document'
  | 'other';

export interface TransferItem {
  id: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  category: FileCategory;
  direction: TransferDirection;
  peerId: string;
  peerName: string;
  senderName: string;
  receiverName: string;
  status: TransferStatus;
  bytesTransferred: number;
  totalChunks: number;
  chunksCompleted: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  startedAt: number;
  completedAt?: number;
  errorMessage?: string;
  integrityVerified?: boolean;
  blobUrl?: string;
  blob?: Blob;
  /** Original File handle kept for retry on outgoing transfers */
  sourceFile?: File;
}

export interface EncryptedNote {
  id: string;
  text: string;
  direction: TransferDirection;
  peerId: string;
  peerName: string;
  createdAt: number;
}

export interface CommandResult {
  ok: boolean;
  output: string;
  cwd: string;
  latencyMs?: number;
}

export interface SharexSettings {
  deviceName: string;
  autoAcceptTransfers: boolean;
  requireHostApproval: boolean;
  discoverableOnNetwork: boolean;
  allowRemoteCommands: boolean;
  showTechnicalDetails: boolean;
}
