import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Download,
  Eye,
  FilePlus2,
  FolderOpen,
  FolderX,
  HardDrive,
  Headphones,
  Laptop,
  LayoutGrid,
  List,
  Play,
  Search,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { useSharex } from '../../contexts/SharexContext';
import { useAppSelector } from '../../store';
import type { FileCategory, SharedFsEntry } from '../../types/sharex';
import { getBreadcrumbSegments, getEntriesAtFolder } from '../../utils/deviceIdentity';
import { formatBytes, getFileCategory } from '../../utils/protocol';
import { FileTypeBadge } from '../common/FileTypeIcon';
import { DirectMediaViewerModal } from '../preview/DirectMediaViewerModal';

function isDirectViewable(category: FileCategory): boolean {
  return (
    category === 'video' ||
    category === 'image' ||
    category === 'audio' ||
    category === 'pdf' ||
    category === 'text' ||
    category === 'code' ||
    category === 'spreadsheet'
  );
}

function getDirectActionMeta(category: FileCategory): {
  label: string;
  Icon: typeof Play;
} {
  if (category === 'video') return { label: 'Watch', Icon: Play };
  if (category === 'audio') return { label: 'Listen', Icon: Headphones };
  return { label: 'View', Icon: Eye };
}

export function SharedFilesystemPanel() {
  const {
    room,
    selfPeerId,
    localSharedFs,
    remoteSharedFs,
    canWriteLocalFs,
    mountLocalDirectory,
    mountLocalFiles,
    unmountLocalFs,
    requestRemoteFile,
    openDirectMedia,
    closeDirectMedia,
  } = useSharex();

  const directMediaCache = useAppSelector((s) => s.filesystem.directMediaCache);

  const [activeTarget, setActiveTarget] = useState<'local' | string>('local');
  const [currentPath, setCurrentPath] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'gallery'>('list');

  const dirInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const remotePeers = useMemo(
    () => (room ? room.peers.filter((p) => p.id !== selfPeerId) : []),
    [room, selfPeerId]
  );

  // Reset to local tab if active remote peer disconnects
  useEffect(() => {
    if (activeTarget !== 'local' && !remotePeers.some((p) => p.id === activeTarget)) {
      setActiveTarget('local');
      setCurrentPath('');
    }
  }, [activeTarget, remotePeers]);

  // Reset path & search on target change
  const handleSelectTarget = (target: 'local' | string) => {
    setActiveTarget(target);
    setCurrentPath('');
    setSearchQuery('');
  };

  const activeFs = activeTarget === 'local' ? localSharedFs : remoteSharedFs[activeTarget] || null;
  const activeRemotePeer =
    activeTarget === 'local' ? null : remotePeers.find((p) => p.id === activeTarget) || null;

  const visibleEntries: SharedFsEntry[] = useMemo(() => {
    if (!activeFs) return [];
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return activeFs.entries
        .filter((e) => e.name.toLowerCase().includes(q) || e.path.toLowerCase().includes(q))
        .slice(0, 120);
    }
    return getEntriesAtFolder(activeFs.entries, currentPath);
  }, [activeFs, currentPath, searchQuery]);

  const breadcrumbs = useMemo(() => getBreadcrumbSegments(currentPath), [currentPath]);

  const totalFileCount = useMemo(
    () => (activeFs ? activeFs.entries.filter((e) => e.kind === 'file').length : 0),
    [activeFs]
  );

  const handleMountFolderClick = async () => {
    const handled = await mountLocalDirectory();
    if (!handled) {
      dirInputRef.current?.click();
    }
  };

  const handleDirInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      void mountLocalFiles(files);
    }
    e.target.value = '';
  };

  const handleFilesInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      void mountLocalFiles(files, 'Shared Files');
    }
    e.target.value = '';
  };

  return (
    <section
      aria-label="Two-Way Shared File System"
      className="rounded-2xl bg-white border border-[#324E90]/18 p-5 sm:p-6"
    >
      {/* Hidden universal folder & file inputs for full browser/mobile/headless compatibility */}
      <input
        ref={dirInputRef}
        type="file"
        multiple
        webkitdirectory=""
        onChange={handleDirInputChange}
        className="hidden"
        aria-label="Select a local folder to share"
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        data-testid="shared-fs-files-input"
        onChange={handleFilesInputChange}
        className="hidden"
        aria-label="Pick local files to share in folder view"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#1B2D5B]">Shared Folders</h2>
          <p className="text-xs text-[#4A628A] mt-0.5">
            Watch videos and view photos directly across devices — no manual download needed
          </p>
        </div>

        {activeTarget === 'local' && localSharedFs && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleMountFolderClick()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FBFDD8] border border-[#324E90]/25 text-xs font-semibold text-[#1B2D5B] hover:border-[#324E90] whitespace-nowrap"
            >
              Change Folder
            </button>
            <button
              type="button"
              onClick={() => void unmountLocalFs()}
              aria-label="Stop sharing local folder"
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#324E90]/20 text-xs font-semibold text-red-700 hover:border-red-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FolderX className="w-3.5 h-3.5" />
              Stop
            </button>
          </div>
        )}
      </div>

      {/* Device Switcher Tabs (This Device + Connected Remote Peers) */}
      <div
        role="tablist"
        aria-label="Choose device filesystem"
        className="flex items-center gap-1 p-1 rounded-xl bg-[#FBFDD8] border border-[#324E90]/18 overflow-x-auto mb-4"
      >
        <button
          role="tab"
          type="button"
          aria-selected={activeTarget === 'local'}
          onClick={() => handleSelectTarget('local')}
          className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            activeTarget === 'local'
              ? 'bg-[#324E90] text-[#FBFDD8]'
              : 'text-[#4A628A] hover:text-[#1B2D5B]'
          }`}
        >
          <HardDrive className="w-3.5 h-3.5" />
          <span>This Device</span>
          {localSharedFs && (
            <span
              className={`font-mono text-[11px] tabular-nums ${
                activeTarget === 'local' ? 'text-[#CFD661]' : 'text-[#53A2C7]'
              }`}
            >
              {localSharedFs.entries.filter((e) => e.kind === 'file').length}
            </span>
          )}
        </button>

        {remotePeers.map((peer) => {
          const peerFs = remoteSharedFs[peer.id];
          const count = peerFs ? peerFs.entries.filter((e) => e.kind === 'file').length : 0;
          const Icon =
            peer.deviceType === 'mobile'
              ? Smartphone
              : peer.deviceType === 'tablet'
              ? Tablet
              : Laptop;
          const selected = activeTarget === peer.id;

          return (
            <button
              key={peer.id}
              role="tab"
              type="button"
              aria-selected={selected}
              onClick={() => handleSelectTarget(peer.id)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                selected
                  ? 'bg-[#324E90] text-[#FBFDD8]'
                  : 'text-[#4A628A] hover:text-[#1B2D5B]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="max-w-[140px] truncate">{peer.deviceName}</span>
              {peerFs && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    selected ? 'text-[#CFD661]' : 'text-[#53A2C7]'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Empty States or Mounted Directory Browser */}
      {!activeFs ? (
        activeTarget === 'local' ? (
          <div className="rounded-xl bg-[#FBFDD8]/65 border border-dashed border-[#324E90]/25 px-5 py-9 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#324E90] text-[#CFD661] flex items-center justify-center mx-auto">
              <FolderOpen className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#1B2D5B] mb-1">
                Share a folder from this device
              </p>
              <p className="text-xs text-[#4A628A] max-w-sm mx-auto leading-relaxed">
                Mount a local folder or pick photos and videos so connected devices can watch and browse them directly.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleMountFolderClick()}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#263D73] whitespace-nowrap"
              >
                <FolderOpen className="w-4 h-4 text-[#CFD661]" />
                Share Local Folder
              </button>
              <button
                type="button"
                onClick={() => filesInputRef.current?.click()}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-[#324E90]/25 text-[#1B2D5B] text-xs font-semibold inline-flex items-center gap-2 hover:border-[#324E90] whitespace-nowrap"
              >
                <FilePlus2 className="w-4 h-4 text-[#53A2C7]" />
                Share Files
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-[#FBFDD8]/65 border border-dashed border-[#324E90]/25 px-5 py-9 text-center space-y-2">
            <p className="text-sm font-semibold text-[#1B2D5B]">
              {activeRemotePeer?.deviceName || 'Remote device'} hasn&apos;t shared a folder yet
            </p>
            <p className="text-xs text-[#4A628A] max-w-sm mx-auto leading-relaxed">
              Ask the other device to open <strong>Shared Folders</strong> and tap{' '}
              <strong>Share Local Folder</strong> or <strong>Share Files</strong> for instant direct viewing.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-3.5">
          {/* Folder Summary + Search + List/Gallery Switch */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#4A628A]">
              <span className="font-semibold text-[#1B2D5B]">{activeFs.rootName}</span>
              <span aria-hidden="true" className="text-[#53A2C7]">·</span>
              <span className="font-mono tabular-nums">
                {totalFileCount} {totalFileCount === 1 ? 'file' : 'files'}
              </span>
              {activeTarget === 'local' && canWriteLocalFs && (
                <>
                  <span aria-hidden="true" className="text-[#53A2C7]">·</span>
                  <span className="text-[#324E90] font-semibold">Direct save enabled</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-52">
                <Search className="w-3.5 h-3.5 text-[#4A628A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search folder..."
                  aria-label="Search shared folder"
                  className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#FBFDD8]/70 border border-[#324E90]/20 text-xs text-[#1B2D5B] placeholder:text-[#4A628A]/60 focus:border-[#324E90] focus:outline-none"
                />
              </div>

              <div
                role="group"
                aria-label="Folder view layout"
                className="inline-flex items-center p-0.5 rounded-lg bg-[#FBFDD8] border border-[#324E90]/20 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-pressed={viewMode === 'list'}
                  aria-label="List view"
                  className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
                    viewMode === 'list'
                      ? 'bg-[#324E90] text-[#FBFDD8]'
                      : 'text-[#4A628A] hover:text-[#1B2D5B]'
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('gallery')}
                  aria-pressed={viewMode === 'gallery'}
                  aria-label="Media gallery view"
                  className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
                    viewMode === 'gallery'
                      ? 'bg-[#324E90] text-[#FBFDD8]'
                      : 'text-[#4A628A] hover:text-[#1B2D5B]'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Clickable Breadcrumbs */}
          {!searchQuery.trim() && (
            <nav aria-label="Folder breadcrumbs" className="flex flex-wrap items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => setCurrentPath('')}
                className={`px-2 py-1 rounded-md font-semibold transition-colors ${
                  currentPath === ''
                    ? 'bg-[#CFD661]/45 text-[#1B2D5B]'
                    : 'text-[#4A628A] hover:text-[#324E90]'
                }`}
              >
                {activeFs.rootName}
              </button>
              {breadcrumbs.map((seg) => (
                <React.Fragment key={seg.path}>
                  <ChevronRight className="w-3.5 h-3.5 text-[#53A2C7]" />
                  <button
                    type="button"
                    onClick={() => setCurrentPath(seg.path)}
                    className={`px-2 py-1 rounded-md font-semibold transition-colors ${
                      currentPath === seg.path
                        ? 'bg-[#CFD661]/45 text-[#1B2D5B]'
                        : 'text-[#4A628A] hover:text-[#324E90]'
                    }`}
                  >
                    {seg.label}
                  </button>
                </React.Fragment>
              ))}
            </nav>
          )}

          {/* File & Subfolder Rows OR Media Gallery Grid */}
          {visibleEntries.length === 0 ? (
            <div className="rounded-xl bg-[#FBFDD8]/50 border border-[#324E90]/15 py-8 text-center text-xs text-[#4A628A]">
              {searchQuery.trim() ? 'No matching files in this folder.' : 'This folder is empty.'}
            </div>
          ) : viewMode === 'list' ? (
            <ul
              data-testid="shared-fs-list"
              className="divide-y divide-[#324E90]/12 rounded-xl bg-[#FBFDD8]/45 border border-[#324E90]/18 max-h-96 overflow-y-auto px-3"
            >
              {visibleEntries.map((entry) => {
                const category =
                  entry.kind === 'file' ? getFileCategory(entry.mimeType, entry.name) : 'other';
                const canWatchOrView = entry.kind === 'file' && isDirectViewable(category);
                const { label: actionLabel, Icon: ActionIcon } = getDirectActionMeta(category);
                const cached = directMediaCache[`${activeTarget}:${entry.id}`];

                return (
                  <li
                    key={entry.id}
                    data-testid="shared-fs-entry"
                    className="py-2.5 flex items-center justify-between gap-2.5"
                  >
                    {entry.kind === 'directory' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCurrentPath(entry.path);
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                      >
                        <FileTypeBadge isDirectory fileName={entry.name} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1B2D5B] group-hover:text-[#324E90] truncate">
                            {entry.name}
                          </p>
                          <p className="text-[11px] text-[#4A628A]">Folder</p>
                        </div>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (canWatchOrView) {
                              void openDirectMedia(activeTarget, entry);
                            } else if (activeTarget !== 'local') {
                              void requestRemoteFile(activeTarget, entry.id, entry.name);
                            }
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                        >
                          <FileTypeBadge
                            mimeType={entry.mimeType}
                            fileName={entry.name}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#1B2D5B] group-hover:text-[#324E90] truncate">
                              {entry.name}
                            </p>
                            <p className="text-[11px] text-[#4A628A] font-mono tabular-nums truncate">
                              {formatBytes(entry.size)}
                              {cached?.status === 'ready' ? ' · Instant' : ''}
                              {searchQuery.trim() ? ` · /${entry.path}` : ''}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {canWatchOrView && (
                            <button
                              type="button"
                              onClick={() => void openDirectMedia(activeTarget, entry)}
                              aria-label={`${actionLabel} ${entry.name} directly`}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#324E90] text-[#FBFDD8] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#263D73] whitespace-nowrap"
                            >
                              <ActionIcon className="w-3.5 h-3.5 text-[#CFD661]" />
                              {actionLabel}
                            </button>
                          )}

                          {activeTarget !== 'local' && (
                            <button
                              type="button"
                              onClick={() =>
                                void requestRemoteFile(activeTarget, entry.id, entry.name)
                              }
                              aria-label={`Pull ${entry.name} from ${activeRemotePeer?.deviceName || 'peer'}`}
                              title="Download copy to Transfers"
                              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                                canWatchOrView
                                  ? 'px-2.5 bg-white border border-[#324E90]/22 text-[#1B2D5B] hover:border-[#324E90]'
                                  : 'px-3 bg-[#324E90] text-[#FBFDD8] hover:bg-[#263D73]'
                              }`}
                            >
                              <Download
                                className={`w-3.5 h-3.5 ${
                                  canWatchOrView ? 'text-[#53A2C7]' : 'text-[#CFD661]'
                                }`}
                              />
                              <span className={canWatchOrView ? 'hidden sm:inline' : ''}>Pull</span>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div
              data-testid="shared-fs-gallery"
              className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-96 overflow-y-auto pr-0.5"
            >
              {visibleEntries.map((entry) => {
                if (entry.kind === 'directory') {
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setCurrentPath(entry.path);
                      }}
                      className="rounded-xl bg-[#FBFDD8]/70 border border-[#324E90]/20 hover:border-[#324E90] p-3 text-left flex flex-col justify-between gap-3 transition-colors"
                    >
                      <div className="aspect-video rounded-lg bg-[#324E90]/8 flex items-center justify-center">
                        <FileTypeBadge isDirectory fileName={entry.name} size="md" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1B2D5B] truncate">
                          {entry.name}
                        </p>
                        <p className="text-[11px] text-[#4A628A]">Folder</p>
                      </div>
                    </button>
                  );
                }

                const category = getFileCategory(entry.mimeType, entry.name);
                const canWatchOrView = isDirectViewable(category);
                const { label: actionLabel, Icon: ActionIcon } = getDirectActionMeta(category);
                const cached = directMediaCache[`${activeTarget}:${entry.id}`];

                return (
                  <div
                    key={entry.id}
                    data-testid="shared-fs-gallery-card"
                    className="rounded-xl bg-[#FBFDD8]/65 border border-[#324E90]/20 hover:border-[#324E90] p-2.5 flex flex-col justify-between gap-2.5 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (canWatchOrView) {
                          void openDirectMedia(activeTarget, entry);
                        } else if (activeTarget !== 'local') {
                          void requestRemoteFile(activeTarget, entry.id, entry.name);
                        }
                      }}
                      className="w-full text-left space-y-2 group"
                    >
                      <div className="relative aspect-video rounded-lg bg-white border border-[#324E90]/12 overflow-hidden flex items-center justify-center">
                        {category === 'image' && cached?.status === 'ready' && cached.blobUrl ? (
                          <img
                            src={cached.blobUrl}
                            alt={entry.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        ) : (
                          <FileTypeBadge
                            category={category}
                            mimeType={entry.mimeType}
                            fileName={entry.name}
                            size="md"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1B2D5B] group-hover:text-[#324E90] truncate">
                          {entry.name}
                        </p>
                        <p className="text-[11px] font-mono text-[#4A628A] tabular-nums">
                          {formatBytes(entry.size)}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5">
                      {canWatchOrView && (
                        <button
                          type="button"
                          onClick={() => void openDirectMedia(activeTarget, entry)}
                          className="flex-1 min-h-[34px] px-2 py-1 rounded-lg bg-[#324E90] text-[#FBFDD8] text-[11px] font-semibold inline-flex items-center justify-center gap-1 hover:bg-[#263D73]"
                        >
                          <ActionIcon className="w-3 h-3 text-[#CFD661]" />
                          {actionLabel}
                        </button>
                      )}
                      {activeTarget !== 'local' && (
                        <button
                          type="button"
                          onClick={() => void requestRemoteFile(activeTarget, entry.id, entry.name)}
                          aria-label={`Pull ${entry.name}`}
                          className={`${
                            canWatchOrView ? 'w-9' : 'flex-1 px-2'
                          } min-h-[34px] rounded-lg bg-white border border-[#324E90]/22 text-[#1B2D5B] hover:border-[#324E90] inline-flex items-center justify-center gap-1 text-[11px] font-semibold`}
                        >
                          <Download className="w-3.5 h-3.5 text-[#53A2C7]" />
                          {!canWatchOrView && <span>Pull</span>}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Direct Media Lightbox Player (Videos, Images, Audio, PDF, Code) */}
      <DirectMediaViewerModal
        folderEntries={visibleEntries}
        activeTarget={activeTarget}
        onSelectEntry={(entry) => void openDirectMedia(activeTarget, entry)}
        onClose={closeDirectMedia}
      />
    </section>
  );
}
