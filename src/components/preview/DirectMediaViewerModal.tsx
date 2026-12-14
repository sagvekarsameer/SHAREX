import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppSelector } from '../../store';
import type { FileCategory, SharedFsEntry } from '../../types/sharex';
import { formatBytes, isSvgFile } from '../../utils/protocol';
import { FileTypeBadge } from '../common/FileTypeIcon';
import { triggerFileDownload } from '../transfers/TransfersPanel';

const PdfCanvasViewer = lazy(() => import('./PdfCanvasViewer'));

interface DirectMediaViewerModalProps {
  folderEntries: SharedFsEntry[];
  activeTarget: 'local' | string;
  onSelectEntry: (entry: SharedFsEntry) => void;
  onClose: () => void;
}

function isTextLikeCategory(category: FileCategory): boolean {
  return category === 'text' || category === 'code' || category === 'spreadsheet';
}

export function DirectMediaViewerModal({
  folderEntries,
  activeTarget,
  onSelectEntry,
  onClose,
}: DirectMediaViewerModalProps) {
  const activeKey = useAppSelector((s) => s.filesystem.activeDirectPreviewKey);
  const directMediaCache = useAppSelector((s) => s.filesystem.directMediaCache);
  const media = activeKey ? directMediaCache[activeKey] || null : null;

  const [zoom, setZoom] = useState(1);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textTruncated, setTextTruncated] = useState(false);
  const [copiedText, setCopiedText] = useState(false);

  const fileList = useMemo(
    () => folderEntries.filter((e) => e.kind === 'file'),
    [folderEntries]
  );

  const currentIndex = useMemo(() => {
    if (!media || media.target !== activeTarget) return -1;
    return fileList.findIndex((e) => e.id === media.entryId);
  }, [media, activeTarget, fileList]);

  const prevEntry = currentIndex > 0 ? fileList[currentIndex - 1] : null;
  const nextEntry =
    currentIndex >= 0 && currentIndex < fileList.length - 1 ? fileList[currentIndex + 1] : null;

  useEffect(() => {
    setZoom(1);
    setTextContent(null);
    setTextTruncated(false);

    if (!media || media.status !== 'ready' || !isTextLikeCategory(media.category) || !media.blob) {
      return;
    }
    let active = true;
    const maxPreviewBytes = 512 * 1024;
    const slice = media.blob.slice(0, maxPreviewBytes);
    setTextTruncated(media.blob.size > maxPreviewBytes);

    void slice.text().then((content) => {
      if (active) setTextContent(content);
    });

    return () => {
      active = false;
    };
  }, [media]);

  useEffect(() => {
    if (!media) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && prevEntry) {
        onSelectEntry(prevEntry);
      } else if (e.key === 'ArrowRight' && nextEntry) {
        onSelectEntry(nextEntry);
      } else if (media.category === 'image' && (e.key === '+' || e.key === '=')) {
        setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)));
      } else if (media.category === 'image' && e.key === '-') {
        setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [media, prevEntry, nextEntry, onClose, onSelectEntry]);

  const handleCopyText = async () => {
    if (!textContent) return;
    try {
      await navigator.clipboard.writeText(textContent);
      setCopiedText(true);
      toast.success('Copied to clipboard');
      window.setTimeout(() => setCopiedText(false), 1600);
    } catch {
      toast.error('Unable to copy text.');
    }
  };

  const currentFolderEntry = useMemo(() => {
    if (!media) return null;
    return fileList.find((e) => e.id === media.entryId) || null;
  }, [media, fileList]);

  return (
    <AnimatePresence>
      {media && (
        <div
          data-testid="direct-media-viewer"
          className="fixed inset-0 z-50 flex flex-col bg-[#1B2D5B]/94 backdrop-blur-md text-[#FBFDD8]"
          role="dialog"
          aria-modal="true"
          aria-label={`Direct viewer for ${media.fileName}`}
        >
          {/* Header */}
          <header className="shrink-0 px-4 sm:px-6 h-16 border-b border-[#53A2C7]/35 bg-[#324E90] flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                {media.fileName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#FBFDD8]/85">
                <span className="font-mono tabular-nums">{formatBytes(media.fileSize)}</span>
                <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                <span className="truncate max-w-[160px]">{media.sourceLabel}</span>
                <span aria-hidden="true" className="text-[#53A2C7] hidden sm:inline">·</span>
                <span className="hidden sm:inline-flex items-center gap-1 text-[#CFD661] font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Direct encrypted access
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {media.status === 'ready' && media.blobUrl && (
                <button
                  type="button"
                  onClick={() => triggerFileDownload(media.blobUrl!, media.fileName)}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#CFD661] text-[#1B2D5B] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#c5cc53] whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span className="hidden sm:inline">Save copy</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close direct viewer"
                className="min-h-[42px] min-w-[42px] rounded-xl bg-[#1B2D5B]/65 border border-[#53A2C7]/45 text-[#FBFDD8] hover:text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </header>

          {/* Main Stage */}
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="flex-1 min-h-0 overflow-auto p-4 sm:p-6 flex flex-col items-center justify-center relative"
          >
            {/* Previous / Next Folder Media Arrows */}
            {prevEntry && (
              <button
                type="button"
                onClick={() => onSelectEntry(prevEntry)}
                aria-label={`Previous file: ${prevEntry.name}`}
                className={`${
                  media.category === 'video' ? 'hidden sm:flex' : 'flex'
                } fixed left-3 sm:left-6 top-1/2 -translate-y-1/2 z-20 min-h-[48px] min-w-[48px] rounded-full bg-[#324E90] border border-[#53A2C7] text-[#FBFDD8] hover:bg-[#263D73] items-center justify-center shadow-lg`}
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {nextEntry && (
              <button
                type="button"
                onClick={() => onSelectEntry(nextEntry)}
                aria-label={`Next file: ${nextEntry.name}`}
                className={`${
                  media.category === 'video' ? 'hidden sm:flex' : 'flex'
                } fixed right-3 sm:right-6 top-1/2 -translate-y-1/2 z-20 min-h-[48px] min-w-[48px] rounded-full bg-[#324E90] border border-[#53A2C7] text-[#FBFDD8] hover:bg-[#263D73] items-center justify-center shadow-lg`}
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            {/* LOADING / STREAMING STATE */}
            {media.status === 'loading' && (
              <div
                data-testid="direct-media-loading"
                className="w-full max-w-md rounded-2xl bg-[#324E90] border border-[#53A2C7]/50 p-6 sm:p-8 text-center space-y-5 shadow-2xl"
              >
                <div className="flex justify-center">
                  <FileTypeBadge
                    category={media.category}
                    mimeType={media.fileType}
                    fileName={media.fileName}
                    size="lg"
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white truncate">{media.fileName}</p>
                  <p className="text-xs text-[#FBFDD8]/80 mt-1">
                    Streaming directly from {media.sourceLabel}...
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="h-2.5 w-full rounded-full bg-[#1B2D5B] overflow-hidden border border-[#53A2C7]/35">
                    <div
                      className="h-full bg-[#CFD661] transition-all duration-150"
                      style={{ width: `${Math.max(8, media.progress)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono text-[#FBFDD8]/85 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 text-[#CFD661] animate-spin" />
                      {media.progress}%
                    </span>
                    <span>
                      {formatBytes(media.bytesLoaded)} / {formatBytes(media.fileSize)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* ERROR STATE */}
            {media.status === 'error' && (
              <div className="w-full max-w-md rounded-2xl bg-white text-[#1B2D5B] border border-[#324E90]/25 p-6 sm:p-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                  <AlertCircle className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-base font-semibold text-[#1B2D5B]">Could not stream file</p>
                  <p className="text-xs text-[#4A628A] mt-1 leading-relaxed">
                    {media.errorMessage || 'The connection was interrupted while streaming.'}
                  </p>
                </div>
                {currentFolderEntry && (
                  <button
                    type="button"
                    onClick={() => onSelectEntry(currentFolderEntry)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#263D73]"
                  >
                    <RefreshCw className="w-4 h-4 text-[#CFD661]" />
                    Retry Stream
                  </button>
                )}
              </div>
            )}

            {/* READY: DIRECT VIDEO PLAYER */}
            {media.status === 'ready' && media.blobUrl && media.category === 'video' && (
              <div className="w-full max-w-4xl flex flex-col items-center gap-3">
                <video
                  key={media.cacheKey}
                  data-testid="direct-video-player"
                  src={media.blobUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-[75dvh] rounded-xl bg-black border border-[#53A2C7]/50 shadow-2xl"
                />
                {fileList.length > 1 && currentIndex >= 0 && (
                  <div className="flex items-center gap-3 px-3 py-1.5 rounded-xl bg-[#324E90] border border-[#53A2C7]/45">
                    <button
                      type="button"
                      disabled={!prevEntry}
                      onClick={() => prevEntry && onSelectEntry(prevEntry)}
                      aria-label={prevEntry ? `Previous video or file: ${prevEntry.name}` : 'No previous file'}
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-[#FBFDD8] disabled:opacity-35 flex items-center justify-center"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <p className="text-xs font-mono text-[#FBFDD8]/90 tabular-nums px-1">
                      {currentIndex + 1} / {fileList.length} in folder
                    </p>
                    <button
                      type="button"
                      disabled={!nextEntry}
                      onClick={() => nextEntry && onSelectEntry(nextEntry)}
                      aria-label={nextEntry ? `Next video or file: ${nextEntry.name}` : 'No next file'}
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-[#FBFDD8] disabled:opacity-35 flex items-center justify-center"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* READY: DIRECT IMAGE VIEWER */}
            {media.status === 'ready' && media.blobUrl && media.category === 'image' && (
              <div className="w-full h-full flex flex-col items-center justify-center gap-4">
                <div className="flex-1 w-full min-h-0 flex items-center justify-center overflow-auto">
                  <img
                    key={media.cacheKey}
                    data-testid="direct-image-viewer"
                    src={media.blobUrl}
                    alt={media.fileName}
                    referrerPolicy="no-referrer"
                    style={{ transform: `scale(${zoom})` }}
                    className="max-h-[72dvh] max-w-full object-contain rounded-lg transition-transform duration-150 select-none bg-[#1B2D5B]/40"
                  />
                </div>

                <div className="shrink-0 flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#324E90] border border-[#53A2C7]/45">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                    aria-label="Zoom out image"
                    className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-white flex items-center justify-center"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <span className="px-2 text-xs font-mono text-[#FBFDD8] tabular-nums">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                    aria-label="Zoom in image"
                    className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-white flex items-center justify-center"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    aria-label="Reset zoom"
                    className="min-h-[36px] min-w-[36px] rounded-lg bg-[#1B2D5B] border border-[#53A2C7]/40 text-[#CFD661] flex items-center justify-center"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  {fileList.length > 1 && currentIndex >= 0 && (
                    <span className="pl-2 ml-1 border-l border-[#53A2C7]/40 text-xs font-mono text-[#FBFDD8]/85 tabular-nums">
                      {currentIndex + 1} / {fileList.length}
                    </span>
                  )}
                  {isSvgFile(media.fileType, media.fileName) && (
                    <span className="pl-2 ml-1 border-l border-[#53A2C7]/40 text-xs text-[#CFD661]">
                      Sandboxed SVG
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* READY: DIRECT AUDIO PLAYER */}
            {media.status === 'ready' && media.blobUrl && media.category === 'audio' && (
              <div className="w-full max-w-lg rounded-2xl bg-white text-[#1B2D5B] border border-[#324E90]/25 p-6 sm:p-8 text-center space-y-5">
                <div className="flex justify-center">
                  <FileTypeBadge category="audio" fileName={media.fileName} size="lg" />
                </div>
                <div>
                  <p className="text-base font-semibold text-[#1B2D5B] break-words">
                    {media.fileName}
                  </p>
                  <p className="text-xs text-[#4A628A] mt-1 font-mono tabular-nums">
                    {formatBytes(media.fileSize)} · {media.fileType || 'Audio'}
                  </p>
                </div>
                <audio key={media.cacheKey} src={media.blobUrl} controls autoPlay className="w-full" />
              </div>
            )}

            {/* READY: DIRECT PDF VIEWER */}
            {media.status === 'ready' && media.blobUrl && media.category === 'pdf' && (
              <Suspense
                fallback={
                  <div className="flex flex-col items-center gap-3 text-[#FBFDD8]">
                    <Loader2 className="w-6 h-6 text-[#CFD661] animate-spin" />
                    <span className="text-sm">Loading PDF viewer...</span>
                  </div>
                }
              >
                <PdfCanvasViewer blobUrl={media.blobUrl} fileName={media.fileName} />
              </Suspense>
            )}

            {/* READY: SAFE TEXT / CODE / CSV VIEWER */}
            {media.status === 'ready' && media.blobUrl && isTextLikeCategory(media.category) && (
              <div className="w-full max-w-4xl h-full flex flex-col rounded-2xl bg-[#324E90] border border-[#53A2C7]/45 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#53A2C7]/35 flex items-center justify-between text-xs text-[#FBFDD8]/85">
                  <span>
                    Direct text view{textTruncated ? ' (first 512 KB shown)' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText()}
                    className="inline-flex items-center gap-1.5 text-[#CFD661] hover:underline font-semibold"
                  >
                    {copiedText ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedText ? 'Copied' : 'Copy text'}
                  </button>
                </div>
                <pre className="flex-1 overflow-auto p-4 sm:p-6 font-mono text-xs sm:text-sm text-[#FBFDD8] whitespace-pre-wrap break-words leading-relaxed bg-[#1B2D5B]">
                  {textContent ?? 'Reading decrypted file...'}
                </pre>
              </div>
            )}

            {/* READY: NON-PREVIEWABLE FORMATS */}
            {media.status === 'ready' &&
              media.blobUrl &&
              !['image', 'video', 'audio', 'pdf'].includes(media.category) &&
              !isTextLikeCategory(media.category) && (
                <div className="w-full max-w-md rounded-2xl bg-white text-[#1B2D5B] border border-[#324E90]/25 p-8 text-center space-y-4">
                  <div className="flex justify-center">
                    <FileTypeBadge category={media.category} fileName={media.fileName} size="lg" />
                  </div>
                  <div>
                    <p className="text-base font-semibold text-[#1B2D5B] break-words">
                      {media.fileName}
                    </p>
                    <p className="text-xs text-[#4A628A] mt-1 font-mono tabular-nums">
                      {formatBytes(media.fileSize)}
                    </p>
                  </div>
                  <p className="text-xs text-[#4A628A] leading-relaxed">
                    Browser preview isn&apos;t available for this format. Save a copy to open it locally.
                  </p>
                  <button
                    type="button"
                    onClick={() => triggerFileDownload(media.blobUrl!, media.fileName)}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4 text-[#CFD661]" />
                    Save File
                  </button>
                </div>
              )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
