import test from 'node:test';
import assert from 'node:assert/strict';
import type { TransferItem } from '../types/sharex';
import {
  computeQueueSummary,
  getQueueItemControls,
  selectActiveOutgoingSends,
} from './transferQueue';

function makeTx(overrides: Partial<TransferItem>): TransferItem {
  return {
    id: overrides.id || 'tx_1',
    fileName: overrides.fileName || 'video.mp4',
    fileSize: overrides.fileSize ?? 1000,
    fileType: 'video/mp4',
    category: 'video',
    direction: overrides.direction || 'outgoing',
    peerId: 'peer_1',
    peerName: 'Phone',
    senderName: 'Laptop',
    receiverName: 'Phone',
    status: overrides.status || 'transferring',
    bytesTransferred: overrides.bytesTransferred ?? 500,
    chunksCompleted: 5,
    totalChunks: 10,
    speedBytesPerSec: overrides.speedBytesPerSec ?? 250,
    etaSeconds: 2,
    startedAt: overrides.startedAt ?? 1000,
  };
}

test('selectActiveOutgoingSends excludes incoming and finished items and orders by active stage', () => {
  const list: TransferItem[] = [
    makeTx({ id: 'in_1', direction: 'incoming', status: 'transferring' }),
    makeTx({ id: 'done_1', direction: 'outgoing', status: 'completed' }),
    makeTx({ id: 'q_1', direction: 'outgoing', status: 'queued', startedAt: 100 }),
    makeTx({ id: 'p_1', direction: 'outgoing', status: 'paused', startedAt: 200 }),
    makeTx({ id: 't_1', direction: 'outgoing', status: 'transferring', startedAt: 300 }),
    makeTx({ id: 'v_1', direction: 'outgoing', status: 'verifying', startedAt: 400 }),
    makeTx({ id: 'a_1', direction: 'outgoing', status: 'awaiting_approval', startedAt: 50 }),
  ];

  const active = selectActiveOutgoingSends(list);
  assert.deepEqual(
    active.map((x) => x.id),
    ['t_1', 'v_1', 'p_1', 'a_1', 'q_1']
  );
});

test('computeQueueSummary aggregates progress, speed, ETA, and batch control flags accurately', () => {
  const active = [
    makeTx({
      id: 't_1',
      status: 'transferring',
      fileSize: 1000,
      bytesTransferred: 500,
      speedBytesPerSec: 250,
    }),
    makeTx({
      id: 'p_1',
      status: 'paused',
      fileSize: 1000,
      bytesTransferred: 250,
      speedBytesPerSec: 0,
    }),
    makeTx({
      id: 'q_1',
      status: 'queued',
      fileSize: 2000,
      bytesTransferred: 0,
      speedBytesPerSec: 0,
    }),
  ];

  const summary = computeQueueSummary(active);
  assert.equal(summary.totalCount, 3);
  assert.equal(summary.transferringCount, 1);
  assert.equal(summary.pausedCount, 1);
  assert.equal(summary.waitingCount, 1);
  assert.equal(summary.totalBytes, 4000);
  assert.equal(summary.transferredBytes, 750);
  assert.equal(summary.overallPercent, 19);
  assert.equal(summary.aggregateSpeedBytesPerSec, 250);
  assert.equal(summary.estimatedRemainingSeconds, 13);
  assert.equal(summary.canPauseAll, true);
  assert.equal(summary.canResumeAll, true);
  assert.equal(summary.canCancelAll, true);
});

test('getQueueItemControls enables exact pause, resume, and cancel controls per status', () => {
  const sending = getQueueItemControls(makeTx({ status: 'transferring', bytesTransferred: 400, fileSize: 1000 }));
  assert.equal(sending.canPause, true);
  assert.equal(sending.canResume, false);
  assert.equal(sending.canCancel, true);
  assert.equal(sending.progressPercent, 40);
  assert.equal(sending.stageLabel, 'Sending');

  const paused = getQueueItemControls(makeTx({ status: 'paused', bytesTransferred: 400, fileSize: 1000 }));
  assert.equal(paused.canPause, false);
  assert.equal(paused.canResume, true);
  assert.equal(paused.canCancel, true);
  assert.equal(paused.stageLabel, 'Paused');

  const awaiting = getQueueItemControls(makeTx({ status: 'awaiting_approval', bytesTransferred: 0, fileSize: 1000 }));
  assert.equal(awaiting.canPause, false);
  assert.equal(awaiting.canResume, false);
  assert.equal(awaiting.canCancel, true);
  assert.equal(awaiting.stageLabel, 'Awaiting approval');

  const verifying = getQueueItemControls(makeTx({ status: 'verifying', bytesTransferred: 1000, fileSize: 1000 }));
  assert.equal(verifying.canPause, false);
  assert.equal(verifying.canResume, false);
  assert.equal(verifying.canCancel, false);
  assert.equal(verifying.stageLabel, 'Verifying');
});
