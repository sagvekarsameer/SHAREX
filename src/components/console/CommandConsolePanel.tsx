import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CornerDownLeft,
  Laptop,
  Lock,
  ShieldCheck,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useSharex } from '../../contexts/SharexContext';

interface ConsoleHistoryLine {
  id: string;
  targetLabel: string;
  cwd: string;
  command: string;
  output: string;
  ok: boolean;
  latencyMs?: number;
}

const QUICK_COMMANDS = ['help', 'ls', 'tree', 'info', 'peers', 'ping'] as const;

export function CommandConsolePanel() {
  const navigate = useNavigate();
  const { room, selfPeerId, peerLinks, settings, updateSettings, runConsoleCommand } = useSharex();

  const [target, setTarget] = useState<'local' | string>('local');
  const [cwdByTarget, setCwdByTarget] = useState<Record<string, string>>({ local: '' });
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [lines, setLines] = useState<ConsoleHistoryLine[]>([
    {
      id: 'welcome',
      targetLabel: 'SHAREX',
      cwd: '',
      command: 'status',
      output:
        'Sandboxed cross-device console ready (PC & Mobile).\nAll remote commands travel end-to-end encrypted and stay strictly inside your shared workspace.\nType "help" or tap a quick command below.',
      ok: true,
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const connectedPeers = useMemo(() => {
    if (!room) return [];
    return room.peers.filter((p) => {
      if (p.id === selfPeerId) return false;
      const link = peerLinks[p.id];
      return Boolean(link && link.encryptionReady && (link.status === 'connected' || link.status === 'relay'));
    });
  }, [room, selfPeerId, peerLinks]);

  useEffect(() => {
    if (target !== 'local' && !connectedPeers.some((p) => p.id === target)) {
      setTarget('local');
    }
  }, [target, connectedPeers]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lines]);

  const activeTargetLabel = useMemo(() => {
    if (target === 'local') return settings.deviceName;
    return connectedPeers.find((p) => p.id === target)?.deviceName || 'Remote Device';
  }, [target, settings.deviceName, connectedPeers]);

  const currentCwd = cwdByTarget[target] || '';

  const executeCommand = async (rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed || running) return;

    const lower = trimmed.toLowerCase();
    if (lower === 'clear' || lower === 'cls') {
      setLines([]);
      setInput('');
      return;
    }

    if (lower === 'vault' || lower === 'chamber' || lower === 'secret') {
      setInput('');
      navigate('/vault/drive');
      return;
    }

    if (lower === 'cms' || lower === 'crm' || lower === 'admin') {
      setInput('');
      navigate('/cms/devices');
      return;
    }

    setCommandHistory((prev) => [trimmed, ...prev.slice(0, 49)]);
    setHistoryIndex(-1);
    setInput('');
    setRunning(true);

    try {
      const result = await runConsoleCommand(target, trimmed, currentCwd);
      setCwdByTarget((prev) => ({ ...prev, [target]: result.cwd }));
      setLines((prev) => [
        ...prev.slice(-80),
        {
          id: `line_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          targetLabel: activeTargetLabel,
          cwd: currentCwd,
          command: trimmed,
          output: result.output,
          ok: result.ok,
          latencyMs: result.latencyMs,
        },
      ]);
    } finally {
      setRunning(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeCommand(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (commandHistory.length === 0) return;
      const next = Math.min(commandHistory.length - 1, historyIndex + 1);
      setHistoryIndex(next);
      setInput(commandHistory[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIndex <= 0) {
        setHistoryIndex(-1);
        setInput('');
      } else {
        const next = historyIndex - 1;
        setHistoryIndex(next);
        setInput(commandHistory[next]);
      }
    }
  };

  return (
    <section
      aria-label="Cross-Device Command Console"
      className="rounded-2xl bg-white border border-[#324E90]/18 p-5 sm:p-6 space-y-4"
    >
      {/* Header & Remote Permission Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#1B2D5B] flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#324E90]" />
            Command Console
          </h2>
          <p className="text-xs text-[#4A628A] mt-0.5">
            Run sandboxed file &amp; session commands on PC or mobile over AES-256-GCM
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1B2D5B] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={settings.allowRemoteCommands}
            onChange={(e) => void updateSettings({ allowRemoteCommands: e.target.checked })}
            className="h-4 w-4 accent-[#324E90] rounded cursor-pointer"
          />
          <span>Allow remote access</span>
        </label>
      </div>

      {/* Target Selector (This Device vs Connected Remote Peers) */}
      <div className="flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Select command target device"
          className="flex items-center gap-1 p-1 rounded-xl bg-[#FBFDD8] border border-[#324E90]/18 overflow-x-auto flex-1"
        >
          <button
            role="tab"
            type="button"
            aria-selected={target === 'local'}
            onClick={() => setTarget('local')}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              target === 'local'
                ? 'bg-[#324E90] text-[#FBFDD8]'
                : 'text-[#4A628A] hover:text-[#1B2D5B]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>This Device</span>
          </button>

          {connectedPeers.map((peer) => {
            const Icon =
              peer.deviceType === 'mobile'
                ? Smartphone
                : peer.deviceType === 'tablet'
                ? Tablet
                : Laptop;
            const selected = target === peer.id;
            return (
              <button
                key={peer.id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setTarget(peer.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  selected
                    ? 'bg-[#324E90] text-[#FBFDD8]'
                    : 'text-[#4A628A] hover:text-[#1B2D5B]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="max-w-[140px] truncate">{peer.deviceName}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setLines([])}
          aria-label="Clear console output"
          className="min-h-[38px] min-w-[38px] rounded-xl bg-[#FBFDD8] border border-[#324E90]/20 text-[#4A628A] hover:text-[#324E90] flex items-center justify-center shrink-0"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Royal Indigo Terminal Surface */}
      <div className="rounded-xl bg-[#1B2D5B] border border-[#324E90] overflow-hidden text-[#FBFDD8]">
        {/* Terminal Status Bar */}
        <div className="px-3.5 py-2 bg-[#324E90] border-b border-[#53A2C7]/30 flex items-center justify-between gap-2 text-[11px] font-mono">
          <span className="inline-flex items-center gap-1.5 truncate">
            <Lock className="w-3 h-3 text-[#CFD661] shrink-0" />
            <span className="truncate">
              {activeTargetLabel}:/{currentCwd}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-[#CFD661] shrink-0">
            <ShieldCheck className="w-3 h-3" />
            Sandboxed
          </span>
        </div>

        {/* Scrollable Terminal Log */}
        <div
          ref={scrollRef}
          data-testid="console-output"
          onClick={() => inputRef.current?.focus()}
          className="p-4 h-64 sm:h-72 overflow-y-auto font-mono text-xs leading-relaxed space-y-3 cursor-text"
        >
          {lines.map((line) => (
            <div key={line.id} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="break-all">
                  <span className="text-[#CFD661] font-semibold">{line.targetLabel}</span>
                  <span className="text-[#53A2C7]">:/{line.cwd}</span>
                  <span className="text-[#FBFDD8]/70"> $ </span>
                  <span className="text-white font-semibold">{line.command}</span>
                </div>
                {typeof line.latencyMs === 'number' && (
                  <span className="text-[10px] text-[#53A2C7] tabular-nums shrink-0">
                    {line.latencyMs}ms
                  </span>
                )}
              </div>
              {line.output && (
                <pre
                  className={`whitespace-pre-wrap break-words pl-2 ${
                    line.ok ? 'text-[#FBFDD8]/90' : 'text-amber-300'
                  }`}
                >
                  {line.output}
                </pre>
              )}
            </div>
          ))}
        </div>

        {/* Mobile-Friendly Quick Command Bar */}
        <div className="px-3 py-2 bg-[#23396F] border-t border-[#53A2C7]/25 flex items-center gap-1.5 overflow-x-auto">
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              disabled={running}
              onClick={() => void executeCommand(cmd)}
              className="min-h-[34px] px-2.5 py-1 rounded-md bg-[#1B2D5B] border border-[#53A2C7]/35 text-[#FBFDD8] hover:border-[#CFD661] hover:text-[#CFD661] font-mono text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              {cmd}
            </button>
          ))}
        </div>

        {/* Command Prompt Input */}
        <form
          onSubmit={handleSubmit}
          className="px-3 py-2.5 bg-[#16254C] border-t border-[#53A2C7]/30 flex items-center gap-2"
        >
          <span className="font-mono text-xs font-bold text-[#CFD661] shrink-0" aria-hidden="true">
            $
          </span>
          <label htmlFor="sharex-console-input" className="sr-only">
            Enter sandboxed command
          </label>
          <input
            ref={inputRef}
            id="sharex-console-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={running}
            autoComplete="off"
            spellCheck={false}
            placeholder={
              target === 'local'
                ? 'Type ls, tree, info, cat <file>...'
                : `Run command on ${activeTargetLabel}...`
            }
            className="flex-1 min-w-0 h-10 bg-transparent text-xs sm:text-sm font-mono text-white placeholder:text-[#FBFDD8]/45 focus:outline-none"
          />
          <button
            type="submit"
            disabled={running || !input.trim()}
            aria-label="Run command"
            className="min-h-[38px] px-3 rounded-lg bg-[#CFD661] text-[#1B2D5B] text-xs font-bold inline-flex items-center gap-1 hover:bg-[#c4cc50] disabled:opacity-45 shrink-0"
          >
            <CornerDownLeft className="w-3.5 h-3.5" />
            <span>Run</span>
          </button>
        </form>
      </div>
    </section>
  );
}
