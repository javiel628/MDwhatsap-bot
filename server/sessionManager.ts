import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type proto,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import type { SessionStats } from './botHandler.ts';
import { getBotRuntime } from './botRuntime.ts';
import { log } from './logger.ts';
import { SessionSettingsStore } from './settingsStore.ts';

const AUTH_ROOT = path.join(process.cwd(), 'session');

interface ActiveSessionEntry {
  sessionId: string;
  sock: WASocket;
  settings: SessionSettingsStore;
  stats: SessionStats;
  connected: boolean;
  stopping: boolean;
  wiped: boolean;
}

interface StartSessionOptions {
  restored?: boolean;
  pairingNumber?: string;
  customPairingCode?: string;
  onPairingCode?: (code: string) => void;
  onPairingError?: (err: Error) => void;
  onConnected?: (firstTime: boolean) => void;
}

const activeSessions = new Map<string, ActiveSessionEntry>();
const settingsCache = new Map<string, SessionSettingsStore>();
const statsCache = new Map<string, SessionStats>();
const generations = new Map<string, number>();
const retries = new Map<string, number>();
const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
const stoppedOnPurpose = new Set<string>();
const downSince = new Map<string, number>();
const pendingPairings = new Map<string, { at: number; promise: Promise<{ status: string; code?: string }> }>();
const sentMessages = new Map<string, proto.IMessage>();
const botSentIds = new Set<string>();

function rememberBotSent(id: string, message: proto.IMessage): void {
  sentMessages.set(id, message);
  if (sentMessages.size > 2000) {
    const oldest = sentMessages.keys().next().value;
    if (oldest) sentMessages.delete(oldest);
  }
  botSentIds.add(id);
  if (botSentIds.size > 2000) {
    const oldest = botSentIds.values().next().value;
    if (oldest) botSentIds.delete(oldest);
  }
}

let versionCache: { at: number; version?: [number, number, number] } = { at: 0 };

function authDir(sessionId: string): string {
  const safe = sessionId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(AUTH_ROOT, safe);
}

export function getSessionSettings(sessionId: string): SessionSettingsStore {
  let store = settingsCache.get(sessionId);
  if (!store) {
    store = new SessionSettingsStore(sessionId);
    settingsCache.set(sessionId, store);
  }
  return store;
}

export function getSessionStats(sessionId: string): SessionStats {
  let stats = statsCache.get(sessionId);
  if (!stats) {
    stats = {
      commandsHandled: 0,
      messagesSeen: 0,
      aiReplies: 0,
      lastEventAt: null,
    };
    statsCache.set(sessionId, stats);
  }
  return stats;
}

export function isPaired(sessionId: string): boolean {
  try {
    const credsPath = path.join(authDir(sessionId), 'creds.json');
    if (!fs.existsSync(credsPath)) return false;
    const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8')) as {
      me?: unknown;
      account?: unknown;
    };
    return Boolean(creds.me && creds.account);
  } catch {
    return false;
  }
}

export function isRunning(sessionId: string): boolean {
  return activeSessions.has(sessionId);
}

export function isConnected(sessionId: string): boolean {
  return Boolean(activeSessions.get(sessionId)?.connected);
}

export function isWaitingForPair(sessionId: string): boolean {
  return pendingPairings.has(sessionId);
}

export function listSavedSessionIds(): string[] {
  try {
    if (!fs.existsSync(AUTH_ROOT)) return [];
    return fs
      .readdirSync(AUTH_ROOT, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .filter((id) => isPaired(id));
  } catch {
    return [];
  }
}

export function getConnectedCount(): number {
  let count = 0;
  for (const entry of activeSessions.values()) {
    if (entry.connected) count += 1;
  }
  return count;
}

async function resolveWaVersion(): Promise<[number, number, number] | undefined> {
  if (versionCache.version && Date.now() - versionCache.at < 6 * 3600 * 1000) {
    return versionCache.version;
  }
  try {
    const { version } = await fetchLatestBaileysVersion();
    versionCache = { at: Date.now(), version };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn('baileys', `Could not fetch WA version (${msg}); using built-in.`);
  }
  return versionCache.version;
}

export async function removeSession(sessionId: string): Promise<void> {
  const timer = reconnectTimers.get(sessionId);
  if (timer) {
    clearTimeout(timer);
    reconnectTimers.delete(sessionId);
  }
  getBotRuntime().stopSessionTimers(sessionId);
  generations.set(sessionId, (generations.get(sessionId) ?? 0) + 1);
  retries.delete(sessionId);
  stoppedOnPurpose.delete(sessionId);
  downSince.delete(sessionId);
  pendingPairings.delete(sessionId);

  const entry = activeSessions.get(sessionId);
  if (entry) {
    entry.stopping = true;
    entry.wiped = true;
    activeSessions.delete(sessionId);
    try {
      entry.sock.end(undefined);
    } catch {
      // already closed
    }
  }

  settingsCache.delete(sessionId);
  const dir = authDir(sessionId);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn('session', `Could not delete session files: ${msg}`, sessionId);
  }
  log.info('session', 'Session unlinked and credentials cleared.', sessionId);
}

