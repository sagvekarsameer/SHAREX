import React from 'react';
import {
  Clapperboard,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  Play,
} from 'lucide-react';
import type { FileCategory } from '../../types/sharex';
import { getFileCategory, getFileExtension } from '../../utils/protocol';

interface FileTypeBadgeProps {
  category?: FileCategory;
  mimeType?: string;
  fileName?: string;
  isDirectory?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Renders distinct, palette-harmonized icons for videos, images, audio, PDFs,
 * code, spreadsheets, archives, folders, and documents.
 */
export function FileTypeBadge({
  category,
  mimeType = '',
  fileName = '',
  isDirectory = false,
  size = 'md',
  className = '',
}: FileTypeBadgeProps) {
  const resolvedCategory: FileCategory =
    category || getFileCategory(mimeType, fileName);
  const ext = getFileExtension(fileName).toUpperCase().slice(0, 4);

  const boxSize =
    size === 'sm'
      ? 'w-9 h-9 rounded-lg'
      : size === 'lg'
      ? 'w-14 h-14 rounded-2xl'
      : 'w-11 h-11 rounded-xl';
  const iconSize =
    size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-7 h-7' : 'w-5 h-5';

  if (isDirectory) {
    return (
      <div
        className={`${boxSize} bg-[#CFD661]/45 border border-[#324E90]/20 text-[#324E90] flex items-center justify-center shrink-0 ${className}`}
        aria-hidden="true"
      >
        <Folder className={`${iconSize} fill-[#CFD661] text-[#324E90]`} />
      </div>
    );
  }

  switch (resolvedCategory) {
    case 'video':
      return (
        <div
          className={`${boxSize} relative bg-[#324E90] text-[#FBFDD8] border border-[#324E90] flex items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <Clapperboard className={iconSize} />
          <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#CFD661] text-[#1B2D5B] border border-[#324E90] flex items-center justify-center">
            <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
          </span>
        </div>
      );

    case 'image':
      return (
        <div
          className={`${boxSize} bg-[#53A2C7]/20 border border-[#53A2C7]/45 text-[#1B2D5B] flex items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <FileImage className={`${iconSize} text-[#324E90]`} />
        </div>
      );

    case 'audio':
      return (
        <div
          className={`${boxSize} bg-[#CFD661]/35 border border-[#324E90]/20 text-[#324E90] flex items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <FileAudio className={iconSize} />
        </div>
      );

    case 'pdf':
      return (
        <div
          className={`${boxSize} relative bg-[#324E90]/10 border border-[#324E90]/30 text-[#324E90] flex flex-col items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <FileText className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
          {size !== 'sm' && (
            <span className="text-[8px] font-mono font-bold tracking-tight leading-none mt-0.5 text-[#324E90]">
              PDF
            </span>
          )}
        </div>
      );

    case 'code':
      return (
        <div
          className={`${boxSize} bg-[#1B2D5B]/10 border border-[#324E90]/25 text-[#324E90] flex items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <FileCode2 className={iconSize} />
        </div>
      );

    case 'spreadsheet':
      return (
        <div
          className={`${boxSize} bg-[#CFD661]/40 border border-[#324E90]/20 text-[#1B2D5B] flex items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <FileSpreadsheet className={iconSize} />
        </div>
      );

    case 'archive':
      return (
        <div
          className={`${boxSize} bg-[#53A2C7]/15 border border-[#324E90]/25 text-[#324E90] flex items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <FileArchive className={iconSize} />
        </div>
      );

    case 'text':
    case 'document':
      return (
        <div
          className={`${boxSize} bg-[#FBFDD8] border border-[#324E90]/25 text-[#324E90] flex flex-col items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <FileText className={size === 'sm' ? 'w-4 h-4' : 'w-4 h-4'} />
          {size !== 'sm' && ext && (
            <span className="text-[8px] font-mono font-semibold leading-none mt-0.5 text-[#4A628A]">
              {ext}
            </span>
          )}
        </div>
      );

    default:
      return (
        <div
          className={`${boxSize} bg-[#FBFDD8] border border-[#324E90]/20 text-[#4A628A] flex items-center justify-center shrink-0 ${className}`}
          aria-hidden="true"
        >
          <File className={iconSize} />
        </div>
      );
  }
}
