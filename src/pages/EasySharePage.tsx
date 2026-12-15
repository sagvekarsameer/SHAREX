import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileUp,
  Radio,
  ShieldCheck,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { SharexLogo } from '../components/common/SharexLogo';
import { FileTypeBadge } from '../components/common/FileTypeIcon';
import { MediaPreviewModal } from '../components/preview/MediaPreviewModal';
import { triggerFileDownload } from '../components/transfers/TransfersPanel';
import {
  WavePoolRadar,
  type PeerTransferVisualState,
} from '../components/easyshare/WavePoolRadar';
import { IncomingEasyShareModal } from '../components/easyshare/IncomingEasyShareModal';
import { useSharex } from '../contexts/SharexContext';
import { emitWithAck, getSocket } from '../socket/socketClient';
import type { TransferItem } from '../types/sharex';
import {
  generateWavePin,
  normalizeClientWavePin,
  type EasyShareIncomingRequest,
  type EasyShareNearbyPeer,
} from '../utils/easyShareLayout';
import { detectDeviceType, formatBytes, formatSpeed } from '../utils/protocol';
import { getRoomRoute } from '../utils/routeHistory';

interface OutgoingEasyShareJob {
  requestId: string;
  targetSocketId: string;
  targetDeviceName: string;
  files: File[];
  accepted: boolean;
  dispatched: boolean;
}

