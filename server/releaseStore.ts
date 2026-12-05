import fs from 'node:fs';
import path from 'node:path';
import { listAllAccounts } from './accountStore.ts';
import type { BotReleaseInfo, UserUpdateStatus } from './types.ts';

interface ReleaseStateDisk {
  latest: BotReleaseInfo;
  pendingFiles: string[];
  userVersions: Record<string, number>;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const RELEASE_FILE = path.join(DATA_DIR, 'release-state.json');

const DEFAULT_RELEASE: BotReleaseInfo = {
  version: 1,
  publishedAt: new Date().toISOString(),
  hasWebsiteChanges: false,
};

function readState(): ReleaseStateDisk {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(RELEASE_FILE)) {
    const initial: ReleaseStateDisk = {
      latest: { ...DEFAULT_RELEASE, publishedAt: new Date().toISOString() },
      pendingFiles: [],
      userVersions: {},
    };
    fs.writeFileSync(RELEASE_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(RELEASE_FILE, 'utf8')) as Partial<ReleaseStateDisk>;
    const rawLatest = (parsed.latest ?? {}) as Partial<BotReleaseInfo>;
    return {
      latest: {
        version: typeof rawLatest.version === 'number' ? rawLatest.version : 1,
        publishedAt: typeof rawLatest.publishedAt === 'string' ? rawLatest.publishedAt : new Date().toISOString(),
        hasWebsiteChanges: Boolean(rawLatest.hasWebsiteChanges),
      },
      pendingFiles: Array.isArray(parsed.pendingFiles) ? parsed.pendingFiles : [],
      userVersions: parsed.userVersions ?? {},
    };
  } catch {
    return {
      latest: { ...DEFAULT_RELEASE },
      pendingFiles: [],
      userVersions: {},
    };
  }
}

function writeState(state: ReleaseStateDisk): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(RELEASE_FILE, JSON.stringify(state, null, 2));
}

function isWebsitePath(filePath: string): boolean {
  return filePath === 'index.html' || filePath === 'metadata.json' || filePath.startsWith('src/');
}

export function getLatestRelease(): BotReleaseInfo {
  return readState().latest;
}

export function getPendingFiles(): string[] {
  return readState().pendingFiles;
}

export function recordPendingChange(filePath: string): string[] {
  const state = readState();
  const next = new Set(state.pendingFiles);
  next.add(filePath);
  state.pendingFiles = [...next];
  writeState(state);
  return state.pendingFiles;
}

export function publishPendingRelease(publisherNumber?: string): BotReleaseInfo {
  const state = readState();
  if (state.pendingFiles.length === 0) {
    throw new Error('No file updates detected. Edit, create, upload, or delete a file before pushing an update.');
  }

  const prevVersion = state.latest.version;
  const nextVersion = prevVersion + 1;
  const hasWebsiteChanges = state.pendingFiles.some(isWebsitePath);

  for (const acc of listAllAccounts()) {
    if (acc.number === publisherNumber) {
      state.userVersions[acc.number] = nextVersion;
    } else if (state.userVersions[acc.number] === undefined) {
      state.userVersions[acc.number] = prevVersion;
    }
  }

  if (publisherNumber) {
    state.userVersions[publisherNumber] = nextVersion;
  }

  const nextRelease: BotReleaseInfo = {
    version: nextVersion,
    publishedAt: new Date().toISOString(),
    hasWebsiteChanges,
  };

  state.latest = nextRelease;
  state.pendingFiles = [];
  writeState(state);
  return nextRelease;
}

export function initUserVersionIfNew(number: string): void {
  const state = readState();
  if (state.userVersions[number] === undefined) {
    state.userVersions[number] = state.latest.version;
    writeState(state);
  }
}

export function getUserUpdateStatus(number: string): UserUpdateStatus {
  const state = readState();
  const appliedVersion = state.userVersions[number] ?? 1;
  return {
    appliedVersion,
    latest: state.latest,
    updateAvailable: appliedVersion < state.latest.version,
  };
}

export function markUserApplied(number: string): UserUpdateStatus {
  const state = readState();
  state.userVersions[number] = state.latest.version;
  writeState(state);
  return {
    appliedVersion: state.latest.version,
    latest: state.latest,
    updateAvailable: false,
  };
}