export async function startSession(sessionId: string, opts: StartSessionOptions = {}): Promise<WASocket | null> {
  const gen = (generations.get(sessionId) ?? 0) + 1;
  generations.set(sessionId, gen);

  const prevTimer = reconnectTimers.get(sessionId);
  if (prevTimer) {
    clearTimeout(prevTimer);
    reconnectTimers.delete(sessionId);
  }

  const previous = activeSessions.get(sessionId);
  if (previous) {
    activeSessions.delete(sessionId);
    previous.stopping = true;
    getBotRuntime().stopSessionTimers(sessionId);
    try {
      previous.sock.end(undefined);
    } catch {
      // ignore
    }
  }

  const dir = authDir(sessionId);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(dir);
  const version = await resolveWaVersion();
  if (generations.get(sessionId) !== gen) return null;

  const settings = getSessionSettings(sessionId);
  const stats = getSessionStats(sessionId);
  if (opts.restored && !settings.get('notifiedConnected')) {
    settings.set('notifiedConnected', true);
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Ubuntu', 'Chrome', '20.0.04'],
    getMessage: async (key) => (key.id ? sentMessages.get(key.id) : undefined),
  });

  const rawSend = sock.sendMessage.bind(sock);
  sock.sendMessage = async (...args) => {
    const res = await rawSend(...args);
    if (res?.key?.id) {
      rememberBotSent(res.key.id, res.message ?? {});
    }
    return res;
  };

  const entry: ActiveSessionEntry = {
    sessionId,
    sock,
    settings,
    stats,
    connected: false,
    stopping: false,
    wiped: false,
  };
  activeSessions.set(sessionId, entry);

  const creds = sock.authState.creds;
  if (!creds.registered && !creds.account && opts.pairingNumber) {
    setTimeout(async () => {
      if (entry.stopping || entry.wiped || generations.get(sessionId) !== gen) return;
      try {
        const custom = opts.customPairingCode && /^[A-Z0-9]{8}$/i.test(opts.customPairingCode)
          ? opts.customPairingCode.toUpperCase()
          : undefined;
        const code = custom
          ? await sock.requestPairingCode(opts.pairingNumber!, custom)
          : await sock.requestPairingCode(opts.pairingNumber!);
        log.success('pair', `Issued pairing code for +${sessionId}`, sessionId);
        opts.onPairingCode?.(String(code).toUpperCase());
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        log.error('pair', `Pairing request failed: ${error.message}`, sessionId);
        opts.onPairingError?.(error);
      }
    }, 2800);
  }

  sock.ev.on('creds.update', () => {
    if (entry.wiped) return;
    Promise.resolve(saveCreds()).catch(() => {});
  });

  sock.ev.on('connection.update', (update) => {
    if (activeSessions.get(sessionId) !== entry) return;
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      entry.connected = true;
      retries.delete(sessionId);
      stoppedOnPurpose.delete(sessionId);
      downSince.delete(sessionId);
      const firstTime = !settings.get('notifiedConnected');
      log.success('ws', `WhatsApp WebSocket connected (+${sessionId})`, sessionId);
      opts.onConnected?.(firstTime);
      getBotRuntime().handleSessionOpen(sock, sessionId, settings).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        log.error('open', msg, sessionId);
      });
      return;
    }

    if (connection === 'close') {
      entry.connected = false;
      activeSessions.delete(sessionId);
      getBotRuntime().stopSessionTimers(sessionId);
      if (entry.stopping || entry.wiped) return;

      const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;

      if (statusCode === DisconnectReason.loggedOut) {
        log.warn('ws', 'Phone logged out session — wiping credentials.', sessionId);
        void removeSession(sessionId);
        return;
      }

      if (statusCode === DisconnectReason.connectionReplaced) {
        stoppedOnPurpose.add(sessionId);
        log.warn('ws', 'Session replaced elsewhere — paused locally.', sessionId);
        return;
      }

      const restartRequired = statusCode === DisconnectReason.restartRequired;
      if (!sock.authState.creds.account && !isPaired(sessionId) && !restartRequired) {
        log.warn('pair', `Socket closed before pairing completed (code ${statusCode ?? 'unknown'}).`, sessionId);
        return;
      }

      const attempt = restartRequired ? 0 : (retries.get(sessionId) ?? 0) + 1;
      retries.set(sessionId, attempt);
      const delayMs = restartRequired ? 0 : Math.min(60000, 2000 * Math.pow(2, Math.min(attempt - 1, 5)));
      log.warn('ws', `Disconnected (code ${statusCode ?? 'unknown'}). Reconnecting in ${Math.round(delayMs / 1000)}s.`, sessionId);

      const timer = setTimeout(() => {
        reconnectTimers.delete(sessionId);
        if (generations.get(sessionId) !== gen) return;
        void startSession(sessionId, { restored: true });
      }, delayMs);
      reconnectTimers.set(sessionId, timer);
    }
  });

  sock.ev.on('messages.upsert', (upsert) => {
    if (entry.stopping || entry.wiped) return;
    void getBotRuntime().handleIncomingMessages({
      sock,
      sessionId,
      settings,
      stats,
      upsert,
      botSentIds,
    });
  });

  sock.ev.on('group-participants.update', (update) => {
    void getBotRuntime().handleGroupParticipants({
      sock,
      sessionId,
      settings,
      update,
    });
  });

  sock.ev.on('call', (calls) => {
    void getBotRuntime().handleIncomingCalls({
      sock,
      sessionId,
      settings,
      calls: calls as Array<{ id: string; from: string; status: string }>,
    });
  });

  return sock;
}

