import React, { useMemo, useState } from 'react';
import { Check, Copy, Lock, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useSharex } from '../../contexts/SharexContext';

export function EncryptedNotesPanel() {
  const { room, selfPeerId, peerLinks, notes, sendNote } = useSharex();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const readyPeerIds = useMemo(() => {
    if (!room) return [];
    return room.peers
      .filter((p) => {
        if (p.id === selfPeerId) return false;
        const link = peerLinks[p.id];
        return Boolean(
          link &&
            link.encryptionReady &&
            (link.status === 'connected' || link.status === 'relay')
        );
      })
      .map((p) => p.id);
  }, [room, selfPeerId, peerLinks]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || readyPeerIds.length === 0 || sending) return;
    setSending(true);
    try {
      await sendNote(draft, readyPeerIds);
      setDraft('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to send encrypted note.');
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success('Copied to clipboard');
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      toast.error('Clipboard copy unavailable.');
    }
  };

  return (
    <section
      aria-label="Encrypted Clipboard and Notes"
      className="rounded-2xl bg-white border border-[#324E90]/18 p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#1B2D5B]">Encrypted Clipboard</h2>
          <p className="text-xs text-[#4A628A] mt-0.5">
            Share links, codes, or quick text snippets across your devices
          </p>
        </div>
        <Lock className="w-4 h-4 text-[#53A2C7] shrink-0" aria-hidden="true" />
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <label htmlFor="sharex-encrypted-note" className="sr-only">
          Encrypted note or URL
        </label>
        <input
          id="sharex-encrypted-note"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            readyPeerIds.length > 0
              ? 'Paste a link or snippet to send...'
              : 'Connect a device to share snippets...'
          }
          disabled={readyPeerIds.length === 0}
          className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/22 text-sm text-[#1B2D5B] placeholder:text-[#4A628A]/60 focus:border-[#324E90] focus:outline-none disabled:opacity-55"
        />
        <button
          type="submit"
          disabled={!draft.trim() || readyPeerIds.length === 0 || sending}
          aria-label="Send encrypted note"
          className="min-h-[44px] px-4 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-xs inline-flex items-center gap-1.5 hover:bg-[#263D73] disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5 text-[#CFD661]" />
          <span>Send</span>
        </button>
      </form>

      {notes.length > 0 && (
        <ul className="mt-4 space-y-2 max-h-48 overflow-y-auto">
          {notes.map((note) => (
            <li
              key={note.id}
              data-testid="encrypted-note-item"
              className="rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/18 px-3.5 py-2.5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs text-[#4A628A] mb-1">
                  {note.direction === 'incoming' ? `From ${note.peerName}` : `Sent to ${note.peerName}`}
                </p>
                <p className="text-sm text-[#1B2D5B] break-all whitespace-pre-wrap">{note.text}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(note.id, note.text)}
                aria-label="Copy note text"
                className="min-h-[36px] min-w-[36px] rounded-lg bg-white border border-[#324E90]/20 text-[#324E90] hover:border-[#324E90] flex items-center justify-center shrink-0"
              >
                {copiedId === note.id ? (
                  <Check className="w-3.5 h-3.5 text-[#324E90]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
