import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Camera, Keyboard, Laptop, Smartphone, Tablet, Wifi, X } from 'lucide-react';
import { formatRoomCode, isValidRoomCode, parseShareUrl } from '../../utils/protocol';
import { useSharex } from '../../contexts/SharexContext';
import { createClientLogger } from '../../utils/logger';

const qrLog = createClientLogger('qr');

interface QrScannerModalProps {
  open: boolean;
  initialMode?: 'code' | 'scan';
  onClose: () => void;
  onJoinSubmitted: (params: {
    roomCode: string;
    joinToken?: string;
    hostFingerprint?: string;
  }) => Promise<void>;
}

export function QrScannerModal({
  open,
  initialMode = 'code',
  onClose,
  onJoinSubmitted,
}: QrScannerModalProps) {
  const { socketConnected, nearbyRooms, refreshNearbyRooms } = useSharex();
  const [mode, setMode] = useState<'code' | 'scan'>(initialMode);
  const [codeInput, setCodeInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  const scannerContainerId = useId().replace(/:/g, '');
  const scannerRef = useRef<{
    stop: () => Promise<void>;
    clear: () => void;
    getState?: () => number;
    isScanning?: boolean;
  } | null>(null);

  const safeStopAndClear = (
    scanner: {
      stop: () => Promise<void>;
      clear: () => void;
      getState?: () => number;
      isScanning?: boolean;
    } | null
  ) => {
    if (!scanner) return;
    const clearSafely = () => {
      try {
        scanner.clear();
      } catch {
        // Ignore DOM cleanup errors if element already unmounted
      }
    };

    try {
      // Html5QrcodeScannerState: NOT_STARTED=1, SCANNING=2, PAUSED=3
      const state = typeof scanner.getState === 'function' ? scanner.getState() : undefined;
      const canStop =
        typeof state === 'number'
          ? state === 2 || state === 3
          : Boolean(scanner.isScanning);

      if (canStop) {
        qrLog.info('Stopping active QR camera scanner');
        Promise.resolve(scanner.stop())
          .catch(() => {})
          .finally(clearSafely);
      } else {
        clearSafely();
      }
    } catch {
      clearSafely();
    }
  };

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      setCameraError(null);
      if (socketConnected) {
        void refreshNearbyRooms();
      }
    }
  }, [open, initialMode, socketConnected, refreshNearbyRooms]);

  useEffect(() => {
    if (!open || mode !== 'scan') {
      return;
    }

    let cancelled = false;
    let handledDecode = false;

    async function startScanner() {
      setCameraError(null);
      qrLog.info('Starting QR camera scanner');
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;
        const el = document.getElementById(scannerContainerId);
        if (!el) return;

        const scanner = new Html5Qrcode(scannerContainerId);
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (handledDecode) return;
            const parsed = parseShareUrl(decodedText);
            if (parsed.roomCode) {
              handledDecode = true;
              qrLog.info('Decoded SHAREX QR room code', { roomCode: parsed.roomCode });
              scannerRef.current = null;
              safeStopAndClear(scanner);
              setCameraActive(false);
              void handleJoin(parsed.roomCode, parsed.joinToken, parsed.hostFingerprint);
            }
          },
          () => {}
        );

        if (cancelled) {
          scannerRef.current = null;
          safeStopAndClear(scanner);
          return;
        }
        qrLog.info('QR camera stream active');
        setCameraActive(true);
      } catch (err) {
        scannerRef.current = null;
        if (!cancelled) {
          const isPermissionError =
            err instanceof Error && /permission|denied|notallowed/i.test(err.message);
          qrLog.info('QR camera unavailable; offering manual code fallback', {
            permissionDenied: isPermissionError,
          });
          setCameraActive(false);
          setCameraError(
            isPermissionError
              ? 'Camera permission was denied. Enter the 6-character room code manually instead.'
              : 'Camera is unavailable on this device. Enter the room code or paste a share link below.'
          );
        }
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      const s = scannerRef.current;
      scannerRef.current = null;
      setCameraActive(false);
      safeStopAndClear(s);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, scannerContainerId]);

  const handleJoin = async (
    rawCode: string,
    joinToken?: string,
    hostFingerprint?: string
  ) => {
    setError(null);
    const parsed = parseShareUrl(rawCode);
    const finalCode = parsed.roomCode;
    if (!finalCode || !isValidRoomCode(finalCode)) {
      setError('Enter a valid 6-character room code (e.g. K7P-9MX) or a SHAREX share link.');
      return;
    }

    setSubmitting(true);
    try {
      await onJoinSubmitted({
        roomCode: finalCode,
        joinToken: joinToken || parsed.joinToken,
        hostFingerprint: hostFingerprint || parsed.hostFingerprint,
      });
      setCodeInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to that room.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    void handleJoin(codeInput);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#1B2D5B]/55 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full sm:max-w-md bg-white border border-[#324E90]/25 rounded-t-3xl sm:rounded-2xl p-6 shadow-2xl text-[#1B2D5B]"
          >
            <div className="w-10 h-1 rounded-full bg-[#324E90]/25 mx-auto mb-4 sm:hidden" />

            <div className="flex items-center justify-between mb-5">
              <h2 id="join-modal-title" className="text-lg font-semibold text-[#1B2D5B]">
                Connect to a room
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close connect dialog"
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#4A628A] hover:text-[#1B2D5B] hover:bg-[#FBFDD8] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#FBFDD8] border border-[#324E90]/20 mb-5">
              <button
                type="button"
                onClick={() => setMode('code')}
                className={`min-h-[40px] flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  mode === 'code'
                    ? 'bg-[#324E90] text-[#FBFDD8]'
                    : 'text-[#4A628A] hover:text-[#1B2D5B]'
                }`}
              >
                <Keyboard className="w-4 h-4" />
                Enter Code
              </button>
              <button
                type="button"
                onClick={() => setMode('scan')}
                className={`min-h-[40px] flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  mode === 'scan'
                    ? 'bg-[#324E90] text-[#FBFDD8]'
                    : 'text-[#4A628A] hover:text-[#1B2D5B]'
                }`}
              >
                <Camera className="w-4 h-4" />
                Scan QR
              </button>
            </div>

            {mode === 'code' ? (
              <form onSubmit={handleSubmitForm} className="space-y-4">
                <div>
                  <label
                    htmlFor="sharex-room-code-input"
                    className="block text-sm font-medium text-[#4A628A] mb-2"
                  >
                    Room code or share link
                  </label>
                  <input
                    id="sharex-room-code-input"
                    type="text"
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    value={codeInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setError(null);
                      if (val.includes('http://') || val.includes('https://') || val.includes('/')) {
                        setCodeInput(val);
                      } else {
                        setCodeInput(formatRoomCode(val));
                      }
                    }}
                    placeholder="K7P-9MX"
                    className="w-full h-12 px-4 rounded-xl bg-[#FBFDD8]/75 border border-[#324E90]/25 text-[#1B2D5B] placeholder:text-[#4A628A]/50 font-mono text-lg tracking-widest text-center focus:border-[#324E90] focus:outline-none transition-colors"
                  />
                </div>

                {error && (
                  <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || !codeInput.trim()}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm hover:bg-[#263D73] disabled:opacity-50 transition-colors"
                >
                  {submitting ? 'Connecting...' : 'Join Room'}
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="relative rounded-xl overflow-hidden bg-[#FBFDD8] border border-[#324E90]/20 min-h-[240px] flex items-center justify-center">
                  <div id={scannerContainerId} className="w-full" />
                  {!cameraActive && !cameraError && (
                    <p className="text-sm text-[#4A628A] px-4 text-center">
                      Starting camera for QR scanning...
                    </p>
                  )}
                  {cameraError && (
                    <div className="p-5 text-center space-y-3">
                      <Camera className="w-8 h-8 text-[#53A2C7] mx-auto" />
                      <p className="text-sm text-[#4A628A] leading-relaxed">{cameraError}</p>
                      <button
                        type="button"
                        onClick={() => setMode('code')}
                        className="px-4 py-2 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73]"
                      >
                        Switch to Room Code
                      </button>
                    </div>
                  )}
                </div>
                {error && (
                  <p role="alert" className="text-xs text-red-700">
                    {error}
                  </p>
                )}
              </div>
            )}

            {/* Same-Network Nearby Discovery */}
            {nearbyRooms.length > 0 && (
              <div className="mt-6 pt-5 border-t border-[#324E90]/15">
                <div className="flex items-center justify-between mb-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4A628A]">
                    <Wifi className="w-3.5 h-3.5 text-[#53A2C7]" />
                    Nearby on this network
                  </span>
                  <button
                    type="button"
                    onClick={() => void refreshNearbyRooms()}
                    className="text-xs font-semibold text-[#324E90] hover:underline"
                  >
                    Refresh
                  </button>
                </div>
                <div className="space-y-2">
                  {nearbyRooms.map((nr) => {
                    const Icon =
                      nr.hostDeviceType === 'mobile'
                        ? Smartphone
                        : nr.hostDeviceType === 'tablet'
                        ? Tablet
                        : Laptop;
                    return (
                      <button
                        key={nr.code}
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleJoin(nr.code)}
                        className="w-full min-h-[52px] px-3.5 py-2.5 rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/20 hover:border-[#324E90] flex items-center justify-between text-left transition-colors"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="w-4 h-4 text-[#324E90] shrink-0" />
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-[#1B2D5B] truncate">
                              {nr.hostDeviceName}
                            </span>
                            <span className="block text-xs text-[#4A628A] font-mono tabular-nums">
                              {formatRoomCode(nr.code)} · {nr.peerCount}{' '}
                              {nr.peerCount === 1 ? 'device' : 'devices'}
                            </span>
                          </span>
                        </span>
                        <span className="text-xs font-bold text-[#324E90] shrink-0 ml-3">
                          Connect
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