export function EasySharePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    socketConnected,
    deviceId,
    settings,
    updateSettings,
    createRoom,
    joinRoom,
    leaveRoom,
    room,
    peerLinks,
    transfers,
    sendFiles,
    acceptTransfer,
  } = useSharex();

  const initialWaveFromUrl = normalizeClientWavePin(searchParams.get('wave') || '');
  const [visible, setVisible] = useState(true);
  const [waveGroup, setWaveGroup] = useState<string>(
    initialWaveFromUrl.length >= 4 ? initialWaveFromUrl : ''
  );
  const [waveInput, setWaveInput] = useState<string>(initialWaveFromUrl);
  const [nearbyPeers, setNearbyPeers] = useState<EasyShareNearbyPeer[]>([]);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [incomingRequest, setIncomingRequest] = useState<EasyShareIncomingRequest | null>(null);
  const [acceptingIncoming, setAcceptingIncoming] = useState(false);
  const [activeOutgoing, setActiveOutgoing] = useState<OutgoingEasyShareJob | null>(null);
  const [acceptedEasySenderId, setAcceptedEasySenderId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<TransferItem | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(settings.deviceName);
  const [creatingFullRoom, setCreatingFullRoom] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const pendingPeerForPickerRef = useRef<EasyShareNearbyPeer | null>(null);
  const quickFileInputRef = useRef<HTMLInputElement | null>(null);
  const tabInstanceIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 16)
      : `tab_${Math.random().toString(36).slice(2, 12)}`
  );
  const deviceType = useMemo(() => detectDeviceType(), []);

  useEffect(() => {
    setDraftName(settings.deviceName);
  }, [settings.deviceName]);

  // Announce presence on the real-time Easy Share Wave Pool (zero sign-in required)
  const announcePresence = useCallback(async () => {
    const socket = getSocket();
    if (!socket.connected) {
      socket.connect();
    }
    try {
      const res = await emitWithAck<{
        ok: boolean;
        peers?: EasyShareNearbyPeer[];
        message?: string;
      }>(socket, 'easy:announce', {
        deviceId,
        tabInstanceId: tabInstanceIdRef.current,
        deviceName: settings.deviceName,
        deviceType,
        visible,
        waveGroup: waveGroup.length >= 4 ? waveGroup : null,
      });
      if (res.ok && Array.isArray(res.peers)) {
        setNearbyPeers(res.peers);
      }
    } catch {
      // Socket reconnect handler will retry cleanly
    }
  }, [deviceId, settings.deviceName, deviceType, visible, waveGroup]);

  useEffect(() => {
    if (!socketConnected) return;
    void announcePresence();
  }, [socketConnected, announcePresence]);

  // Leave radar cleanly on unmount
  useEffect(() => {
    const socket = getSocket();
    return () => {
      socket.emit('easy:leave', {});
    };
  }, []);

  // Listen for real-time Easy Share radar presence & handshake events
  useEffect(() => {
    const socket = getSocket();

    const onPeersUpdated = ({ peers }: { peers: EasyShareNearbyPeer[] }) => {
      if (Array.isArray(peers)) {
        setNearbyPeers(peers);
      }
    };

    const onIncomingRequest = ({ request }: { request: EasyShareIncomingRequest }) => {
      setIncomingRequest(request);
      toast.info(`${request.fromDeviceName} wants to send you ${request.files.length} ${request.files.length === 1 ? 'file' : 'files'}`);
    };

    const onRequestAccepted = ({
      requestId,
      receiverDeviceName,
    }: {
      requestId: string;
      receiverSocketId: string;
      receiverDeviceName: string;
    }) => {
      setActiveOutgoing((prev) => {
        if (!prev || prev.requestId !== requestId) return prev;
        toast.success(`${receiverDeviceName} accepted — encrypting & sending...`);
        return { ...prev, accepted: true };
      });
    };

    const onRequestDeclined = ({
      requestId,
      message,
    }: {
      requestId: string;
      message?: string;
    }) => {
      setActiveOutgoing((prev) => {
        if (!prev || prev.requestId !== requestId) return prev;
        toast.info(message || 'Transfer request was declined.');
        void leaveRoom();
        return null;
      });
    };

    const onRequestExpired = ({
      requestId,
      message,
    }: {
      requestId: string;
      message?: string;
    }) => {
      setActiveOutgoing((prev) => {
        if (!prev || prev.requestId !== requestId) return prev;
        toast.warning(message || 'Transfer request timed out.');
        void leaveRoom();
        return null;
      });
    };

    const onRequestCancelled = ({ requestId }: { requestId: string }) => {
      setIncomingRequest((prev) => (prev?.requestId === requestId ? null : prev));
    };

    socket.on('easy:peers-updated', onPeersUpdated);
    socket.on('easy:incoming-request', onIncomingRequest);
    socket.on('easy:request-accepted', onRequestAccepted);
    socket.on('easy:request-declined', onRequestDeclined);
    socket.on('easy:request-expired', onRequestExpired);
    socket.on('easy:request-cancelled', onRequestCancelled);

    return () => {
      socket.off('easy:peers-updated', onPeersUpdated);
      socket.off('easy:incoming-request', onIncomingRequest);
      socket.off('easy:request-accepted', onRequestAccepted);
      socket.off('easy:request-declined', onRequestDeclined);
      socket.off('easy:request-expired', onRequestExpired);
      socket.off('easy:request-cancelled', onRequestCancelled);
    };
  }, [leaveRoom]);

  // Auto-dispatch queued Easy Share files as soon as recipient joins and E2EE handshake completes
  useEffect(() => {
    if (!activeOutgoing || !activeOutgoing.accepted || activeOutgoing.dispatched) return;
    const targetLink = peerLinks[activeOutgoing.targetSocketId];
    if (!targetLink?.encryptionReady) return;

    setActiveOutgoing((prev) => (prev ? { ...prev, dispatched: true } : null));
    void sendFiles(activeOutgoing.files, [activeOutgoing.targetSocketId]).then(() => {
      setStagedFiles([]);
    });
  }, [activeOutgoing, peerLinks, sendFiles]);

  // Auto-accept individual file offers from a sender the user just explicitly accepted in Easy Share
  useEffect(() => {
    if (!acceptedEasySenderId) return;
    const pendingFromSender = transfers.filter(
      (t) =>
        t.direction === 'incoming' &&
        t.peerId === acceptedEasySenderId &&
        t.status === 'awaiting_approval'
    );
    for (const item of pendingFromSender) {
      void acceptTransfer(item.id);
    }
  }, [acceptedEasySenderId, transfers, acceptTransfer]);

  const handlePing = useCallback(async () => {
    const socket = getSocket();
    if (!socket.connected) {
      socket.connect();
      return;
    }
    try {
      const res = await emitWithAck<{ ok: boolean; peers?: EasyShareNearbyPeer[] }>(
        socket,
        'easy:ping',
        {}
      );
      if (res.ok && Array.isArray(res.peers)) {
        setNearbyPeers(res.peers);
      }
    } catch {
      // ignore transient timeout
    }
  }, []);

  const initiateSendToPeer = useCallback(
    async (peer: EasyShareNearbyPeer, filesToSend: File[]) => {
      if (filesToSend.length === 0) return;
      try {
        // Spin up a private, unindexed, auto-approved ephemeral E2EE room under the hood
        const ephemeralRoom = await createRoom({
          requireApproval: false,
          discoverableOnNetwork: false,
        });

        const res = await emitWithAck<{
          ok: boolean;
          requestId?: string;
          message?: string;
        }>(getSocket(), 'easy:send-request', {
          targetSocketId: peer.socketId,
          roomCode: ephemeralRoom.code,
          joinToken: ephemeralRoom.joinToken,
          files: filesToSend.map((f) => ({
            name: f.name,
            size: f.size,
            mimeType: f.type || 'application/octet-stream',
          })),
        });

        if (!res.ok || !res.requestId) {
          await leaveRoom();
          toast.error(res.message || 'Could not reach that device.');
          return;
        }

        setActiveOutgoing({
          requestId: res.requestId,
          targetSocketId: peer.socketId,
          targetDeviceName: peer.deviceName,
          files: filesToSend,
          accepted: false,
          dispatched: false,
        });
        toast.info(`Waiting for ${peer.deviceName} to accept...`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to start Easy Share transfer.');
      }
    },
    [createRoom, leaveRoom]
  );

  const handleSelectPeer = (peer: EasyShareNearbyPeer) => {
    if (stagedFiles.length > 0) {
      void initiateSendToPeer(peer, stagedFiles);
      return;
    }
    // No files staged yet -> open file picker directly for this peer (AirDrop / Quick Share style)
    pendingPeerForPickerRef.current = peer;
    quickFileInputRef.current?.click();
  };

  const handleQuickPickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) {
      pendingPeerForPickerRef.current = null;
      return;
    }
    const targetPeer = pendingPeerForPickerRef.current;
    pendingPeerForPickerRef.current = null;
    if (targetPeer) {
      void initiateSendToPeer(targetPeer, picked);
    } else {
      setStagedFiles((prev) => [...prev, ...picked]);
    }
  };

  const handleAcceptIncoming = async (req: EasyShareIncomingRequest) => {
    setAcceptingIncoming(true);
    try {
      const res = await emitWithAck<{
        ok: boolean;
        roomCode?: string;
        joinToken?: string;
        fromSocketId?: string;
        message?: string;
      }>(getSocket(), 'easy:accept-request', { requestId: req.requestId });

      if (!res.ok || !res.roomCode || !res.joinToken) {
        toast.error(res.message || 'Transfer request expired.');
        setIncomingRequest(null);
        return;
      }

      setAcceptedEasySenderId(res.fromSocketId || req.fromSocketId);
      await joinRoom({ roomCode: res.roomCode, joinToken: res.joinToken });
      setIncomingRequest(null);
      toast.success(`Connected to ${req.fromDeviceName} — receiving encrypted files`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not accept transfer.');
    } finally {
      setAcceptingIncoming(false);
    }
  };

  const handleDeclineIncoming = async (req: EasyShareIncomingRequest) => {
    setIncomingRequest(null);
    await emitWithAck(getSocket(), 'easy:decline-request', { requestId: req.requestId }).catch(
      () => {}
    );
  };

  const handleDropFilesOnPool = useCallback((files: File[]) => {
    setStagedFiles((prev) => [...prev, ...files]);
    toast.success(
      `Ready to send ${files.length} ${files.length === 1 ? 'file' : 'files'} — tap a nearby device`
    );
  }, []);

  const { getRootProps, getInputProps, isDragActive, open: openDropzonePicker } = useDropzone({
    noClick: true,
    onDrop: handleDropFilesOnPool,
  });

  const handleApplyWavePin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeClientWavePin(waveInput);
    if (cleaned.length < 4) {
      toast.error('Wave Pin must be 4–6 letters or numbers.');
      return;
    }
    setWaveGroup(cleaned);
    setWaveInput(cleaned);
    setSearchParams({ wave: cleaned }, { replace: true });
    toast.success(`Joined Wave Pin ${cleaned}`);
  };

  const handleGenerateWavePin = () => {
    const pin = generateWavePin(4);
    setWaveGroup(pin);
    setWaveInput(pin);
    setSearchParams({ wave: pin }, { replace: true });
    toast.success(`Wave Pin ${pin} active — enter this on your other device`);
  };

  const handleClearWavePin = () => {
    setWaveGroup('');
    setWaveInput('');
    setSearchParams({}, { replace: true });
  };

  const handleCopyEasyShareLink = async () => {
    const url = new URL('/easy-share', window.location.origin);
    if (waveGroup.length >= 4) {
      url.searchParams.set('wave', waveGroup);
    }
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedLink(true);
      toast.success('Easy Share link copied');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error('Unable to copy link');
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim().slice(0, 40);
    if (!cleaned) return;
    await updateSettings({ deviceName: cleaned });
    setEditingName(false);
    toast.success(`Radar name updated to ${cleaned}`);
  };

  const handleOpenFullRoom = async () => {
    if (room) {
      navigate(getRoomRoute(room.code, 'transfers'));
      return;
    }
    if (creatingFullRoom) return;
    setCreatingFullRoom(true);
    try {
      const created = await createRoom();
      navigate(getRoomRoute(created.code, 'transfers'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to start room.');
    } finally {
      setCreatingFullRoom(false);
    }
  };

  // Compute live visual status per orbiting peer on the radar
  const peerVisualState = useMemo(() => {
    const map: Record<string, PeerTransferVisualState> = {};

    if (activeOutgoing && !activeOutgoing.dispatched) {
      map[activeOutgoing.targetSocketId] = {
        status: activeOutgoing.accepted ? 'sending' : 'waiting',
        progressPct: 0,
      };
    }

    for (const peer of nearbyPeers) {
      const peerTransfers = transfers.filter((t) => t.peerId === peer.socketId);
      if (peerTransfers.length === 0) continue;

      const active = peerTransfers.filter(
        (t) => t.status === 'transferring' || t.status === 'verifying' || t.status === 'queued'
      );
      if (active.length > 0) {
        const total = active.reduce((sum, t) => sum + Math.max(1, t.fileSize), 0);
        const done = active.reduce((sum, t) => sum + t.bytesTransferred, 0);
        const pct = Math.min(100, Math.round((done / total) * 100));
        map[peer.socketId] = {
          status: active[0].direction === 'outgoing' ? 'sending' : 'receiving',
          progressPct: pct,
        };
      } else if (peerTransfers.some((t) => t.status === 'completed')) {
        map[peer.socketId] = { status: 'completed', progressPct: 100 };
      }
    }

    return map;
  }, [activeOutgoing, nearbyPeers, transfers]);

  const stagedTotalBytes = useMemo(
    () => stagedFiles.reduce((sum, f) => sum + f.size, 0),
    [stagedFiles]
  );

  const previewableTransfers = useMemo(
    () => transfers.filter((t) => t.status === 'completed' && Boolean(t.blobUrl)),
    [transfers]
  );

  return (
    <div className="min-h-dvh bg-[#FAFDF2] text-[#1B2D5B] flex flex-col">
      {/* Hidden quick-pick file input when user taps a peer directly */}
      <input
        ref={quickFileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleQuickPickerChange}
      />

      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#324E90]/12">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <Link to="/" aria-label="SHAREX Home" className="shrink-0">
            <SharexLogo />
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4A628A]"
          >
            <Link
              to="/"
              className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0"
            >
              Home
            </Link>
            <Link
              to="/easy-share"
              aria-current="page"
              className="text-[#324E90] font-semibold underline underline-offset-4 decoration-[#53A2C7] decoration-2 whitespace-nowrap shrink-0"
            >
              Easy Share
            </Link>
            <Link
              to="/join"
              className="hover:text-[#324E90] transition-colors whitespace-nowrap shrink-0"
            >
              Join Room
            </Link>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={creatingFullRoom}
              onClick={() => void handleOpenFullRoom()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#324E90] text-[#FBFDD8] text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <span>{room ? 'Open Room' : creatingFullRoom ? 'Starting...' : 'Full Room'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-5 sm:px-8 py-6 sm:py-9 space-y-6">
        {/* Compact Header Strip */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[#4A628A]">
              <Link
                to="/"
                className="inline-flex items-center gap-1 hover:text-[#324E90] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Home</span>
              </Link>
              <span aria-hidden="true" className="text-[#53A2C7]">
                ·
              </span>
              <span className="inline-flex items-center gap-1 text-[#324E90] font-semibold">
                <Waves className="w-3.5 h-3.5 text-[#53A2C7]" />
                <span>No sign-in required</span>
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-[#53A2C7]">
                ·
              </span>
              <span className="w-full sm:w-auto">End-to-end encrypted</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1B2D5B] text-balance">
              Easy Share Wave Radar
            </h1>
          </div>

          {/* Device Identity & Visibility Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {editingName ? (
              <form onSubmit={handleSaveName} className="flex items-center gap-2">
                <label htmlFor="easy-device-name" className="sr-only">
                  Device name
                </label>
                <input
                  id="easy-device-name"
                  type="text"
                  maxLength={40}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-white border border-[#324E90]/35 text-sm text-[#1B2D5B] w-44 focus:outline-none focus:border-[#324E90]"
                  autoFocus
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-3 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73]"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(settings.deviceName);
                    setEditingName(false);
                  }}
                  aria-label="Cancel rename"
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-white border border-[#324E90]/20 text-[#4A628A] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setEditingName(true)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-[#324E90]/18 text-sm font-medium text-[#1B2D5B] inline-flex items-center gap-2 hover:border-[#324E90]/45 transition-colors whitespace-nowrap"
              >
                <span className="truncate max-w-[150px]">{settings.deviceName}</span>
                <Edit3 className="w-3.5 h-3.5 text-[#53A2C7] shrink-0" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              aria-pressed={visible}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                visible
                  ? 'bg-[#CFD661]/45 border-[#324E90]/25 text-[#1B2D5B] hover:bg-[#CFD661]/65'
                  : 'bg-white border-[#324E90]/18 text-[#4A628A] hover:text-[#1B2D5B]'
              }`}
            >
              {visible ? (
                <Eye className="w-4 h-4 text-[#324E90]" />
              ) : (
                <EyeOff className="w-4 h-4 text-[#4A628A]" />
              )}
              <span>{visible ? 'Visible Nearby' : 'Hidden'}</span>
            </button>
          </div>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Interactive Wave-Pool Radar + Cross-Network Wave Pin */}
          <div className="lg:col-span-7 space-y-4">
            <WavePoolRadar
              selfDeviceName={settings.deviceName}
              selfDeviceType={deviceType}
              visible={visible}
              socketConnected={socketConnected}
              peers={nearbyPeers}
              stagedFileCount={stagedFiles.length}
              peerVisualState={peerVisualState}
              onSelectPeer={handleSelectPeer}
              onDropFilesOnPeer={(peer, files) => void initiateSendToPeer(peer, files)}
              onDropFilesOnPool={handleDropFilesOnPool}
              onPing={() => void handlePing()}
            />

            {/* Cross-Network Wave Pin Bar (for cellular / different Wi-Fi pairing without sign-in) */}
            <div className="rounded-2xl bg-white border border-[#324E90]/16 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5 min-w-0">
                <p className="text-sm font-semibold text-[#1B2D5B] flex items-center gap-2">
                  <Radio className="w-4 h-4 text-[#53A2C7] shrink-0" />
                  <span>Different Wi-Fi or 5G? Pair with a Wave Pin</span>
                </p>
                <p className="text-xs text-[#4A628A]">
                  {waveGroup
                    ? `Active Wave Pin: ${waveGroup} — devices entering this pin appear on your radar.`
                    : 'Devices on the same Wi-Fi appear automatically. Use a 4-character pin across networks.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <form onSubmit={handleApplyWavePin} className="flex items-center gap-2">
                  <label htmlFor="wave-pin-input" className="sr-only">
                    Wave Pin
                  </label>
                  <input
                    id="wave-pin-input"
                    type="text"
                    value={waveInput}
                    onChange={(e) => setWaveInput(normalizeClientWavePin(e.target.value))}
                    placeholder="e.g. K7P9"
                    maxLength={6}
                    className="h-10 w-32 px-3 rounded-xl bg-[#FAFDF2] border border-[#324E90]/25 font-mono text-xs tracking-wider uppercase text-[#1B2D5B] focus:outline-none focus:border-[#324E90]"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73] whitespace-nowrap"
                  >
                    Join Pin
                  </button>
                </form>

                {waveGroup ? (
                  <button
                    type="button"
                    onClick={handleClearWavePin}
                    className="min-h-[40px] px-3 rounded-xl bg-white border border-[#324E90]/20 text-xs font-medium text-[#4A628A] hover:text-[#1B2D5B] whitespace-nowrap"
                  >
                    Leave Pin
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleGenerateWavePin}
                    className="min-h-[40px] px-3 rounded-xl bg-[#FBFDD8] border border-[#324E90]/20 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] whitespace-nowrap"
                  >
                    New Pin
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyEasyShareLink()}
                  className="min-h-[40px] px-3 rounded-xl bg-white border border-[#324E90]/20 text-xs font-medium text-[#324E90] hover:border-[#324E90] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Quick Drop Tray & Live Transfers */}
          <div className="lg:col-span-5 space-y-5">
            {/* Quick Drop Tray */}
            <section
              {...getRootProps()}
              aria-label="Quick drop files"
              className={`rounded-2xl bg-white border p-5 space-y-4 transition-colors ${
                isDragActive
                  ? 'border-[#324E90] bg-[#FBFDD8]/50'
                  : 'border-[#324E90]/16'
              }`}
            >
              <input {...getInputProps()} />
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-[#1B2D5B]">
                    Quick Drop Tray
                  </h2>
                  <p className="text-xs text-[#4A628A]">
                    Select files here, then tap any device on the wave radar
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openDropzonePicker}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73] active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                >
                  <FileUp className="w-4 h-4 text-[#CFD661]" />
                  <span>Add Files</span>
                </button>
              </div>

              {stagedFiles.length === 0 ? (
                <div
                  onClick={openDropzonePicker}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openDropzonePicker();
                    }
                  }}
                  className="rounded-xl border border-dashed border-[#324E90]/25 bg-[#FAFDF2] px-4 py-7 text-center cursor-pointer hover:border-[#324E90] transition-colors space-y-1.5"
                >
                  <p className="text-sm font-semibold text-[#1B2D5B]">
                    Drop photos, videos, or documents here
                  </p>
                  <p className="text-xs text-[#4A628A]">
                    Or tap a device bubble on the radar to pick and send right away
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-[#4A628A]">
                    <span>
                      {stagedFiles.length} {stagedFiles.length === 1 ? 'file' : 'files'} queued ·{' '}
                      <span className="font-mono text-[#324E90] tabular-nums">
                        {formatBytes(stagedTotalBytes)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setStagedFiles([])}
                      className="text-[#4A628A] hover:text-red-700 font-medium"
                    >
                      Clear all
                    </button>
                  </div>

                  <ul className="divide-y divide-[#324E90]/10 border border-[#324E90]/12 rounded-xl bg-[#FAFDF2] px-3 max-h-48 overflow-y-auto">
                    {stagedFiles.map((file, idx) => (
                      <li
                        key={`${file.name}-${file.size}-${idx}`}
                        className="py-2.5 flex items-center justify-between gap-2 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#1B2D5B] truncate text-xs sm:text-sm">
                            {file.name}
                          </p>
                          <p className="font-mono text-[11px] text-[#4A628A] tabular-nums">
                            {formatBytes(file.size)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${file.name}`}
                          onClick={() =>
                            setStagedFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="min-w-[36px] min-h-[36px] rounded-lg text-[#4A628A] hover:text-red-700 hover:bg-white flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </li>
                    ))}
                  </ul>

                  {nearbyPeers.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-xs font-medium text-[#4A628A]">Quick send to:</p>
                      <div className="flex flex-wrap gap-2">
                        {nearbyPeers.map((peer) => (
                          <button
                            key={peer.socketId}
                            type="button"
                            onClick={() => void initiateSendToPeer(peer, stagedFiles)}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#CFD661] text-[#1B2D5B] border border-[#324E90]/25 text-xs font-bold hover:bg-[#c3cb4f] transition-colors whitespace-nowrap"
                          >
                            Send to {peer.deviceName}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Live Transfers & Received Files */}
            <section
              aria-label="Recent Easy Share transfers"
              className="rounded-2xl bg-white border border-[#324E90]/16 p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-bold text-[#1B2D5B]">
                  Live Transfers
                </h2>
                <span className="inline-flex items-center gap-1.5 text-xs text-[#4A628A]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#53A2C7]" />
                  <span>AES-256-GCM</span>
                </span>
              </div>

              {activeOutgoing && !activeOutgoing.dispatched && (
                <div className="rounded-xl bg-[#FBFDD8]/75 border border-[#53A2C7]/50 p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1B2D5B] truncate">
                      {activeOutgoing.accepted
                        ? `Establishing encrypted link with ${activeOutgoing.targetDeviceName}...`
                        : `Waiting for ${activeOutgoing.targetDeviceName} to accept`}
                    </p>
                    <p className="text-[11px] text-[#4A628A]">
                      {activeOutgoing.files.length}{' '}
                      {activeOutgoing.files.length === 1 ? 'file' : 'files'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void emitWithAck(getSocket(), 'easy:decline-request', {
                        requestId: activeOutgoing.requestId,
                      }).catch(() => {});
                      void leaveRoom();
                      setActiveOutgoing(null);
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-white border border-[#324E90]/20 text-xs font-medium text-[#4A628A] hover:text-[#1B2D5B] shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {transfers.length === 0 ? (
                <p className="text-xs text-[#4A628A] py-4 text-center">
                  Sent and received files will appear here with instant preview and download.
                </p>
              ) : (
                <ul className="divide-y divide-[#324E90]/10">
                  {transfers.map((item) => {
                    const pct =
                      item.fileSize > 0
                        ? Math.min(100, Math.round((item.bytesTransferred / item.fileSize) * 100))
                        : item.status === 'completed'
                          ? 100
                          : 0;

                    return (
                      <li key={item.id} className="py-3 space-y-2 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileTypeBadge category={item.category} />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#1B2D5B] truncate">
                                {item.fileName}
                              </p>
                              <p className="text-xs text-[#4A628A] tabular-nums">
                                {item.direction === 'outgoing' ? 'To' : 'From'} {item.peerName} ·{' '}
                                {formatBytes(item.fileSize)}
                                {item.status === 'transferring' && item.speedBytesPerSec > 0
                                  ? ` · ${formatSpeed(item.speedBytesPerSec)}`
                                  : ''}
                              </p>
                            </div>
                          </div>

                          {item.status === 'completed' && item.blobUrl ? (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPreviewItem(item)}
                                className="min-h-[36px] px-2.5 rounded-lg bg-[#FAFDF2] border border-[#324E90]/20 text-xs font-semibold text-[#324E90] hover:border-[#324E90]"
                              >
                                View
                              </button>
                              <button
                                type="button"
                                aria-label={`Download ${item.fileName}`}
                                onClick={() => triggerFileDownload(item.blobUrl!, item.fileName)}
                                className="min-h-[36px] min-w-[36px] rounded-lg bg-[#324E90] text-[#FBFDD8] flex items-center justify-center hover:bg-[#263D73]"
                              >
                                <Download className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <span className="font-mono text-xs font-semibold text-[#324E90] tabular-nums shrink-0">
                              {item.status === 'completed'
                                ? 'Done'
                                : item.status === 'failed'
                                  ? 'Failed'
                                  : item.status === 'cancelled'
                                    ? 'Cancelled'
                                    : `${pct}%`}
                            </span>
                          )}
                        </div>

                        {(item.status === 'transferring' || item.status === 'verifying') && (
                          <div className="h-1.5 w-full rounded-full bg-[#324E90]/12 overflow-hidden">
                            <div
                              className="h-full bg-[#324E90] rounded-full transition-[width] duration-150"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      </main>

      <IncomingEasyShareModal
        request={incomingRequest}
        accepting={acceptingIncoming}
        onAccept={(req) => void handleAcceptIncoming(req)}
        onDecline={(req) => void handleDeclineIncoming(req)}
      />

      <MediaPreviewModal
        item={previewItem}
        allItems={previewableTransfers}
        onSelectItem={setPreviewItem}
        onClose={() => setPreviewItem(null)}
      />
    </div>
  );
}