export async function requestPairingCodeForNumber(number: string): Promise<{ status: string; code?: string }> {
  if (isConnected(number)) return { status: 'already_linked' };
  if (isPaired(number)) {
    if (!isRunning(number)) {
      await startSession(number, { restored: true });
    }
    return { status: 'already_linked' };
  }

  const existing = pendingPairings.get(number);
  if (existing && Date.now() - existing.at < 60000) {
    return existing.promise;
  }

  await removeSession(number);

  const customCode = process.env.CUSTOM_PAIRING_CODE || '';
  const promise = new Promise<{ status: string; code?: string }>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('WhatsApp did not respond in time. Please try again.'));
    }, 45000);

    startSession(number, {
      pairingNumber: number,
      customPairingCode: customCode,
      onPairingCode: (code) => {
        clearTimeout(timeout);
        resolve({ status: 'code', code });
      },
      onPairingError: (err) => {
        clearTimeout(timeout);
        const rateLimited = /429|rate/i.test(err.message);
        reject(
          new Error(
            rateLimited
              ? 'WhatsApp is rate-limiting pairing requests for this number. Wait a few minutes.'
              : `WhatsApp refused pairing: ${err.message}`
          )
        );
      },
    }).catch((err) => {
      clearTimeout(timeout);
      reject(err instanceof Error ? err : new Error(String(err)));
    });
  }).finally(() => {
    setTimeout(() => pendingPairings.delete(number), 60000);
  });

  pendingPairings.set(number, { at: Date.now(), promise });
  return promise;
}

export async function sendToSelf(sessionId: string, text: string): Promise<void> {
  const entry = activeSessions.get(sessionId);
  if (!entry?.connected) {
    throw new Error('WhatsApp session is not connected yet.');
  }
  const jid = String(entry.sock.user?.id || `${sessionId}@s.whatsapp.net`).replace(/:\d+(?=@)/, '');
  await entry.sock.sendMessage(jid, { text });
  log.success('self-ping', `Sent message to +${sessionId}`, sessionId);
}

export async function reconnectSession(sessionId: string): Promise<void> {
  stoppedOnPurpose.delete(sessionId);
  if (!isPaired(sessionId)) {
    throw new Error('This number is not paired yet.');
  }
  await startSession(sessionId, { restored: true });
}

export function syncSessionPresence(sessionId: string): void {
  const entry = activeSessions.get(sessionId);
  if (!entry?.connected) return;
  if (entry.settings.get('alwaysOnline')) {
    entry.sock.sendPresenceUpdate('available').catch(() => {});
  }
}

export async function restoreAllSessions(): Promise<void> {
  const ids = listSavedSessionIds();
  if (!ids.length) {
    log.info('boot', 'No saved WhatsApp sessions yet — waiting for web pairing.');
    return;
  }
  log.info('boot', `Restoring ${ids.length} saved WhatsApp session(s)...`);
  for (const id of ids) {
    try {
      await startSession(id, { restored: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('boot', `Failed to restore +${id}: ${msg}`, id);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

export function startWatchdog(): void {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const id of listSavedSessionIds()) {
      if (isConnected(id) || stoppedOnPurpose.has(id) || pendingPairings.has(id)) {
        downSince.delete(id);
        continue;
      }
      if (!downSince.has(id)) {
        downSince.set(id, now);
        continue;
      }
      if (now - (downSince.get(id) ?? now) > 3 * 60 * 1000) {
        downSince.set(id, now);
        log.warn('watchdog', `Session +${id} stuck offline — restarting`, id);
        startSession(id, { restored: true }).catch(() => {});
      }
    }
  }, 60 * 1000);
  timer.unref();
}
