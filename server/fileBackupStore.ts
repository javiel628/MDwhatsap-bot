import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AdminFileBackupMeta } from './types.ts';

interface StoredFileSnapshot {
  id: string;
  savedAt: string;
  size: number;
  content: string;
}

type BackupDiskMap = Record<string, StoredFileSnapshot[]>;

const DATA_DIR = path.join(process.cwd(), 'data');
const BACKUP_FILE = path.join(DATA_DIR, 'file-backups.json');
const MAX_SNAPSHOTS_PER_FILE = 12;

function readAll(): BackupDiskMap {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUP_FILE)) {
    return {};
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8')) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as BackupDiskMap;
    }
    return {};
  } catch {
    return {};
  }
}

function writeAll(map: BackupDiskMap): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(BACKUP_FILE, JSON.stringify(map, null, 2));
}

export function saveFileBackup(relPath: string, content: string): AdminFileBackupMeta[] {
  const map = readAll();
  const list = Array.isArray(map[relPath]) ? [...map[relPath]] : [];

  if (list.length > 0 && list[0].content === content) {
    return list.map(({ id, savedAt, size }) => ({ id, savedAt, size }));
  }

  const snap: StoredFileSnapshot = {
    id: crypto.randomBytes(6).toString('hex'),
    savedAt: new Date().toISOString(),
    size: Buffer.byteLength(content, 'utf8'),
    content,
  };

  const next = [snap, ...list].slice(0, MAX_SNAPSHOTS_PER_FILE);
  map[relPath] = next;
  writeAll(map);

  return next.map(({ id, savedAt, size }) => ({ id, savedAt, size }));
}

export function listFileBackups(relPath: string): AdminFileBackupMeta[] {
  const map = readAll();
  const list = Array.isArray(map[relPath]) ? map[relPath] : [];
  return list.map(({ id, savedAt, size }) => ({ id, savedAt, size }));
}

export function getFileBackup(relPath: string, backupId?: string): StoredFileSnapshot | null {
  const map = readAll();
  const list = Array.isArray(map[relPath]) ? map[relPath] : [];
  if (list.length === 0) return null;
  if (!backupId) return list[0];
  return list.find((s) => s.id === backupId) ?? null;
}

export function listDeletedWithBackups(
  existingPaths: Set<string>
): Array<{ path: string; savedAt: string; size: number }> {
  const map = readAll();
  const out: Array<{ path: string; savedAt: string; size: number }> = [];
  for (const [relPath, list] of Object.entries(map)) {
    if (existingPaths.has(relPath)) continue;
    if (!Array.isArray(list) || list.length === 0) continue;
    out.push({
      path: relPath,
      savedAt: list[0].savedAt,
      size: list[0].size,
    });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
