import type { TransferItem, TransferStatus } from '../types/sharex';

const ACTIVE_QUEUE_STATUSES: ReadonlySet<TransferStatus> = new Set([
  'queued',
  'awaiting_approval',
  'transferring',
  'paused',
  'verifying',
]);

const STATUS_PRIORITY: Record<TransferStatus, number> = {
  transferring: 0,
  verifying: 1,
  paused: 2,
  awaiting_approval: 3,
  queued: 4,
  completed: 5,
  failed: 6,
  cancelled: 7,
  declined: 8,
};

export interface QueueSummary {
  totalCount: number;
  transferringCount: number;
  pausedCount: number;
  waitingCount: number;
  verifyingCount: number;
  totalBytes: number;
  transferredBytes: number;
  overallPercent: number;
  aggregateSpeedBytesPerSec: number;
  estimatedRemainingSeconds: number | null;
  canPauseAll: boolean;
  canResumeAll: boolean;
  canCancelAll: boolean;
}

export interface QueueItemControls {
  canPause: boolean;
  canResume: boolean;
  canCancel: boolean;
  progressPercent: number;
  stageLabel: string;
}

/**
 * Selects active outgoing P2P sends and orders them cleanly:
 * transferring -> verifying -> paused -> awaiting_approval -> queued.
 */
export function selectActiveOutgoingSends(transfers: TransferItem[]): TransferItem[] {
  return transfers
    .filter((tx) => tx.direction === 'outgoing' && ACTIVE_QUEUE_STATUSES.has(tx.status))
    .sort((a, b) => {
      const pDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
      if (pDiff !== 0) return pDiff;
      return a.startedAt - b.startedAt;
    });
}

export function computeQueueSummary(activeSends: TransferItem[]): QueueSummary {
  let transferringCount = 0;
  let pausedCount = 0;
  let waitingCount = 0;
  let verifyingCount = 0;
  let totalBytes = 0;
  let transferredBytes = 0;
  let aggregateSpeedBytesPerSec = 0;

  for (const tx of activeSends) {
    const size = Math.max(0, tx.fileSize);
    const done = Math.min(size, Math.max(0, tx.bytesTransferred));
    totalBytes += size;
    transferredBytes += done;

    if (tx.status === 'transferring') {
      transferringCount += 1;
      aggregateSpeedBytesPerSec += Math.max(0, tx.speedBytesPerSec || 0);
    } else if (tx.status === 'paused') {
      pausedCount += 1;
    } else if (tx.status === 'verifying') {
      verifyingCount += 1;
    } else if (tx.status === 'queued' || tx.status === 'awaiting_approval') {
      waitingCount += 1;
    }
  }

  const overallPercent =
    totalBytes === 0
      ? activeSends.length > 0 && verifyingCount === activeSends.length
        ? 100
        : 0
      : Math.min(100, Math.round((transferredBytes / totalBytes) * 100));

  const remainingBytes = Math.max(0, totalBytes - transferredBytes);
  const estimatedRemainingSeconds =
    aggregateSpeedBytesPerSec > 0 ? remainingBytes / aggregateSpeedBytesPerSec : null;

  const canPauseAll = activeSends.some(
    (tx) => tx.status === 'transferring' || tx.status === 'queued'
  );
  const canResumeAll = activeSends.some((tx) => tx.status === 'paused');
  const canCancelAll = activeSends.some((tx) => tx.status !== 'verifying');

  return {
    totalCount: activeSends.length,
    transferringCount,
    pausedCount,
    waitingCount,
    verifyingCount,
    totalBytes,
    transferredBytes,
    overallPercent,
    aggregateSpeedBytesPerSec,
    estimatedRemainingSeconds,
    canPauseAll,
    canResumeAll,
    canCancelAll,
  };
}

export function getQueueItemControls(tx: TransferItem): QueueItemControls {
  const progressPercent =
    tx.fileSize === 0
      ? tx.status === 'verifying' || tx.status === 'completed'
        ? 100
        : 0
      : Math.min(100, Math.round((tx.bytesTransferred / tx.fileSize) * 100));

  let stageLabel = 'Queued';
  switch (tx.status) {
    case 'transferring':
      stageLabel = 'Sending';
      break;
    case 'paused':
      stageLabel = 'Paused';
      break;
    case 'awaiting_approval':
      stageLabel = 'Awaiting approval';
      break;
    case 'verifying':
      stageLabel = 'Verifying';
      break;
    case 'queued':
    default:
      stageLabel = 'Queued';
      break;
  }

  return {
    canPause: tx.status === 'transferring' || tx.status === 'queued',
    canResume: tx.status === 'paused',
    canCancel: tx.status !== 'verifying',
    progressPercent,
    stageLabel,
  };
}
