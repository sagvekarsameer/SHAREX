import { z } from 'zod';

export const DeviceTypeSchema = z.enum(['desktop', 'mobile', 'tablet']);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

export const RoomCodeSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''))
  .refine((v) => /^[A-HJ-NP-TV-Z2-9]{6}$/.test(v), {
    message: 'Room code must be 6 valid characters.',
  });

export const DeviceNameSchema = z
  .string()
  .trim()
  .min(1, 'Device name is required')
  .max(40, 'Device name must be 40 characters or fewer')
  .transform((v) => v.replace(/[\u0000-\u001F\u007F]/g, '').trim() || 'Unnamed Device');

export const PublicKeyJwkSchema = z.object({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string().min(20).max(128),
  y: z.string().min(20).max(128),
  ext: z.boolean().optional(),
  key_ops: z.array(z.string()).optional(),
});

export type PublicKeyJwk = z.infer<typeof PublicKeyJwkSchema>;

export const DeviceIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{12,64}$/, 'Invalid device identifier');

export const CreateRoomPayloadSchema = z.object({
  deviceId: DeviceIdSchema,
  deviceName: DeviceNameSchema,
  deviceType: DeviceTypeSchema,
  publicKeyJwk: PublicKeyJwkSchema,
  publicKeyFingerprint: z.string().regex(/^[a-f0-9]{16,64}$/i),
  requireApproval: z.boolean().optional().default(true),
  discoverableOnNetwork: z.boolean().optional().default(true),
  trustedDeviceIds: z.array(DeviceIdSchema).max(100).optional().default([]),
});

export const JoinRoomPayloadSchema = z.object({
  roomCode: RoomCodeSchema,
  deviceId: DeviceIdSchema,
  joinToken: z.string().max(128).optional(),
  deviceName: DeviceNameSchema,
  deviceType: DeviceTypeSchema,
  publicKeyJwk: PublicKeyJwkSchema,
  publicKeyFingerprint: z.string().regex(/^[a-f0-9]{16,64}$/i),
});

export const PeerActionPayloadSchema = z.object({
  peerId: z.string().min(1).max(100),
  rememberDevice: z.boolean().optional().default(true),
});

export const UpdateTrustedPayloadSchema = z.object({
  trustedDeviceIds: z.array(DeviceIdSchema).max(100),
});

export const RenameDevicePayloadSchema = z.object({
  deviceName: DeviceNameSchema,
});

export const RoomSettingsPayloadSchema = z.object({
  requireApproval: z.boolean().optional(),
  discoverableOnNetwork: z.boolean().optional(),
});

export const SignalOfferPayloadSchema = z.object({
  targetPeerId: z.string().min(1).max(100),
  sdp: z.object({
    type: z.enum(['offer', 'answer', 'pranswer', 'rollback']),
    sdp: z.string().max(65536).optional(),
  }),
});

export const SignalIcePayloadSchema = z.object({
  targetPeerId: z.string().min(1).max(100),
  candidate: z.object({
    candidate: z.string().max(4096),
    sdpMid: z.string().max(128).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(100).nullable().optional(),
    usernameFragment: z.string().max(256).nullable().optional(),
  }),
});

export const RelayCiphertextPayloadSchema = z.object({
  targetPeerId: z.string().min(1).max(100),
  kind: z.enum(['control', 'chunk']),
  /** Opaque encrypted or control frame payload (max 192KB base64 / binary) */
  data: z.union([z.string().max(262144), z.instanceof(Uint8Array), z.instanceof(ArrayBuffer)]),
});

export const EasyShareAnnounceSchema = z.object({
  deviceId: DeviceIdSchema,
  tabInstanceId: z.string().trim().min(6).max(64).optional(),
  deviceName: DeviceNameSchema,
  deviceType: DeviceTypeSchema,
  visible: z.boolean().optional().default(true),
  waveGroup: z.string().max(12).nullable().optional(),
});

export const EasyShareFileSummarySchema = z.object({
  name: z.string().trim().min(1).max(200),
  size: z.number().nonnegative().max(100 * 1024 * 1024 * 1024),
  mimeType: z.string().max(160).default('application/octet-stream'),
});

export const EasyShareSendRequestSchema = z.object({
  targetSocketId: z.string().min(1).max(100),
  roomCode: RoomCodeSchema,
  joinToken: z.string().min(4).max(128),
  files: z.array(EasyShareFileSummarySchema).min(1).max(50),
});

export const EasyShareRequestActionSchema = z.object({
  requestId: z.string().min(4).max(80),
});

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
