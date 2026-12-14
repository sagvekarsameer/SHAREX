import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import JSZip from 'jszip';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Download,
  Eye,
  FolderDown,
  FolderInput,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSharex } from '../../contexts/SharexContext';
import type { TransferItem } from '../../types/sharex';
import { formatBytes, formatEta, formatSpeed } from '../../utils/protocol';
import { FileTypeBadge } from '../common/FileTypeIcon';

type FilterTab = 'all' | 'active' | 'incoming' | 'outgoing' | 'failed';

function getStatusLabel(tx: TransferItem): string {
  switch (tx.status) {
    case 'awaiting_approval':
      return tx.direction === 'incoming' ? 'Waiting for your approval' : 'Waiting for receiver...';
    case 'queued':
      return 'Queued';
    case 'transferring':
      return 'Transferring...';
    case 'paused':
      return 'Paused';
    case 'verifying':
      return 'Verifying integrity...';
    case 'completed':
      return 'Transfer completed';
    case 'declined':
      return 'Declined';
    case 'cancelled':
      return 'Cancelled';
    case 'failed':
      return tx.errorMessage || 'Transfer failed';
  }
}

function isPreviewable(tx: TransferItem): boolean {
  if (tx.status !== 'completed' || !tx.blobUrl) return false;
  return ['image', 'video', 'audio', 'pdf', 'text', 'code', 'spreadsheet'].includes(tx.category);
}

