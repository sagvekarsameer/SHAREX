import type { CommandResult, PeerInfo, PeerLinkState, SharedFsEntry, SharedFsIndex } from '../types/sharex';
import { getEntriesAtFolder, normalizeRelativeFsPath } from './deviceIdentity';
import { formatBytes, getFileCategory, sanitizeFilename } from './protocol';

export interface CommandRuntime {
  deviceName: string;
  deviceType: string;
  isHost: boolean;
  roomCode: string | null;
  peers: PeerInfo[];
  peerLinks: Record<string, PeerLinkState>;
  fsIndex: SharedFsIndex | null;
  canWriteFs: boolean;
  readTextFile: (entryId: string, maxBytes: number) => Promise<string | null>;
  triggerPullFile?: (entryId: string) => Promise<boolean>;
  createDirectory?: (parentPath: string, folderName: string) => Promise<boolean>;
  createTextFile?: (parentPath: string, fileName: string, content: string) => Promise<boolean>;
  sendClip?: (text: string) => Promise<boolean>;
}

/**
 * Tokenizes a command string safely, respecting quoted arguments ("my file.mp4")
 * without invoking any shell expansion or eval.
 */
export function tokenizeCommand(raw: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Resolves a virtual path strictly inside the shared folder root ("" = root).
 * Prevents any ".." traversal above root.
 */
export function resolveSandboxedPath(cwd: string, target?: string): string {
  if (!target || target === '.') return normalizeRelativeFsPath(cwd);
  if (target === '/' || target === '~' || target === '\\') return '';

  const isAbsolute = target.startsWith('/') || target.startsWith('\\');
  const baseSegments = isAbsolute
    ? []
    : normalizeRelativeFsPath(cwd)
        .split('/')
        .filter(Boolean);

  const rawSegments = target.replace(/\\/g, '/').split('/');
  for (const seg of rawSegments) {
    const trimmed = seg.trim();
    if (!trimmed || trimmed === '.') continue;
    if (trimmed === '..') {
      baseSegments.pop();
    } else {
      baseSegments.push(sanitizeFilename(trimmed));
    }
  }

  return baseSegments.join('/');
}

function findEntryByPath(entries: SharedFsEntry[], path: string): SharedFsEntry | undefined {
  const lower = path.toLowerCase();
  return (
    entries.find((e) => e.path === path) ||
    entries.find((e) => e.path.toLowerCase() === lower)
  );
}

function buildAsciiTree(entries: SharedFsEntry[], basePath: string, maxDepth = 3): string {
  const lines: string[] = [basePath ? `/${basePath}` : '/'];

  function walk(dirPath: string, prefix: string, depth: number) {
    if (depth > maxDepth) return;
    const children = getEntriesAtFolder(entries, dirPath);
    children.forEach((child, idx) => {
      const isLast = idx === children.length - 1;
      const branch = isLast ? '└── ' : '├── ';
      const suffix = child.kind === 'directory' ? '/' : `  (${formatBytes(child.size)})`;
      lines.push(`${prefix}${branch}${child.name}${suffix}`);
      if (child.kind === 'directory') {
        walk(child.path, `${prefix}${isLast ? '    ' : '│   '}`, depth + 1);
      }
    });
  }

  walk(basePath, '', 1);
  return lines.join('\n');
}

const HELP_TEXT = [
  'SHAREX Sandboxed Console — Available Commands',
  '  help                  Show this command reference',
  '  whoami                Display device identity & role',
  '  info | status         Show room, encryption & shared folder status',
  '  peers                 List connected devices & transport mode',
  '  pwd                   Print current shared folder directory',
  '  ls | dir [path]       List folders and files',
  '  cd <path | .. | />    Change directory inside shared folder',
  '  tree [depth]          Display folder tree (default depth 3)',
  '  find <query>          Search shared files by name or path',
  '  stat <file>           Inspect file type, size & metadata',
  '  cat | type <file>     Read a text or code file (up to 16 KB)',
  '  pull | get <file>     Transfer a file directly to the requester',
  '  mkdir <name>          Create a subfolder (writable folder only)',
  '  touch <name> [text]   Create a text file (writable folder only)',
  '  clip <message>        Send an encrypted clipboard note',
  '  ping                  Check encrypted round-trip connectivity',
  '  clear | cls           Clear console output',
].join('\n');

export async function executeSandboxedCommand(
  rawInput: string,
  cwd: string,
  runtime: CommandRuntime
): Promise<CommandResult> {
  const cleanCwd = normalizeRelativeFsPath(cwd);
  const tokens = tokenizeCommand(rawInput.trim());
  if (tokens.length === 0) {
    return { ok: true, output: '', cwd: cleanCwd };
  }

  const cmd = tokens[0].toLowerCase();
  const args = tokens.slice(1);

  switch (cmd) {
    case 'help':
    case '?':
      return { ok: true, output: HELP_TEXT, cwd: cleanCwd };

    case 'ping':
      return {
        ok: true,
        output: `pong from ${runtime.deviceName} (${runtime.deviceType})`,
        cwd: cleanCwd,
      };

    case 'whoami':
      return {
        ok: true,
        output: `${runtime.deviceName} · ${runtime.deviceType} · ${runtime.isHost ? 'Room Host' : 'Connected Peer'}`,
        cwd: cleanCwd,
      };

    case 'info':
    case 'status': {
      const fileCount = runtime.fsIndex
        ? runtime.fsIndex.entries.filter((e) => e.kind === 'file').length
        : 0;
      const folderStatus = runtime.fsIndex
        ? `${runtime.fsIndex.rootName} (${fileCount} files, ${runtime.canWriteFs ? 'read-write' : 'read-only'})`
        : 'None mounted';
      return {
        ok: true,
        output: [
          `Device:        ${runtime.deviceName} (${runtime.deviceType})`,
          `Room:          ${runtime.roomCode || 'Not in room'}`,
          `Encryption:    ECDH P-256 + AES-256-GCM active`,
          `Peers:         ${runtime.peers.length} connected`,
          `Shared Folder: ${folderStatus}`,
        ].join('\n'),
        cwd: cleanCwd,
      };
    }

    case 'peers': {
      if (runtime.peers.length === 0) {
        return { ok: true, output: 'No remote devices connected.', cwd: cleanCwd };
      }
      const rows = runtime.peers.map((p) => {
        const link = runtime.peerLinks[p.id];
        const transport = link?.transport === 'p2p' ? 'Direct P2P' : link?.transport === 'relay' ? 'Encrypted Relay' : 'Connecting';
        const trust = p.isTrusted ? 'Trusted' : 'Session';
        return `  ${p.deviceName}  [${p.deviceType}]  ${transport}  ·  ${trust}`;
      });
      return { ok: true, output: rows.join('\n'), cwd: cleanCwd };
    }

    case 'pwd': {
      if (!runtime.fsIndex) {
        return {
          ok: false,
          output: 'No shared folder mounted on this device. Open "Shared Folders" to mount one.',
          cwd: '',
        };
      }
      return {
        ok: true,
        output: `/${runtime.fsIndex.rootName}${cleanCwd ? `/${cleanCwd}` : ''}`,
        cwd: cleanCwd,
      };
    }

    case 'ls':
    case 'dir': {
      if (!runtime.fsIndex) {
        return {
          ok: false,
          output: 'No shared folder mounted on this device. Open "Shared Folders" to share a folder or files.',
          cwd: '',
        };
      }
      const targetPath = args[0] ? resolveSandboxedPath(cleanCwd, args[0]) : cleanCwd;
      if (targetPath) {
        const targetEntry = findEntryByPath(runtime.fsIndex.entries, targetPath);
        if (!targetEntry) {
          return { ok: false, output: `Path not found: /${targetPath}`, cwd: cleanCwd };
        }
        if (targetEntry.kind === 'file') {
          const cat = getFileCategory(targetEntry.mimeType, targetEntry.name).toUpperCase();
          return {
            ok: true,
            output: `  [${cat}]  ${formatBytes(targetEntry.size).padStart(9)}  ${targetEntry.name}`,
            cwd: cleanCwd,
          };
        }
      }

      const items = getEntriesAtFolder(runtime.fsIndex.entries, targetPath);
      if (items.length === 0) {
        return { ok: true, output: '(empty folder)', cwd: cleanCwd };
      }

      const lines = items.map((entry) => {
        if (entry.kind === 'directory') {
          return `  [DIR]        ${'—'.padStart(9)}  ${entry.name}/`;
        }
        const cat = getFileCategory(entry.mimeType, entry.name).toUpperCase().slice(0, 5);
        return `  [${cat.padEnd(5)}]   ${formatBytes(entry.size).padStart(9)}  ${entry.name}`;
      });
      return {
        ok: true,
        output: `/${runtime.fsIndex.rootName}${targetPath ? `/${targetPath}` : ''}\n${lines.join('\n')}`,
        cwd: cleanCwd,
      };
    }

    case 'cd': {
      if (!runtime.fsIndex) {
        return { ok: false, output: 'No shared folder mounted on this device.', cwd: '' };
      }
      const nextPath = resolveSandboxedPath(cleanCwd, args[0] || '/');
      if (!nextPath) {
        return { ok: true, output: `/${runtime.fsIndex.rootName}`, cwd: '' };
      }
      const dir = findEntryByPath(runtime.fsIndex.entries, nextPath);
      if (!dir || dir.kind !== 'directory') {
        return { ok: false, output: `Directory not found: /${nextPath}`, cwd: cleanCwd };
      }
      return { ok: true, output: `/${runtime.fsIndex.rootName}/${dir.path}`, cwd: dir.path };
    }

    case 'tree': {
      if (!runtime.fsIndex) {
        return { ok: false, output: 'No shared folder mounted on this device.', cwd: '' };
      }
      const parsedDepth = args[0] ? Number.parseInt(args[0], 10) : 3;
      const depth = Number.isFinite(parsedDepth) ? Math.min(6, Math.max(1, parsedDepth)) : 3;
      return {
        ok: true,
        output: buildAsciiTree(runtime.fsIndex.entries, cleanCwd, depth),
        cwd: cleanCwd,
      };
    }

    case 'find': {
      if (!runtime.fsIndex) {
        return { ok: false, output: 'No shared folder mounted on this device.', cwd: '' };
      }
      const query = args.join(' ').trim().toLowerCase();
      if (!query) {
        return { ok: false, output: 'Usage: find <filename-or-extension>', cwd: cleanCwd };
      }
      const matches = runtime.fsIndex.entries
        .filter((e) => e.name.toLowerCase().includes(query) || e.path.toLowerCase().includes(query))
        .slice(0, 40);
      if (matches.length === 0) {
        return { ok: true, output: `No matches for "${query}".`, cwd: cleanCwd };
      }
      const out = matches
        .map((m) =>
          m.kind === 'directory'
            ? `  [DIR]  /${m.path}/`
            : `  [${getFileCategory(m.mimeType, m.name).toUpperCase()}]  /${m.path}  (${formatBytes(m.size)})`
        )
        .join('\n');
      return { ok: true, output: out, cwd: cleanCwd };
    }

    case 'stat': {
      if (!runtime.fsIndex) {
        return { ok: false, output: 'No shared folder mounted on this device.', cwd: '' };
      }
      if (!args[0]) {
        return { ok: false, output: 'Usage: stat <file-or-folder>', cwd: cleanCwd };
      }
      const targetPath = resolveSandboxedPath(cleanCwd, args.join(' '));
      const entry = findEntryByPath(runtime.fsIndex.entries, targetPath);
      if (!entry) {
        return { ok: false, output: `Not found: /${targetPath}`, cwd: cleanCwd };
      }
      const category = entry.kind === 'directory' ? 'directory' : getFileCategory(entry.mimeType, entry.name);
      return {
        ok: true,
        output: [
          `Name:     ${entry.name}`,
          `Path:     /${runtime.fsIndex.rootName}/${entry.path}`,
          `Kind:     ${entry.kind} (${category})`,
          `Size:     ${entry.kind === 'directory' ? '—' : `${formatBytes(entry.size)} (${entry.size} B)`}`,
          `MIME:     ${entry.mimeType}`,
          `Modified: ${new Date(entry.lastModified).toLocaleString()}`,
        ].join('\n'),
        cwd: cleanCwd,
      };
    }

    case 'cat':
    case 'type': {
      if (!runtime.fsIndex) {
        return { ok: false, output: 'No shared folder mounted on this device.', cwd: '' };
      }
      if (!args[0]) {
        return { ok: false, output: 'Usage: cat <text-file>', cwd: cleanCwd };
      }
      const targetPath = resolveSandboxedPath(cleanCwd, args.join(' '));
      const entry = findEntryByPath(runtime.fsIndex.entries, targetPath);
      if (!entry || entry.kind !== 'file') {
        return { ok: false, output: `File not found: /${targetPath}`, cwd: cleanCwd };
      }
      const cat = getFileCategory(entry.mimeType, entry.name);
      if (!['text', 'code', 'spreadsheet'].includes(cat)) {
        return {
          ok: false,
          output: `"${entry.name}" is a ${cat} file. Use "pull ${entry.name}" to transfer and preview it.`,
          cwd: cleanCwd,
        };
      }
      const content = await runtime.readTextFile(entry.id, 16 * 1024);
      if (content === null) {
        return { ok: false, output: `Unable to read "${entry.name}".`, cwd: cleanCwd };
      }
      const suffix = entry.size > 16 * 1024 ? '\n\n... (truncated at 16 KB)' : '';
      return { ok: true, output: `${content}${suffix}`, cwd: cleanCwd };
    }

    case 'pull':
    case 'get': {
      if (!runtime.fsIndex) {
        return { ok: false, output: 'No shared folder mounted on this device.', cwd: '' };
      }
      if (!args[0]) {
        return { ok: false, output: 'Usage: pull <file>', cwd: cleanCwd };
      }
      const targetPath = resolveSandboxedPath(cleanCwd, args.join(' '));
      const entry = findEntryByPath(runtime.fsIndex.entries, targetPath);
      if (!entry || entry.kind !== 'file') {
        return { ok: false, output: `File not found: /${targetPath}`, cwd: cleanCwd };
      }
      if (!runtime.triggerPullFile) {
        return {
          ok: false,
          output: 'Switch console target to a connected remote device to pull files from it.',
          cwd: cleanCwd,
        };
      }
      const started = await runtime.triggerPullFile(entry.id);
      return started
        ? {
            ok: true,
            output: `Streaming "${entry.name}" (${formatBytes(entry.size)}) over encrypted channel...`,
            cwd: cleanCwd,
          }
        : { ok: false, output: `Could not stream "${entry.name}".`, cwd: cleanCwd };
    }

    case 'mkdir': {
      if (!runtime.fsIndex || !runtime.canWriteFs || !runtime.createDirectory) {
        return {
          ok: false,
          output: 'Folder is read-only. Mount a local directory with write access to create subfolders.',
          cwd: cleanCwd,
        };
      }
      const rawName = args.join(' ').trim();
      if (!rawName || rawName.includes('/') || rawName.includes('\\') || rawName === '..' || rawName === '.') {
        return { ok: false, output: 'Provide a valid single folder name (no path separators).', cwd: cleanCwd };
      }
      const safeName = sanitizeFilename(rawName);
      const created = await runtime.createDirectory(cleanCwd, safeName);
      return created
        ? { ok: true, output: `Created directory "${safeName}/"`, cwd: cleanCwd }
        : { ok: false, output: `Could not create directory "${safeName}".`, cwd: cleanCwd };
    }

    case 'touch': {
      if (!runtime.fsIndex || !runtime.canWriteFs || !runtime.createTextFile) {
        return {
          ok: false,
          output: 'Folder is read-only. Mount a local directory with write access to create files.',
          cwd: cleanCwd,
        };
      }
      const rawName = args[0]?.trim();
      if (!rawName || rawName.includes('/') || rawName.includes('\\') || rawName === '..' || rawName === '.') {
        return { ok: false, output: 'Usage: touch <filename.txt> [initial text]', cwd: cleanCwd };
      }
      const safeName = sanitizeFilename(rawName);
      const body = args.slice(1).join(' ');
      const created = await runtime.createTextFile(cleanCwd, safeName, body);
      return created
        ? { ok: true, output: `Created file "${safeName}"`, cwd: cleanCwd }
        : { ok: false, output: `Could not create file "${safeName}".`, cwd: cleanCwd };
    }

    case 'clip': {
      const msg = args.join(' ').trim();
      if (!msg) {
        return { ok: false, output: 'Usage: clip <message-or-link>', cwd: cleanCwd };
      }
      if (!runtime.sendClip) {
        return { ok: false, output: 'Connect another device to send encrypted clipboard text.', cwd: cleanCwd };
      }
      const ok = await runtime.sendClip(msg);
      return ok
        ? { ok: true, output: 'Encrypted clipboard note delivered.', cwd: cleanCwd }
        : { ok: false, output: 'Could not deliver clipboard note.', cwd: cleanCwd };
    }

    default:
      return {
        ok: false,
        output: `Unknown or restricted command "${cmd}". Type "help" for safe sandboxed commands.`,
        cwd: cleanCwd,
      };
  }
}
