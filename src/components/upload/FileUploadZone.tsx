import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { motion, AnimatePresence } from 'motion/react';
import { FolderUp, Send, Trash2, UploadCloud } from 'lucide-react';
import { useSharex } from '../../contexts/SharexContext';
import { formatBytes } from '../../utils/protocol';
import { FileTypeBadge } from '../common/FileTypeIcon';

interface StagedFile {
  id: string;
  file: File;
}

export function FileUploadZone() {
  const { room, selfPeerId, peerLinks, sendFiles } = useSharex();
  const [staged, setStaged] = useState<StagedFile[]>([]);
  const [selectedPeerIds, setSelectedPeerIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const readyPeers = useMemo(() => {
    if (!room) return [];
    return room.peers.filter((p) => {
      if (p.id === selfPeerId) return false;
      const link = peerLinks[p.id];
      return Boolean(
        link &&
          link.encryptionReady &&
          (link.status === 'connected' || link.status === 'relay')
      );
    });
  }, [room, selfPeerId, peerLinks]);

  useEffect(() => {
    setSelectedPeerIds((prev) => {
      const validIds = new Set(readyPeers.map((p) => p.id));
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept;
      return readyPeers.map((p) => p.id);
    });
  }, [readyPeers]);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return;
    const additions: StagedFile[] = acceptedFiles.map((file) => ({
      id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
      file,
    }));
    setStaged((prev) => [...prev, ...additions]);
  }, []);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    noClick: false,
    multiple: true,
  });

  const totalSize = useMemo(
    () => staged.reduce((acc, item) => acc + item.file.size, 0),
    [staged]
  );

  const handleRemove = (id: string) => {
    setStaged((prev) => prev.filter((item) => item.id !== id));
  };

  const handleTogglePeer = (peerId: string) => {
    setSelectedPeerIds((prev) =>
      prev.includes(peerId) ? prev.filter((id) => id !== peerId) : [...prev, peerId]
    );
  };

  const handleSend = async () => {
    if (staged.length === 0 || selectedPeerIds.length === 0 || sending) return;
    setSending(true);
    const filesToSend = staged.map((s) => s.file);
    setStaged([]);
    try {
      await sendFiles(filesToSend, selectedPeerIds);
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Upload Files"
      className="rounded-2xl bg-white border border-[#324E90]/18 p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#1B2D5B]">Send Files</h2>
          <p className="text-xs text-[#4A628A] mt-0.5">
            Drop videos, photos, code, or documents to stream at full speed
          </p>
        </div>
        <button
          type="button"
          onClick={open}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FBFDD8] border border-[#324E90]/25 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <FolderUp className="w-4 h-4 text-[#324E90]" />
          Browse Files
        </button>
      </div>

      {/* Dropzone Area */}
      <div
        {...getRootProps()}
        data-testid="file-dropzone"
        className={`relative rounded-2xl border-2 border-dashed px-5 py-8 sm:py-10 text-center cursor-pointer transition-all ${
          isDragActive
            ? 'border-[#324E90] bg-[#CFD661]/30 scale-[0.995]'
            : 'border-[#53A2C7]/60 bg-[#FBFDD8]/55 hover:border-[#324E90]/70'
        }`}
      >
        <input {...getInputProps()} aria-label="Select files to transfer" />
        <motion.div
          animate={isDragActive ? { scale: 1.06, y: -2 } : { scale: 1, y: 0 }}
          transition={{ duration: 0.16 }}
          className="w-12 h-12 rounded-2xl bg-[#324E90] text-[#CFD661] flex items-center justify-center mx-auto mb-3.5"
        >
          <UploadCloud className="w-6 h-6" />
        </motion.div>
        <p className="text-sm sm:text-base font-semibold text-[#1B2D5B] mb-1">
          {isDragActive ? 'Release to add files' : 'Drag and drop files here'}
        </p>
        <p className="text-xs text-[#4A628A]">
          Videos, photos, PDFs, code, archives, or documents · Parallel 64 KB E2EE streaming
        </p>
      </div>

      {/* Staged Files Queue */}
      <AnimatePresence>
        {staged.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-5 space-y-4 overflow-hidden"
          >
            <div className="flex items-center justify-between text-xs text-[#4A628A]">
              <span className="font-semibold text-[#1B2D5B] tabular-nums">
                {staged.length} {staged.length === 1 ? 'file' : 'files'} selected ·{' '}
                <span className="font-mono text-[#324E90]">{formatBytes(totalSize)}</span>
              </span>
              <button
                type="button"
                onClick={() => setStaged([])}
                className="text-xs font-medium text-[#4A628A] hover:text-[#324E90] transition-colors"
              >
                Clear all
              </button>
            </div>

            <ul className="max-h-56 overflow-y-auto divide-y divide-[#324E90]/12 rounded-xl bg-[#FBFDD8]/55 border border-[#324E90]/18 px-3">
              {staged.map((item) => (
                <li
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FileTypeBadge
                      mimeType={item.file.type}
                      fileName={item.file.name}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1B2D5B] truncate">{item.file.name}</p>
                      <p className="text-xs text-[#4A628A] font-mono tabular-nums">
                        {formatBytes(item.file.size)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemove(item.id)}
                    aria-label={`Remove ${item.file.name}`}
                    className="min-h-[38px] min-w-[38px] rounded-lg text-[#4A628A] hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>

            {/* Recipient Selection (shown when 2+ peers connected) */}
            {readyPeers.length > 1 && (
              <div className="space-y-2">
                <span className="block text-xs text-[#4A628A]">Send to devices</span>
                <div className="flex flex-wrap gap-2">
                  {readyPeers.map((peer) => {
                    const active = selectedPeerIds.includes(peer.id);
                    return (
                      <button
                        key={peer.id}
                        type="button"
                        onClick={() => handleTogglePeer(peer.id)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-[#324E90] border-[#324E90] text-[#FBFDD8]'
                            : 'bg-[#FBFDD8]/60 border-[#324E90]/20 text-[#1B2D5B] hover:border-[#324E90]'
                        }`}
                      >
                        {peer.deviceName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Send Action */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-xs text-[#4A628A]">
                {readyPeers.length === 0
                  ? 'Connect another device to start transferring.'
                  : `Ready to encrypt and send to ${selectedPeerIds.length} ${
                      selectedPeerIds.length === 1 ? 'device' : 'devices'
                    }`}
              </p>
              <button
                type="button"
                disabled={readyPeers.length === 0 || selectedPeerIds.length === 0 || sending}
                onClick={() => void handleSend()}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[#263D73] disabled:opacity-45 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4 text-[#CFD661]" />
                <span>Send Files</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