export function triggerFileDownload(blobUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function TransfersPanel({
  onPreviewItem,
}: {
  onPreviewItem: (item: TransferItem) => void;
}) {
  const {
    transfers,
    canWriteLocalFs,
    acceptTransfer,
    declineTransfer,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    retryTransfer,
    saveBlobToMountedFolder,
  } = useSharex();

  const [filter, setFilter] = useState<FilterTab>('all');
  const [zipping, setZipping] = useState(false);

  const completedIncoming = useMemo(
    () => transfers.filter((t) => t.direction === 'incoming' && t.status === 'completed' && t.blob),
    [transfers]
  );

  const filtered = useMemo(() => {
    return transfers.filter((t) => {
      if (filter === 'all') return true;
      if (filter === 'active') {
        return ['awaiting_approval', 'queued', 'transferring', 'paused', 'verifying'].includes(
          t.status
        );
      }
      if (filter === 'incoming') return t.direction === 'incoming';
      if (filter === 'outgoing') return t.direction === 'outgoing';
      if (filter === 'failed') {
        return ['failed', 'cancelled', 'declined'].includes(t.status);
      }
      return true;
    });
  }, [transfers, filter]);

  const counts = useMemo(
    () => ({
      all: transfers.length,
      active: transfers.filter((t) =>
        ['awaiting_approval', 'queued', 'transferring', 'paused', 'verifying'].includes(t.status)
      ).length,
      incoming: transfers.filter((t) => t.direction === 'incoming').length,
      outgoing: transfers.filter((t) => t.direction === 'outgoing').length,
      failed: transfers.filter((t) => ['failed', 'cancelled', 'declined'].includes(t.status))
        .length,
    }),
    [transfers]
  );

  const handleDownloadAllZip = async () => {
    if (completedIncoming.length < 2 || zipping) return;
    setZipping(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (const item of completedIncoming) {
        if (!item.blob) continue;
        let name = item.fileName;
        let counter = 1;
        while (usedNames.has(name)) {
          const dot = item.fileName.lastIndexOf('.');
          name =
            dot > 0
              ? `${item.fileName.slice(0, dot)}_${counter}${item.fileName.slice(dot)}`
              : `${item.fileName}_${counter}`;
          counter += 1;
        }
        usedNames.add(name);
        zip.file(name, item.blob);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(zipBlob);
      triggerFileDownload(url, `sharex-files-${Date.now()}.zip`);
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(`Downloaded ${completedIncoming.length} files as ZIP`);
    } catch {
      toast.error('Unable to create ZIP archive.');
    } finally {
      setZipping(false);
    }
  };

  const tabs: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'active', label: 'Active', count: counts.active },
    { id: 'incoming', label: 'Received', count: counts.incoming },
    { id: 'outgoing', label: 'Sent', count: counts.outgoing },
    { id: 'failed', label: 'Failed', count: counts.failed },
  ];

  return (
    <section
      aria-label="Transfers"
      className="rounded-2xl bg-white border border-[#324E90]/18 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#1B2D5B]">Transfers</h2>
          <p className="text-xs text-[#4A628A] mt-0.5">
            Real-time progress, decrypted previews, and session history
          </p>
        </div>

        {completedIncoming.length >= 2 && (
          <button
            type="button"
            disabled={zipping}
            onClick={() => void handleDownloadAllZip()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#CFD661]/45 border border-[#324E90]/25 text-xs font-semibold text-[#1B2D5B] hover:bg-[#CFD661]/70 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <FolderDown className="w-4 h-4 text-[#324E90]" />
            <span>{zipping ? 'Packaging ZIP...' : `Download All (${completedIncoming.length})`}</span>
          </button>
        )}
      </div>

      {/* Interactive Segmented Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filter transfers"
        className="flex items-center gap-1 p-1 rounded-xl bg-[#FBFDD8] border border-[#324E90]/18 overflow-x-auto mb-5"
      >
        {tabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                active
                  ? 'bg-[#324E90] text-[#FBFDD8]'
                  : 'text-[#4A628A] hover:text-[#1B2D5B]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-[#CFD661]' : 'text-[#53A2C7]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Transfer List or Empty State */}
      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#FBFDD8]/65 border border-dashed border-[#324E90]/25 px-5 py-10 text-center">
          <p className="text-sm font-semibold text-[#1B2D5B] mb-1">
            {filter === 'all' ? 'No transfers yet' : `No ${filter} transfers`}
          </p>
          <p className="text-xs text-[#4A628A] max-w-xs mx-auto leading-relaxed">
            {filter === 'all'
              ? 'Select files above, pull from a shared folder, or send from another device. Videos, images, audio, code, and PDFs preview right here.'
              : 'Transfers matching this filter will appear here in real time.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3" aria-live="polite">
          {filtered.map((tx) => {
            const pct =
              tx.fileSize === 0
                ? tx.status === 'completed'
                  ? 100
                  : 0
                : Math.min(100, Math.round((tx.bytesTransferred / tx.fileSize) * 100));
            const isActive = tx.status === 'transferring' || tx.status === 'verifying';
            const canPreview = isPreviewable(tx);

            return (
              <motion.article
                key={tx.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                data-testid="transfer-item"
                className="rounded-xl bg-[#FBFDD8]/55 border border-[#324E90]/18 p-4"
              >
                <div className="flex items-start gap-3.5">
                  {/* Live Thumbnail for Completed Images/Videos or Rich FileTypeBadge */}
                  {tx.status === 'completed' && tx.blobUrl && tx.category === 'image' ? (
                    <button
                      type="button"
                      onClick={() => onPreviewItem(tx)}
                      aria-label={`Preview image ${tx.fileName}`}
                      className="w-12 h-12 rounded-xl overflow-hidden bg-white border border-[#324E90]/25 shrink-0 group relative"
                    >
                      <img
                        src={tx.blobUrl}
                        alt={tx.fileName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    </button>
                  ) : tx.status === 'completed' && tx.blobUrl && tx.category === 'video' ? (
                    <button
                      type="button"
                      onClick={() => onPreviewItem(tx)}
                      aria-label={`Preview video ${tx.fileName}`}
                      className="w-12 h-12 rounded-xl overflow-hidden bg-[#324E90] border border-[#324E90] shrink-0 relative flex items-center justify-center"
                    >
                      <video
                        src={tx.blobUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover opacity-75"
                      />
                      <span className="absolute w-6 h-6 rounded-full bg-[#CFD661] text-[#1B2D5B] flex items-center justify-center shadow">
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </span>
                    </button>
                  ) : (
                    <FileTypeBadge category={tx.category} fileName={tx.fileName} size="md" />
                  )}

                  {/* Details & Real-Time Metrics */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[#1B2D5B] truncate">{tx.fileName}</h3>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#4A628A] mt-0.5">
                          <span className="inline-flex items-center gap-1">
                            {tx.direction === 'incoming' ? (
                              <ArrowDownLeft className="w-3.5 h-3.5 text-[#324E90]" />
                            ) : (
                              <ArrowUpRight className="w-3.5 h-3.5 text-[#53A2C7]" />
                            )}
                            {tx.direction === 'incoming'
                              ? `From ${tx.senderName}`
                              : `To ${tx.receiverName}`}
                          </span>
                          <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                          <span className="font-mono tabular-nums">{formatBytes(tx.fileSize)}</span>
                          {tx.integrityVerified && (
                            <>
                              <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                              <span className="inline-flex items-center gap-1 text-[#324E90] font-semibold">
                                <ShieldCheck className="w-3.5 h-3.5 text-[#53A2C7]" />
                                Verified
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        {tx.status === 'completed' ? (
                          <CheckCircle2 className="w-5 h-5 text-[#324E90]" aria-label="Completed" />
                        ) : tx.status === 'failed' ? (
                          <XCircle className="w-5 h-5 text-red-600" aria-label="Failed" />
                        ) : (
                          <span className="font-mono text-xs font-bold text-[#324E90] tabular-nums">
                            {pct}%
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar */}
                    {(isActive || tx.status === 'paused' || tx.status === 'completed') && (
                      <div className="mt-3">
                        <div className="w-full h-1.5 rounded-full bg-[#324E90]/15 overflow-hidden">
                          <div
                            className="h-full bg-[#53A2C7] rounded-full transition-[width] duration-150"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4A628A] font-mono tabular-nums">
                          <span>
                            {formatBytes(tx.bytesTransferred)} / {formatBytes(tx.fileSize)}
                          </span>
                          <span>
                            {isActive
                              ? `${formatSpeed(tx.speedBytesPerSec)} · ETA ${formatEta(tx.etaSeconds)}`
                              : getStatusLabel(tx)}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Status Line when not showing progress metrics */}
                    {!(isActive || tx.status === 'paused' || tx.status === 'completed') && (
                      <p
                        className={`mt-2 text-xs ${
                          tx.status === 'failed' ? 'text-red-700 font-medium' : 'text-[#4A628A]'
                        }`}
                      >
                        {getStatusLabel(tx)}
                      </p>
                    )}

                    {/* Action Controls */}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {tx.direction === 'incoming' && tx.status === 'awaiting_approval' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void acceptTransfer(tx.id)}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Check className="w-3.5 h-3.5 text-[#CFD661]" />
                            Accept File
                          </button>
                          <button
                            type="button"
                            onClick={() => void declineTransfer(tx.id)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white border border-[#324E90]/25 text-[#4A628A] hover:text-[#1B2D5B] text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <X className="w-3.5 h-3.5" />
                            Decline
                          </button>
                        </>
                      )}

                      {tx.status === 'transferring' && (
                        <>
                          <button
                            type="button"
                            onClick={() => pauseTransfer(tx.id)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-[#324E90]/25 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            Pause
                          </button>
                          <button
                            type="button"
                            onClick={() => cancelTransfer(tx.id)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-[#324E90]/25 text-xs font-semibold text-[#4A628A] hover:text-red-600 inline-flex items-center gap-1.5"
                          >
                            <X className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                        </>
                      )}

                      {tx.status === 'paused' && (
                        <>
                          <button
                            type="button"
                            onClick={() => resumeTransfer(tx.id)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Play className="w-3.5 h-3.5 text-[#CFD661]" />
                            Resume
                          </button>
                          <button
                            type="button"
                            onClick={() => cancelTransfer(tx.id)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-[#324E90]/25 text-xs font-semibold text-[#4A628A] hover:text-red-600 inline-flex items-center gap-1.5"
                          >
                            <X className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                        </>
                      )}

                      {/* Completed Incoming Preview, Download & Save to Mounted Folder */}
                      {tx.status === 'completed' && tx.blobUrl && (
                        <>
                          {canPreview && (
                            <button
                              type="button"
                              onClick={() => onPreviewItem(tx)}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73]"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#CFD661]" />
                              Preview
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => triggerFileDownload(tx.blobUrl!, tx.fileName)}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-white border border-[#324E90]/25 text-[#1B2D5B] text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#324E90]"
                          >
                            <Download className="w-3.5 h-3.5 text-[#53A2C7]" />
                            Download
                          </button>
                          {canWriteLocalFs && tx.blob && (
                            <button
                              type="button"
                              onClick={() => void saveBlobToMountedFolder(tx.blob!, tx.fileName)}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#CFD661]/45 border border-[#324E90]/25 text-[#1B2D5B] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#CFD661]/70"
                            >
                              <FolderInput className="w-3.5 h-3.5 text-[#324E90]" />
                              Save to Folder
                            </button>
                          )}
                        </>
                      )}

                      {tx.direction === 'outgoing' &&
                        (tx.status === 'failed' || tx.status === 'cancelled') &&
                        tx.sourceFile && (
                          <button
                            type="button"
                            onClick={() => void retryTransfer(tx.id)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-[#324E90]/25 text-[#1B2D5B] text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#324E90]"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-[#324E90]" />
                            Retry
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              </motion.article>
            );
          })}
        </div>
      )}
    </section>
  );
}
