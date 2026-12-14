import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { SharexLogo } from '../components/common/SharexLogo';
import { AccountHeaderControl } from '../components/auth/AccountHeaderControl';
import { AppBackForwardControls } from '../contexts/AppNavigationContext';
import { useSharex } from '../contexts/SharexContext';
import { createClientLogger } from '../utils/logger';
import { formatRoomCode, isValidRoomCode } from '../utils/protocol';
import { getRoomRoute } from '../utils/routeHistory';

const log = createClientLogger('join');

export function JoinPage() {
  const { code: routeCode } = useParams<{ code?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { joinRoom } = useSharex();

  const [codeInput, setCodeInput] = useState(routeCode ? formatRoomCode(routeCode) : '');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(
    routeCode && !isValidRoomCode(routeCode)
      ? 'This join link has an invalid room code. Enter a 6-character code below.'
      : null
  );

  useEffect(() => {
    if (!routeCode || !isValidRoomCode(routeCode)) return;
    let cancelled = false;
    const token = searchParams.get('t') || undefined;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const fp = hashParams.get('fp') || undefined;

    log.info('Auto-joining room from invite link', {
      roomCode: formatRoomCode(routeCode),
      hasToken: Boolean(token),
      hasFingerprint: Boolean(fp),
    });

    setJoining(true);
    void joinRoom({ roomCode: routeCode, joinToken: token, expectedHostFingerprint: fp })
      .then((res) => {
        if (cancelled) return;
        navigate(getRoomRoute(res.status === 'joined' ? res.room.code : res.roomCode, 'transfers'), {
          replace: true,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Unable to join room.';
        log.warn('Auto-join failed', { message: msg });
        setError(msg);
        setJoining(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isValidRoomCode(codeInput)) {
      setError('Please enter a valid 6-character room code (e.g. K7P-9MX).');
      return;
    }
    setJoining(true);
    try {
      const res = await joinRoom({ roomCode: codeInput });
      navigate(getRoomRoute(res.status === 'joined' ? res.room.code : res.roomCode, 'transfers'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not join room.';
      log.warn('Manual room join failed', { message: msg });
      setError(msg);
      setJoining(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#FBFDD8] text-[#1B2D5B] flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-md bg-white border border-[#324E90]/20 rounded-2xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between mb-6 gap-2">
          <div className="flex items-center gap-2">
            <AppBackForwardControls />
            <SharexLogo compact />
          </div>
          <div className="flex items-center gap-2">
            <AccountHeaderControl compact />
            <button
              type="button"
              onClick={() => navigate('/')}
              className="text-xs font-medium text-[#4A628A] hover:text-[#324E90] inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Home
            </button>
          </div>
        </div>

        <h1 className="font-display text-xl font-semibold text-[#1B2D5B] mb-2">Join a SHAREX room</h1>
        <p className="text-sm text-[#4A628A] mb-6">
          Enter the 6-character code displayed on your other device to establish an encrypted link.
        </p>

        {joining ? (
          <div className="py-10 flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-7 h-7 text-[#324E90] animate-spin" />
            <p className="text-sm text-[#1B2D5B] font-medium">Connecting securely...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="join-page-code" className="block text-xs font-medium text-[#4A628A] mb-2">
                Room Code
              </label>
              <input
                id="join-page-code"
                type="text"
                autoFocus
                value={codeInput}
                onChange={(e) => {
                  setError(null);
                  setCodeInput(formatRoomCode(e.target.value));
                }}
                placeholder="K7P-9MX"
                className="w-full h-12 px-4 rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/25 text-[#1B2D5B] font-mono text-lg tracking-widest text-center focus:border-[#324E90] focus:outline-none"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={!codeInput.trim()}
              className="w-full min-h-[48px] rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm hover:bg-[#263D73] disabled:opacity-50"
            >
              Connect Device
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
