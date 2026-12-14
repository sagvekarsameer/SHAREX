import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  GoogleAuthExpiredError,
  fetchDriveMediaBlob,
  type DriveFileItem,
} from '../../services/googleDriveClient';
import { formatBytes } from '../../utils/protocol';

interface DriveMediaLightboxProps {
  file: DriveFileItem | null;
  allFiles: DriveFileItem[];
  accessToken: string | null;
  onSelectFile: (file: DriveFileItem) => void;
  onClose: () => void;
  onAuthExpired: () => void;
  onSendToConnectedDevices?: (file: File) => Promise<void>;
  connectedPeerCount?: number;
}

export function DriveMediaLightbox({
  file,
  allFiles,
  accessToken,
  onSelectFile,
  onClose,
  onAuthExpired,
  onSendToConnectedDevices,
  connectedPeerCount = 0,
}: DriveMediaLightboxProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [media, setMedia] = useState<{
    blob: Blob;
    objectUrl: string;
    downloadName: string;
    fromCache: boolean;
  } | null>(null);
  const [sendingToPeers, setSendingToPeers] = useState(false);

  const previewableList = allFiles.filter((f) => !f.isFolder);
  const currentIdx = file ? previewableList.findIndex((f) => f.id === file.id) : -1;

  useEffect(() => {
    if (!file || !accessToken) {
      setMedia(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMedia(null);

    void fetchDriveMediaBlob({ accessToken, file })
      .then((res) => {
        if (!cancelled) setMedia(res);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof GoogleAuthExpiredError) {
          onAuthExpired();
          onClose();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load preview.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [file, accessToken, onAuthExpired, onClose]);

  useEffect(() => {
    if (!file) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && currentIdx > 0) {
        onSelectFile(previewableList[currentIdx - 1]);
      }
      if (e.key === 'ArrowRight' && currentIdx >= 0 && currentIdx < previewableList.length - 1) {
        onSelectFile(previewableList[currentIdx + 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, currentIdx, previewableList, onSelectFile, onClose]);

  if (!file) return null;

  const handleDownload = () => {
    if (!media) return;
    const a = document.createElement('a');
    a.href = media.objectUrl;
    a.download = media.downloadName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast.success(`Downloaded ${media.downloadName}`);
  };

  const handleSendToDevices = async () => {
    if (!media || !onSendToConnectedDevices) return;
    setSendingToPeers(true);
    try {
      const f = new File([media.blob], media.downloadName, {
        type: media.blob.type || file.mimeType,
      });
      await onSendToConnectedDevices(f);
      toast.success(`Sent ${media.downloadName} to connected devices`);
    } catch {
      toast.error('Unable to send file to connected devices.');
    } finally {
      setSendingToPeers(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1B2D5B]/90 backdrop-blur-md flex flex-col text-[#FBFDD8]"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${file.name}`}
    >
      {/* Top Bar */}
      <div className="h-14 px-4 sm:px-6 border-b border-white/12 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{file.name}</p>
          <p className="text-xs text-[#FBFDD8]/70 font-mono tabular-nums truncate">
            {file.size > 0 ? formatBytes(file.size) : 'Google Workspace'}
            {media ? ` · ${media.fromCache ? 'Instant cache' : 'Synced from Drive'}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onSendToConnectedDevices && connectedPeerCount > 0 && media && (
            <button
              type="button"
              disabled={sendingToPeers}
              onClick={() => void handleSendToDevices()}
              className="min-h-[38px] px-3 rounded-lg bg-[#CFD661] text-[#1B2D5B] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#c4cc50] whitespace-nowrap disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Send to Devices</span>
            </button>
          )}

          {media && (
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[38px] px-3 rounded-lg bg-white/12 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#CFD661]" />
              <span>Download</span>
            </button>
          )}

          {file.webViewLink && (
            <a
              href={file.webViewLink}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open in Google Drive"
              className="min-h-[38px] min-w-[38px] rounded-lg bg-white/10 hover:bg-white/20 inline-flex items-center justify-center"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close media viewer"
            className="min-h-[38px] min-w-[38px] rounded-lg bg-white/10 hover:bg-white/20 inline-flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8 overflow-hidden">
        {currentIdx > 0 && (
          <button
            type="button"
            onClick={() => onSelectFile(previewableList[currentIdx - 1])}
            aria-label="Previous file"
            className="absolute left-3 sm:left-5 z-10 min-h-[44px] min-w-[44px] rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {currentIdx >= 0 && currentIdx < previewableList.length - 1 && (
          <button
            type="button"
            onClick={() => onSelectFile(previewableList[currentIdx + 1])}
            aria-label="Next file"
            className="absolute right-3 sm:right-5 z-10 min-h-[44px] min-w-[44px] rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {loading ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-[#CFD661]" />
            <p className="text-sm font-medium">Loading media into secure cache...</p>
          </div>
        ) : error ? (
          <div className="max-w-md rounded-2xl bg-white/10 border border-white/15 p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-white">Preview unavailable</p>
            <p className="text-xs text-[#FBFDD8]/80">{error}</p>
          </div>
        ) : media ? (
          file.category === 'image' ? (
            <img
              src={media.objectUrl}
              alt={file.name}
              referrerPolicy="no-referrer"
              className="max-h-full max-w-full object-contain rounded-xl shadow-2xl"
            />
          ) : file.category === 'video' ? (
            <video
              src={media.objectUrl}
              controls
              autoPlay
              playsInline
              className="max-h-full max-w-full rounded-xl shadow-2xl bg-black"
            />
          ) : file.category === 'audio' ? (
            <div className="w-full max-w-md rounded-2xl bg-white/10 border border-white/15 p-6 space-y-4 text-center">
              <p className="text-sm font-semibold truncate">{file.name}</p>
              <audio src={media.objectUrl} controls className="w-full" />
            </div>
          ) : file.category === 'pdf' || media.blob.type === 'application/pdf' ? (
            <iframe
              src={media.objectUrl}
              title={file.name}
              className="w-full max-w-4xl h-full rounded-xl bg-white"
            />
          ) : (
            <div className="max-w-md rounded-2xl bg-white/10 border border-white/15 p-6 text-center space-y-4">
              <FileText className="w-10 h-10 text-[#CFD661] mx-auto" />
              <div>
                <p className="text-sm font-semibold text-white">{media.downloadName}</p>
                <p className="text-xs text-[#FBFDD8]/75 mt-1">
                  Cached and ready to download directly to this device.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[42px] px-5 rounded-xl bg-[#CFD661] text-[#1B2D5B] text-sm font-bold inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Download File
              </button>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
