import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowUpRight,
  Clock,
  Layers,
  Pause,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useSharex } from '../../contexts/SharexContext';
import { formatBytes, formatEta, formatSpeed } from '../../utils/protocol';
import {
  computeQueueSummary,
  getQueueItemControls,
  selectActiveOutgoingSends,
} from '../../utils/transferQueue';
import { FileTypeBadge } from '../common/FileTypeIcon';

export function TransferQueuePanel() {
  const { transfers, pauseTransfer, resumeTransfer, cancelTransfer } = useSharex();

  const activeSends = useMemo(() => selectActiveOutgoingSends(transfers), [transfers]);
  const summary = useMemo(() => computeQueueSummary(activeSends), [activeSends]);

  const completedSendsCount = useMemo(
    () => transfers.filter((tx) => tx.direction === 'outgoing' && tx.status === 'completed').length,
    [transfers]
  );

  const handlePauseAll = () => {
    for (const tx of activeSends) {
      if (tx.status === 'transferring' || tx.status === 'queued') {
        pauseTransfer(tx.id);
      }
    }
  };

  const handleResumeAll = () => {
    for (const tx of activeSends) {
      if (tx.status === 'paused') {
        resumeTransfer(tx.id);
      }
    }
  };

  const handleCancelAll = () => {
    for (const tx of activeSends) {
      if (tx.status !== 'verifying') {
        cancelTransfer(tx.id);
      }
    }
  };

  // Calm compact strip when no outgoing P2P sends are currently active
  if (activeSends.length === 0) {
    return (
      <section
        aria-label="Active send queue"
        data-testid="active-send-queue"
        className="rounded-2xl bg-white border border-[#324E90]/14 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#FAFDF2] border border-[#324E90]/15 text-[#324E90] flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4 text-[#53A2C7]" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-xs sm:text-sm font-semibold text-[#1B2D5B]">
              Active Send Queue
            </h2>
            <p className="text-[11px] text-[#4A628A] leading-snug">
              Pause, resume, or cancel active transfers here
            </p>
          </div>
        </div>
        {completedSendsCount > 0 && (
          <span className="font-mono text-[11px] font-semibold text-[#324E90] tabular-nums shrink-0">
            {completedSendsCount} sent
          </span>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Active send queue"
      data-testid="active-send-queue"
      className="rounded-2xl bg-white border border-[#324E90]/22 shadow-xs overflow-hidden"
    >
      {/* Queue Header & Batch Controls */}
      <div className="px-4 sm:px-5 py-3.5 bg-[#FBFDD8]/70 border-b border-[#324E90]/15 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#324E90] text-[#CFD661] flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-semibold text-[#1B2D5B]">
                  Active Send Queue
                </h2>
                <span className="font-mono text-xs font-bold text-[#324E90] tabular-nums">
                  {summary.totalCount}
                </span>
              </div>
              <p className="text-xs text-[#4A628A] font-mono tabular-nums truncate">
                {summary.transferringCount > 0 && `${summary.transferringCount} sending`}
                {summary.pausedCount > 0 &&
                  `${summary.transferringCount > 0 ? ' · ' : ''}${summary.pausedCount} paused`}
                {summary.waitingCount > 0 &&
                  `${summary.transferringCount + summary.pausedCount > 0 ? ' · ' : ''}${summary.waitingCount} queued`}
                {summary.verifyingCount > 0 &&
                  `${summary.transferringCount + summary.pausedCount + summary.waitingCount > 0 ? ' · ' : ''}${summary.verifyingCount} verifying`}
                {summary.aggregateSpeedBytesPerSec > 0 &&
                  ` · ${formatSpeed(summary.aggregateSpeedBytesPerSec)}`}
                {summary.estimatedRemainingSeconds !== null &&
                  ` · ETA ${formatEta(summary.estimatedRemainingSeconds)}`}
              </p>
            </div>
          </div>

          {/* Batch Pause / Resume / Cancel Controls */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {summary.canPauseAll && (
              <button
                type="button"
                onClick={handlePauseAll}
                data-testid="queue-pause-all"
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white border border-[#324E90]/22 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Pause className="w-3.5 h-3.5 text-[#324E90]" />
                <span>Pause All</span>
              </button>
            )}
            {summary.canResumeAll && (
              <button
                type="button"
                onClick={handleResumeAll}
                data-testid="queue-resume-all"
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 text-[#CFD661]" />
                <span>Resume All</span>
              </button>
            )}
            {summary.canCancelAll && (
              <button
                type="button"
                onClick={handleCancelAll}
                data-testid="queue-cancel-all"
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel All</span>
              </button>
            )}
          </div>
        </div>

        {/* Aggregate Progress Rail */}
        <div className="space-y-1">
          <div className="w-full h-2 rounded-full bg-[#324E90]/15 overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-200 ${
                summary.transferringCount === 0 && summary.pausedCount > 0
                  ? 'bg-amber-500'
                  : 'bg-[#324E90]'
              }`}
              style={{ width: `${summary.overallPercent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-[#4A628A] tabular-nums">
            <span>
              {formatBytes(summary.transferredBytes)} / {formatBytes(summary.totalBytes)}
            </span>
            <span className="font-bold text-[#324E90]">{summary.overallPercent}% total</span>
          </div>
        </div>
      </div>

      {/* Individual Active Send Rows */}
      <div className="divide-y divide-[#324E90]/12" aria-live="polite">
        <AnimatePresence initial={false}>
          {activeSends.map((tx) => {
            const controls = getQueueItemControls(tx);
            const isPaused = tx.status === 'paused';
            const isVerifying = tx.status === 'verifying';
            const isWaiting = tx.status === 'queued' || tx.status === 'awaiting_approval';

            return (
              <motion.div
                key={tx.id}
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                data-testid="queue-send-item"
                className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <FileTypeBadge category={tx.category} fileName={tx.fileName} size="sm" />

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1B2D5B] truncate">
                          {tx.fileName}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#4A628A]">
                          <span className="inline-flex items-center gap-1">
                            <ArrowUpRight className="w-3 h-3 text-[#53A2C7]" />
                            To {tx.receiverName}
                          </span>
                          <span aria-hidden="true" className="text-[#53A2C7]">
                            ·
                          </span>
                          <span
                            className={`font-semibold ${
                              isPaused
                                ? 'text-amber-700'
                                : isVerifying
                                ? 'text-[#324E90]'
                                : 'text-[#4A628A]'
                            }`}
                          >
                            {isWaiting && <Clock className="w-3 h-3 inline mr-1 -mt-0.5" />}
                            {isVerifying && (
                              <ShieldCheck className="w-3 h-3 inline mr-1 -mt-0.5 text-[#53A2C7]" />
                            )}
                            {controls.stageLabel}
                          </span>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#324E90] tabular-nums shrink-0">
                        {controls.progressPercent}%
                      </span>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-[#324E90]/14 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-150 ${
                          isPaused
                            ? 'bg-amber-500'
                            : isVerifying
                            ? 'bg-[#CFD661]'
                            : 'bg-[#53A2C7]'
                        }`}
                        style={{ width: `${controls.progressPercent}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#4A628A] tabular-nums">
                      <span>
                        {formatBytes(tx.bytesTransferred)} / {formatBytes(tx.fileSize)}
                      </span>
                      <span>
                        {tx.status === 'transferring'
                          ? `${formatSpeed(tx.speedBytesPerSec)} · ETA ${formatEta(tx.etaSeconds)}`
                          : controls.stageLabel}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Per-Send Pause / Resume / Cancel Controls */}
                <div className="flex items-center gap-1.5 sm:shrink-0 justify-end">
                  {controls.canPause && (
                    <button
                      type="button"
                      onClick={() => pauseTransfer(tx.id)}
                      aria-label={`Pause ${tx.fileName}`}
                      data-testid={`queue-pause-${tx.id}`}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FAFDF2] border border-[#324E90]/22 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Pause className="w-3.5 h-3.5 text-[#324E90]" />
                      <span>Pause</span>
                    </button>
                  )}

                  {controls.canResume && (
                    <button
                      type="button"
                      onClick={() => resumeTransfer(tx.id)}
                      aria-label={`Resume ${tx.fileName}`}
                      data-testid={`queue-resume-${tx.id}`}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold hover:bg-[#263D73] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 text-[#CFD661]" />
                      <span>Resume</span>
                    </button>
                  )}

                  {controls.canCancel && (
                    <button
                      type="button"
                      onClick={() => cancelTransfer(tx.id)}
                      aria-label={`Cancel ${tx.fileName}`}
                      data-testid={`queue-cancel-${tx.id}`}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </section>
  );
}
