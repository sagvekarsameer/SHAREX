import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { toast } from 'sonner';
import type { TransferItem } from '../../types/sharex';
import { formatBytes, isSvgFile } from '../../utils/protocol';
import { triggerFileDownload } from '../transfers/TransfersPanel';
import { FileTypeBadge } from '../common/FileTypeIcon';

const PdfCanvasViewer = lazy(() => import('./PdfCanvasViewer'));

interface MediaPreviewModalProps {
  item: TransferItem | null;
  allItems: TransferItem[];
  onSelectItem: (item: TransferItem) => void;
  onClose: () => void;
}

function isTextLikeCategory(category: TransferItem['category']): boolean {
  return category === 'text' || category === 'code' || category === 'spreadsheet';
}

export function MediaPreviewModal({
  item,
  allItems,
  onSelectItem,
  onClose,
}: MediaPreviewModalProps) {
  const [zoom, setZoom] = useState(1);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textTruncated, setTextTruncated] = useState(false);
  const [copiedText, setCopiedText] = useState(false);

  const imageGallery = useMemo(
    () =>
      allItems.filter(
        (t) => t.status === 'completed' && t.category === 'image' && Boolean(t.blobUrl)
      ),
    [allItems]
  );

  const currentImageIndex = useMemo(() => {
    if (!item || item.category !== 'image') return -1;
    return imageGallery.findIndex((img) => img.id === item.id);
  }, [item, imageGallery]);

  useEffect(() => {
    setZoom(1);
    setTextContent(null);
    setTextTruncated(false);

    if (!item || !isTextLikeCategory(item.category) || !item.blob) return;
    let active = true;
    const maxPreviewBytes = 512 * 1024;
    const slice = item.blob.slice(0, maxPreviewBytes);
    setTextTruncated(item.blob.size > maxPreviewBytes);

    void slice.text().then((content) => {
      if (active) setTextContent(content);
    });

    return () => {
      active = false;
    };
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && currentImageIndex > 0) {
        onSelectItem(imageGallery[currentImageIndex - 1]);
      } else if (
        e.key === 'ArrowRight' &&
        currentImageIndex >= 0 &&
        currentImageIndex < imageGallery.length - 1
      ) {
        onSelectItem(imageGallery[currentImageIndex + 1]);
      } else if (item.category === 'image' && (e.key === '+' || e.key === '=')) {
        setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)));
      } else if (item.category === 'image' && e.key === '-') {
        setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, currentImageIndex, imageGallery, onClose, onSelectItem]);

  const handleCopyText = async () => {
    if (!textContent) return;
    try {
      await navigator.clipboard.writeText(textContent);
      setCopiedText(true);
      toast.success('Text copied to clipboard');
      window.setTimeout(() => setCopiedText(false), 1600);
    } catch {
      toast.error('Unable to copy text.');
    }
  };

  return (
    <AnimatePresence>
      {item && item.blobUrl && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-[#1B2D5B]/92 backdrop-blur-md text-[#FBFDD8]"
          role="dialog"
          aria-modal="true"
          aria-label={`Previewing ${item.fileName}`}
        >
          {/* Top Modal Header */}
          <header className="shrink-0 px-4 sm:px-6 h-16 border-b border-[#53A2C7]/35 bg-[#324E90] flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                {item.fileName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#FBFDD8]/80">
                <span className="font-mono tabular-nums">{formatBytes(item.fileSize)}</span>
                <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                <span className="truncate max-w-[160px]">{item.fileType || 'File'}</span>
                <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                <span>From {item.senderName}</span>
                {item.integrityVerified && (
                  <>
                    <span aria-hidden="true" className="text-[#53A2C7] hidden sm:inline">·</span>
                    <span className="hidden sm:inline-flex items-center gap-1 text-[#CFD661] font-medium">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Decrypted locally
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => triggerFileDownload(item.blobUrl!, item.fileName)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#CFD661] text-[#1B2D5B] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#c5cc53] whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">Download</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close preview"
                className="min-h-[42px] min-w-[42px] rounded-xl bg-[#1B2D5B]/60 border border-[#53A2C7]/40 text-[#FBFDD8] hover:text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </header>

          {/* Main Preview Body */}
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="flex-1 min-h-0 overflow-auto p-4 sm:p-6 flex flex-col items-center justify-center relative"
          >
            {/* IMAGE PREVIEW */}
            {item.category === 'image' && (
              <div className="w-full h-full flex flex-col items-center justify-center gap-4">
                <div className="flex-1 w-full min-h-0 flex items-center justify-center overflow-auto relative">
                  {currentImageIndex > 0 && (
                    <button
                      type="button"
                      onClick={() => onSelectItem(imageGallery[currentImageIndex - 1])}
                      aria-label="Previous image"
                      className="fixed left-3 sm:left-6 top-1/2 -translate-y-1/2 z-20 min-h-[48px] min-w-[48px] rounded-full bg-[#324E90] border border-[#53A2C7] text-[#FBFDD8] flex items-center justify-center shadow-lg"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                  )}

                  <img
                    src={item.blobUrl}
                    alt={item.fileName}
                    referrerPolicy="no-referrer"
                    style={{ transform: `scale(${zoom})` }}
                    className="max-h-[72dvh] max-w-full object-contain rounded-lg transition-transform duration-150 select-none bg-[#1B2D5B]/40"
                  />

                  {currentImageIndex >= 0 && currentImageIndex < imageGallery.length - 1 && (
                    <button
                      type="button"
                      onClick={() => onSelectItem(imageGallery[currentImageIndex + 1])}
                      aria-label="Next image"
                      className="fixed right-3 sm:right-6 top-1/2 -translate-y-1/2 z-20 min-h-[48px] min-w-[48px] rounded-full bg-[#324E90] border border-[#53A2C7] text-[#FBFDD8] flex items-center justify-center shadow-lg"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  )}
                </div>

                {/* Zoom & Gallery Controls */}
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
                  {imageGallery.length > 1 && (
                    <span className="pl-2 ml-1 border-l border-[#53A2C7]/40 text-xs font-mono text-[#FBFDD8]/85 tabular-nums">
                      {currentImageIndex + 1} / {imageGallery.length}
                    </span>
                  )}
                  {isSvgFile(item.fileType, item.fileName) && (
                    <span className="pl-2 ml-1 border-l border-[#53A2C7]/40 text-xs text-[#CFD661]">
                      Sandboxed SVG image
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* VIDEO PREVIEW */}
            {item.category === 'video' && (
              <div className="w-full max-w-4xl flex flex-col items-center">
                <video
                  src={item.blobUrl}
                  controls
                  muted
                  playsInline
                  className="w-full max-h-[75dvh] rounded-xl bg-black border border-[#53A2C7]/50 shadow-2xl"
                />
              </div>
            )}

            {/* AUDIO PREVIEW */}
            {item.category === 'audio' && (
              <div className="w-full max-w-lg rounded-2xl bg-white text-[#1B2D5B] border border-[#324E90]/25 p-6 sm:p-8 text-center space-y-5">
                <div className="flex justify-center">
                  <FileTypeBadge category="audio" fileName={item.fileName} size="lg" />
                </div>
                <div>
                  <p className="text-base font-semibold text-[#1B2D5B] break-words">{item.fileName}</p>
                  <p className="text-xs text-[#4A628A] mt-1 font-mono tabular-nums">
                    {formatBytes(item.fileSize)} · {item.fileType || 'Audio'}
                  </p>
                </div>
                <audio src={item.blobUrl} controls className="w-full" />
              </div>
            )}

            {/* PDF PREVIEW */}
            {item.category === 'pdf' && (
              <Suspense
                fallback={
                  <div className="flex flex-col items-center gap-3 text-[#FBFDD8]">
                    <Loader2 className="w-6 h-6 text-[#CFD661] animate-spin" />
                    <span className="text-sm">Loading PDF viewer...</span>
                  </div>
                }
              >
                <PdfCanvasViewer blobUrl={item.blobUrl} fileName={item.fileName} />
              </Suspense>
            )}

            {/* SAFE TEXT / CODE / CSV PREVIEW */}
            {isTextLikeCategory(item.category) && (
              <div className="w-full max-w-4xl h-full flex flex-col rounded-2xl bg-[#324E90] border border-[#53A2C7]/45 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#53A2C7]/35 flex items-center justify-between text-xs text-[#FBFDD8]/85">
                  <span>
                    Plain text preview{textTruncated ? ' (first 512 KB shown)' : ''}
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

            {/* OTHER FORMATS */}
            {!['image', 'video', 'audio', 'pdf'].includes(item.category) &&
              !isTextLikeCategory(item.category) && (
                <div className="w-full max-w-md rounded-2xl bg-white text-[#1B2D5B] border border-[#324E90]/25 p-8 text-center space-y-4">
                  <div className="flex justify-center">
                    <FileTypeBadge category={item.category} fileName={item.fileName} size="lg" />
                  </div>
                  <div>
                    <p className="text-base font-semibold text-[#1B2D5B] break-words">{item.fileName}</p>
                    <p className="text-xs text-[#4A628A] mt-1 font-mono tabular-nums">
                      {formatBytes(item.fileSize)}
                    </p>
                  </div>
                  <p className="text-xs text-[#4A628A] leading-relaxed">
                    Browser preview is not available for this format. Download the verified file to open it on your device.
                  </p>
                  <button
                    type="button"
                    onClick={() => triggerFileDownload(item.blobUrl!, item.fileName)}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4 text-[#CFD661]" />
                    Download File
                  </button>
                </div>
              )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
