/**
 * The backup file format. Pure functions only, so tests can run them in Node.
 *
 * Layout of a .sitebackup file:
 *   12 bytes   ASCII magic "SITEDAILYBK1"
 *    4 bytes   manifest length in bytes, unsigned little-endian
 *    N bytes   manifest, UTF-8 JSON (see BackupManifest)
 *    ...       the bytes of every file in manifest.files, one after another
 *
 * A plain container rather than zip: files are copied in chunks with no
 * compression library, so even a few GB of photos never sit in memory at once.
 */

export const BACKUP_MAGIC = 'SITEDAILYBK1';
export const BACKUP_FORMAT = 'site-daily-report-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_EXTENSION = '.sitebackup';
export const BACKUP_HEADER_BYTES = BACKUP_MAGIC.length + 4;

export type BackupFileEntry = { path: string; size: number };

export type BackupManifest = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  app: { version: string | null; platform: string };
  /** The Documents folder URI on the phone that made the backup, used to fix saved file paths. */
  documentRoot: string;
  /** Every AsyncStorage key and value. */
  storage: [string, string][];
  files: BackupFileEntry[];
};

export class BackupFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupFormatError';
  }
}

export function encodeBackupHeader(manifestByteLength: number): Uint8Array {
  const header = new Uint8Array(BACKUP_HEADER_BYTES);
  for (let index = 0; index < BACKUP_MAGIC.length; index += 1) header[index] = BACKUP_MAGIC.charCodeAt(index);
  new DataView(header.buffer).setUint32(BACKUP_MAGIC.length, manifestByteLength, true);
  return header;
}

/** Returns the manifest length stored in the header, or throws if this is not a backup file. */
export function decodeBackupHeader(header: Uint8Array): number {
  if (header.length < BACKUP_HEADER_BYTES) throw new BackupFormatError('這不是工地管理的備份檔，或檔案已損毀。');
  for (let index = 0; index < BACKUP_MAGIC.length; index += 1) {
    if (header[index] !== BACKUP_MAGIC.charCodeAt(index)) {
      throw new BackupFormatError('這不是工地管理的備份檔，或檔案已損毀。');
    }
  }
  const length = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(BACKUP_MAGIC.length, true);
  if (length <= 2) throw new BackupFormatError('備份檔內容不完整。');
  return length;
}

/**
 * A safe relative path inside the Documents folder: no absolute paths, no
 * "..", and no hidden top-level entries (those hold restore work folders).
 */
export function isSafeBackupPath(path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > 1024) return false;
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  // Names are stored as they appear in file URIs (percent-encoded), and the
  // file system decodes them, so check the decoded form too: "%2E%2E" is "..".
  const segments = path.split('/');
  const decoded: string[] = [];
  for (const segment of segments) {
    try {
      decoded.push(decodeURIComponent(segment));
    } catch {
      return false;
    }
  }
  if (segments[0].startsWith('.') || decoded[0].startsWith('.')) return false;
  return segments.every((segment, index) => {
    const name = decoded[index];
    return (
      segment !== '' && segment !== '.' && segment !== '..' &&
      name !== '' && name !== '.' && name !== '..' &&
      !/[/\\\0]/.test(name)
    );
  });
}

export function parseBackupManifest(raw: unknown): BackupManifest {
  const manifest = raw as Partial<BackupManifest> | null;
  if (!manifest || typeof manifest !== 'object' || manifest.format !== BACKUP_FORMAT) {
    throw new BackupFormatError('這不是工地管理的備份檔。');
  }
  if (manifest.version !== BACKUP_VERSION) {
    throw new BackupFormatError('這個備份檔來自較新版本的 App，請先更新 App 再還原。');
  }
  if (typeof manifest.createdAt !== 'string' || typeof manifest.documentRoot !== 'string') {
    throw new BackupFormatError('備份檔內容不完整。');
  }
  if (
    !Array.isArray(manifest.storage) ||
    !manifest.storage.every(
      (pair) => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && typeof pair[1] === 'string',
    )
  ) {
    throw new BackupFormatError('備份檔的資料區段已損毀。');
  }
  if (new Set(manifest.storage.map(([key]) => key)).size !== manifest.storage.length) {
    throw new BackupFormatError('備份檔的資料有重複項目。');
  }
  if (!Array.isArray(manifest.files)) throw new BackupFormatError('備份檔的檔案清單已損毀。');
  const seen = new Set<string>();
  for (const entry of manifest.files) {
    if (!entry || !isSafeBackupPath(entry.path) || !Number.isSafeInteger(entry.size) || entry.size < 0) {
      throw new BackupFormatError('備份檔的檔案清單已損毀。');
    }
    if (seen.has(entry.path)) throw new BackupFormatError('備份檔的檔案清單有重複項目。');
    seen.add(entry.path);
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: manifest.createdAt,
    app: {
      version: typeof manifest.app?.version === 'string' ? manifest.app.version : null,
      platform: typeof manifest.app?.platform === 'string' ? manifest.app.platform : 'unknown',
    },
    documentRoot: manifest.documentRoot,
    storage: manifest.storage,
    files: manifest.files,
  };
}

export function totalFileBytes(files: readonly BackupFileEntry[]): number {
  return files.reduce((sum, entry) => sum + entry.size, 0);
}

/** The exact length a backup with this manifest must have. */
export function expectedBackupLength(manifestByteLength: number, files: readonly BackupFileEntry[]): number {
  return BACKUP_HEADER_BYTES + manifestByteLength + totalFileBytes(files);
}

/**
 * Saved records hold absolute file URIs. On a new phone, or after reinstalling,
 * the app's Documents folder has a different path, so point them at the new one.
 */
export function rewriteDocumentRoot(value: string, oldRoot: string, newRoot: string): string {
  const from = oldRoot.replace(/\/+$/, '') + '/';
  const to = newRoot.replace(/\/+$/, '') + '/';
  if (!from || from === '/' || from === to) return value;
  return value.split(from).join(to);
}

export function backupFileName(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `工地管理備份-${stamp}${BACKUP_EXTENSION}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
