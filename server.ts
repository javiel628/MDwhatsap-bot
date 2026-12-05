import 'dotenv/config';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import express, { type Request, type Response, type NextFunction } from 'express';
import {
  accountExists,
  cleanNumber,
  createAccount,
  getAuthNumberFromRequest,
  isAdminNumber,
  issueVerificationCode,
  isValidPhoneNumber,
  listAllAccounts,
  SESSION_COOKIE_NAME,
  signSessionCookie,
  verifyCredentials,
  verifyOwnershipCode,
} from './server/accountStore.ts';
import { getRuntimeRevision, reloadBotRuntime } from './server/botRuntime.ts';
import { runSystemDiagnostics } from './server/diagnostics.ts';
import {
  getFileBackup,
  listDeletedWithBackups,
  listFileBackups,
  saveFileBackup,
} from './server/fileBackupStore.ts';
import { clearLogsForSession, getLogsForSession, log } from './server/logger.ts';
import {
  getLatestRelease,
  getPendingFiles,
  getUserUpdateStatus,
  initUserVersionIfNew,
  markUserApplied,
  publishPendingRelease,
  recordPendingChange,
} from './server/releaseStore.ts';
import { getActiveAiClient, getActiveCategories } from './server/runtimeState.ts';
import {
  getConnectedCount,
  getSessionSettings,
  getSessionStats,
  isConnected,
  isPaired,
  isRunning,
  isWaitingForPair,
  listSavedSessionIds,
  reconnectSession,
  removeSession,
  requestPairingCodeForNumber,
  restoreAllSessions,
  sendToSelf,
  startWatchdog,
  syncSessionPresence,
} from './server/sessionManager.ts';
import type { AdminFileEntry, AdminSessionSummary, MePayload, SessionSettings } from './server/types.ts';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const PAIR_API_KEY = process.env.PAIR_API_KEY || '';
const STARTED_AT = Date.now();

const rateHits = new Map<string, number[]>();

function isRateLimited(key: string, maxRequests = 12, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const list = (rateHits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  rateHits.set(key, list);
  return list.length > maxRequests;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function isHttpsRequest(req: Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function setAuthCookie(req: Request, res: Response, number: string): string {
  const token = signSessionCookie(number);
  const https = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: https ? 'none' : 'lax',
    secure: https,
    ...(https ? { partitioned: true } : {}),
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
  return token;
}

function clearAuthCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    path: '/',
    sameSite: https ? 'none' : 'lax',
    secure: https,
    ...(https ? { partitioned: true } : {}),
  });
}

interface AuthedRequest extends Request {
  authNumber?: string;
}

function hasValidMutatingOrigin(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (req.headers.authorization?.startsWith('Bearer ')) return true;
  const xrw = req.headers['x-requested-with'];
  if (xrw === 'SmileyHostConsole' || xrw === 'ShadowLinkConsole') return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const targetHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return Boolean(targetHost && originHost === targetHost);
  } catch {
    return false;
  }
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const num = getAuthNumberFromRequest(req.headers.cookie, req.headers.authorization);
  if (!num) {
    res.status(401).json({ error: 'Sign in required.' });
    return;
  }
  if (!hasValidMutatingOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  req.authNumber = num;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authNumber || !isAdminNumber(req.authNumber)) {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
}

const WORKSPACE_ROOT = path.resolve(process.cwd());
const ALLOWED_ROOT_FILES = new Set(['server.ts', 'package.json', 'metadata.json', 'index.html']);
const PROTECTED_CORE_FILES = new Set([
  'server.ts',
  'package.json',
  'metadata.json',
  'index.html',
  'src/App.tsx',
  'src/main.tsx',
  'server/accountStore.ts',
  'server/sessionManager.ts',
  'server/botHandler.ts',
  'server/fileBackupStore.ts',
]);
const ALLOWED_FILE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.json', '.css', '.html']);

function resolveAdminEditableFile(rawPath: unknown): { relPath: string; absPath: string } {
  if (typeof rawPath !== 'string') {
    throw new Error('File path is required.');
  }
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!normalized || normalized.includes('..') || normalized.includes('\0') || /[\x00-\x1f]/.test(normalized)) {
    throw new Error('Invalid file path.');
  }

  const ext = path.extname(normalized).toLowerCase();
  if (!ALLOWED_FILE_EXTENSIONS.has(ext)) {
    throw new Error('Unsupported file extension.');
  }

  const isAllowedRoot = ALLOWED_ROOT_FILES.has(normalized);
  const isAllowedDir =
    (normalized.startsWith('server/') || normalized.startsWith('src/')) && !normalized.startsWith('src/assets/');

  if (!isAllowedRoot && !isAllowedDir) {
    throw new Error('Only bot source files inside server/, src/, or core config files may be modified.');
  }

  const absPath = path.resolve(WORKSPACE_ROOT, normalized);
  if (!absPath.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Path escapes workspace boundary.');
  }

  const parentDir = path.dirname(absPath);
  if (fs.existsSync(parentDir)) {
    const realParent = fs.realpathSync(parentDir);
    if (realParent !== WORKSPACE_ROOT && !realParent.startsWith(WORKSPACE_ROOT + path.sep)) {
      throw new Error('Resolved directory escapes workspace.');
    }
  }
  if (fs.existsSync(absPath)) {
    const realTarget = fs.realpathSync(absPath);
    if (!realTarget.startsWith(WORKSPACE_ROOT + path.sep)) {
      throw new Error('Resolved file escapes workspace.');
    }
  }

  return { relPath: normalized, absPath };
}

const BOT_ROOT_FILES = new Set(['server.ts', 'package.json']);

function classifyFileGroup(relPath: string): 'bot' | 'website' {
  if (BOT_ROOT_FILES.has(relPath) || relPath.startsWith('server/')) {
    return 'bot';
  }
  return 'website';
}

function collectEditableFiles(): AdminFileEntry[] {
  const entries: AdminFileEntry[] = [];

  for (const rootFile of ALLOWED_ROOT_FILES) {
    const abs = path.join(WORKSPACE_ROOT, rootFile);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const stat = fs.statSync(abs);
      entries.push({
        path: rootFile,
        group: classifyFileGroup(rootFile),
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
      });
    }
  }

  function walk(dirRel: string) {
    const absDir = path.join(WORKSPACE_ROOT, dirRel);
    if (!fs.existsSync(absDir)) return;
    for (const dirent of fs.readdirSync(absDir, { withFileTypes: true })) {
      const rel = `${dirRel}/${dirent.name}`;
      if (rel === 'src/assets' || rel.startsWith('src/assets/')) continue;
      if (dirent.isDirectory()) {
        walk(rel);
      } else if (dirent.isFile() && ALLOWED_FILE_EXTENSIONS.has(path.extname(dirent.name).toLowerCase())) {
        const stat = fs.statSync(path.join(WORKSPACE_ROOT, rel));
        entries.push({
          path: rel,
          group: classifyFileGroup(rel),
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
        });
      }
    }
  }

  walk('server');
  walk('src');

  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

function buildMePayload(number: string): MePayload {
  const settings = getSessionSettings(number).all();
  const stats = getSessionStats(number);
  return {
    number,
    isAdmin: isAdminNumber(number),
    linked: isPaired(number),
    connected: isConnected(number),
    running: isRunning(number),
    waiting: isWaitingForPair(number),
    uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
    settings,
    stats,
    updateStatus: getUserUpdateStatus(number),
  };
}

async function bootstrap(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  process.on('uncaughtException', (err) => {
    log.error('process', `Uncaught exception: ${err.stack || err.message}`);
  });
  process.on('unhandledRejection', (err) => {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    log.error('process', `Unhandled rejection: ${msg}`);
  });

  // Public health endpoints
  const healthHandler = (_req: Request, res: Response) => {
    res.json({
      ok: true,
      bot: process.env.BOT_NAME || '𝐒𝚳𝚰𝐋𝚵 𝚳𝐃',
      uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
      online: getConnectedCount(),
      linked: listSavedSessionIds().length,
    });
  };
  app.get('/health', healthHandler);
  app.get('/api/health', healthHandler);

  // Command catalog (public so visitors can inspect bot capabilities before pairing)
  app.get('/api/commands', (_req, res) => {
    res.json({ categories: getActiveCategories() });
  });

  // Account auth
  app.post('/api/register', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (isRateLimited(`reg:${ip}`, 15)) {
      res.status(429).json({ error: 'Too many attempts. Wait a few minutes.' });
      return;
    }

    const number = cleanNumber(req.body?.number);
    const password = String(req.body?.password ?? '');
    const code = String(req.body?.code ?? '').trim();

    if (!isValidPhoneNumber(number)) {
      res.status(400).json({ error: 'Enter your full WhatsApp number with country code (digits only).' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (accountExists(number)) {
      res.status(409).json({ error: 'An account for this number already exists. Sign in instead.' });
      return;
    }

    // If this number is already paired on the host, prove ownership via WhatsApp self-DM
    if (isPaired(number)) {
      if (!code) {
        try {
          const verificationCode = issueVerificationCode(number);
          await sendToSelf(
            number,
            `SMILEY HOST verification code: *${verificationCode}*\n\nEnter this code in the web console to claim your session.`
          );
          res.json({ status: 'verify' });
        } catch {
          res.status(503).json({
            error: 'This number is already paired, but its WhatsApp connection is currently offline. Wait a few seconds and try again.',
          });
        }
        return;
      }
      if (!verifyOwnershipCode(number, code)) {
        res.status(400).json({ error: 'Invalid or expired WhatsApp verification code.' });
        return;
      }
    }

    try {
      createAccount(number, password);
      initUserVersionIfNew(number);
      const token = setAuthCookie(req, res, number);
      log.success('auth', `Registered console account for +${number}`, number);
      res.json({ status: 'ok', token, me: buildMePayload(number) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (isRateLimited(`login:${ip}`, 20)) {
      res.status(429).json({ error: 'Too many login attempts. Wait a few minutes.' });
      return;
    }

    const number = cleanNumber(req.body?.number);
    const password = String(req.body?.password ?? '');
    if (!verifyCredentials(number, password)) {
      res.status(401).json({ error: 'Invalid phone number or password.' });
      return;
    }
    const token = setAuthCookie(req, res, number);
    log.info('auth', `Signed into web console`, number);
    res.json({ status: 'ok', token, me: buildMePayload(number) });
  });

  app.post('/api/logout', (req: Request, res: Response) => {
    clearAuthCookie(req, res);
    res.json({ ok: true });
  });

  // Authenticated session endpoints
  app.get('/api/me', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json(buildMePayload(req.authNumber!));
  });

  app.post('/api/link', requireAuth, async (req: AuthedRequest, res: Response) => {
    const me = req.authNumber!;
    const ip = getClientIp(req);
    if (isRateLimited(`link:${ip}`, 10)) {
      res.status(429).json({ error: 'Too many pairing requests. Wait a few minutes.' });
      return;
    }

    try {
      const result = await requestPairingCodeForNumber(me);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pairing failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/unlink', requireAuth, async (req: AuthedRequest, res: Response) => {
    const me = req.authNumber!;
    await removeSession(me);
    res.json({ ok: true, me: buildMePayload(me) });
  });

  app.post('/api/reconnect', requireAuth, async (req: AuthedRequest, res: Response) => {
    const me = req.authNumber!;
    try {
      await reconnectSession(me);
      res.json({ ok: true, me: buildMePayload(me) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reconnect failed.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/ping-self', requireAuth, async (req: AuthedRequest, res: Response) => {
    const me = req.authNumber!;
    try {
      const s = getSessionSettings(me).all();
      await sendToSelf(
        me,
        `*${s.botName || '𝐒𝚳𝚰𝐋𝚵 𝚳𝐃'}* ping check OK.\nPrefix: \`${s.prefix}\` · Mode: ${s.public ? 'Public' : 'Self'}`
      );
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send WhatsApp ping.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/settings', requireAuth, (req: AuthedRequest, res: Response) => {
    const store = getSessionSettings(req.authNumber!);
    res.json({ settings: store.all() });
  });

  app.post('/api/settings', requireAuth, (req: AuthedRequest, res: Response) => {
    const me = req.authNumber!;
    const store = getSessionSettings(me);
    const body = (req.body ?? {}) as Partial<SessionSettings> & { reset?: boolean };

    const updated = body.reset ? store.reset() : store.patch(body);
    syncSessionPresence(me);
    log.info('settings', 'Updated bot configuration from web console', me);
    res.json({ settings: updated });
  });

  app.get('/api/logs', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ logs: getLogsForSession(req.authNumber!) });
  });

  app.delete('/api/logs', requireAuth, (req: AuthedRequest, res: Response) => {
    clearLogsForSession(req.authNumber!);
    res.json({ ok: true });
  });

  app.post('/api/chat-test', requireAuth, async (req: AuthedRequest, res: Response) => {
    const me = req.authNumber!;
    const message = String(req.body?.message ?? '').trim();
    const clear = Boolean(req.body?.reset);

    if (clear) {
      getActiveAiClient().clearChatHistory(me, 'web-sandbox');
      res.json({ ok: true, reset: true });
      return;
    }

    if (!message) {
      res.status(400).json({ error: 'Enter a message to test the AI persona.' });
      return;
    }

    try {
      const settings = getSessionSettings(me);
      const reply = await getActiveAiClient().generateChatReply({
        sessionId: me,
        chatJid: 'web-sandbox',
        userText: message,
        persona: settings.get('chatPersona'),
        bypassCooldown: true,
      });
      res.json({ reply: reply || 'No reply generated.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini request failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/apply-update', requireAuth, async (req: AuthedRequest, res: Response) => {
    const me = req.authNumber!;
    const latest = getLatestRelease();

    const reload = await reloadBotRuntime();
    if (!reload.ok) {
      res.status(500).json({ error: `Bot update failed to load cleanly: ${reload.error}` });
      return;
    }

    if (isPaired(me) && !isConnected(me)) {
      await reconnectSession(me).catch(() => {});
    } else if (isConnected(me)) {
      syncSessionPresence(me);
      await sendToSelf(
        me,
        `*𝐒𝚳𝚰𝐋𝚵 𝚳𝐃 Updated (v${latest.version})*\nYour bot is now updated to the latest version.`
      ).catch(() => {});
    }

    markUserApplied(me);
    log.success('update', `Applied bot update v${latest.version}`, me);
    res.json({
      ok: true,
      me: buildMePayload(me),
      categories: getActiveCategories(),
      release: latest,
      websiteUpdated: latest.hasWebsiteChanges,
    });
  });

  // Admin Console API routes
  app.get('/api/admin/overview', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    const accountList = listAllAccounts();
    const accountMap = new Map(accountList.map((a) => [a.number, a]));
    const allNumbers = new Set<string>([...accountList.map((a) => a.number), ...listSavedSessionIds()]);

    const sessions: AdminSessionSummary[] = [...allNumbers]
      .sort((a, b) => a.localeCompare(b))
      .map((num) => {
        const acc = accountMap.get(num);
        const settings = getSessionSettings(num).all();
        const stats = getSessionStats(num);
        return {
          number: num,
          role: acc?.role ?? (isAdminNumber(num) ? 'admin' : 'user'),
          createdAt: acc?.createdAt ?? null,
          linked: isPaired(num),
          connected: isConnected(num),
          running: isRunning(num),
          botName: settings.botName,
          prefix: settings.prefix,
          commandsHandled: stats.commandsHandled,
          messagesSeen: stats.messagesSeen,
          aiReplies: stats.aiReplies,
          lastEventAt: stats.lastEventAt,
        };
      });

    res.json({
      uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
      nodeVersion: process.version,
      connectedCount: getConnectedCount(),
      savedCount: listSavedSessionIds().length,
      sessions,
    });
  });

  app.post('/api/admin/session-action', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const actor = req.authNumber!;
    const target = cleanNumber(req.body?.number);
    const action = String(req.body?.action ?? '');

    if (!isValidPhoneNumber(target)) {
      res.status(400).json({ error: 'Invalid target phone number.' });
      return;
    }

    try {
      if (action === 'reconnect') {
        await reconnectSession(target);
        log.info('admin', `Triggered reconnect for +${target}`, actor);
        res.json({ ok: true, message: `Reconnecting +${target}.` });
        return;
      }
      if (action === 'unlink') {
        await removeSession(target);
        log.warn('admin', `Unlinked WhatsApp session for +${target}`, actor);
        res.json({ ok: true, message: `Session +${target} unlinked.` });
        return;
      }
      if (action === 'promote' || action === 'demote') {
        res.status(403).json({ error: 'Admin access is locked to the designated owner number.' });
        return;
      }
      res.status(400).json({ error: 'Unsupported admin action.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Admin action failed.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/admin/reconnect-all', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const actor = req.authNumber!;
    const ids = listSavedSessionIds();
    let reconnected = 0;
    for (const id of ids) {
      try {
        await reconnectSession(id);
        reconnected += 1;
      } catch {
        // continue remaining
      }
    }
    log.info('admin', `Reconnected ${reconnected}/${ids.length} paired session(s)`, actor);
    res.json({ ok: true, reconnected, total: ids.length });
  });

  app.get('/api/admin/files', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    const files = collectEditableFiles();
    const existingSet = new Set(files.map((f) => f.path));
    const deletedBackups = listDeletedWithBackups(existingSet).map((d) => ({
      ...d,
      group: classifyFileGroup(d.path),
    }));
    res.json({ files, protectedFiles: [...PROTECTED_CORE_FILES], deletedBackups });
  });

  app.get('/api/admin/file', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    try {
      const { relPath, absPath } = resolveAdminEditableFile(req.query.path);
      if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      const stat = fs.statSync(absPath);
      if (stat.size > 512 * 1024) {
        res.status(413).json({ error: 'File exceeds 512 KB editor limit.' });
        return;
      }
      const content = fs.readFileSync(absPath, 'utf8');
      res.json({
        path: relPath,
        content,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
        backups: listFileBackups(relPath),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read file.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/admin/file-history', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    try {
      const { relPath } = resolveAdminEditableFile(req.query.path);
      res.json({ path: relPath, backups: listFileBackups(relPath) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read file history.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/admin/file', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const actor = req.authNumber!;
    try {
      const { relPath, absPath } = resolveAdminEditableFile(req.body?.path);
      const content = req.body?.content;
      if (typeof content !== 'string') {
        res.status(400).json({ error: 'File content must be a string.' });
        return;
      }
      if (Buffer.byteLength(content, 'utf8') > 512 * 1024) {
        res.status(413).json({ error: 'File content exceeds 512 KB limit.' });
        return;
      }

      const existed = fs.existsSync(absPath);
      const previousContent = existed ? fs.readFileSync(absPath, 'utf8') : null;
      const changed = !existed || previousContent !== content;

      if (existed && changed && previousContent !== null) {
        saveFileBackup(relPath, previousContent);
      }

      const dir = path.dirname(absPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(absPath, content, 'utf8');
      const stat = fs.statSync(absPath);

      let reloadWarning: string | undefined;
      if (changed && classifyFileGroup(relPath) === 'bot') {
        const reload = await reloadBotRuntime();
        if (!reload.ok) reloadWarning = reload.error;
      }

      const pendingFiles = changed ? recordPendingChange(relPath) : getPendingFiles();
      if (changed) {
        log.success('admin', `Updated file ${relPath} (${stat.size} bytes) · queued for rollout`, actor);
      }

      res.json({
        ok: true,
        changed,
        path: relPath,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
        pendingFiles,
        backups: listFileBackups(relPath),
        reloadWarning,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save file.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/admin/restore-file', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const actor = req.authNumber!;
    try {
      const { relPath, absPath } = resolveAdminEditableFile(req.body?.path);
      const backupId = typeof req.body?.backupId === 'string' && req.body.backupId.trim() ? req.body.backupId.trim() : undefined;
      const snap = getFileBackup(relPath, backupId);
      if (!snap) {
        res.status(404).json({ error: 'No previous saved version found for this file.' });
        return;
      }

      if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
        const current = fs.readFileSync(absPath, 'utf8');
        if (current !== snap.content) {
          saveFileBackup(relPath, current);
        }
      }

      const dir = path.dirname(absPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(absPath, snap.content, 'utf8');
      const stat = fs.statSync(absPath);

      let reloadWarning: string | undefined;
      if (classifyFileGroup(relPath) === 'bot') {
        const reload = await reloadBotRuntime();
        if (!reload.ok) reloadWarning = reload.error;
      }

      const pendingFiles = recordPendingChange(relPath);
      log.success('admin', `Restored ${relPath} to backup from ${snap.savedAt}`, actor);

      res.json({
        ok: true,
        path: relPath,
        content: snap.content,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
        restoredFrom: snap.savedAt,
        pendingFiles,
        backups: listFileBackups(relPath),
        reloadWarning,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not restore file.';
      res.status(400).json({ error: msg });
    }
  });

  app.delete('/api/admin/file', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const actor = req.authNumber!;
    try {
      const { relPath, absPath } = resolveAdminEditableFile(req.query.path);
      if (PROTECTED_CORE_FILES.has(relPath)) {
        res.status(403).json({ error: `Core file ${relPath} cannot be deleted.` });
        return;
      }
      if (!fs.existsSync(absPath)) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      const previousContent = fs.readFileSync(absPath, 'utf8');
      saveFileBackup(relPath, previousContent);

      fs.unlinkSync(absPath);
      if (classifyFileGroup(relPath) === 'bot') {
        await reloadBotRuntime();
      }
      const pendingFiles = recordPendingChange(relPath);
      log.warn('admin', `Deleted file ${relPath} · backup saved & queued for rollout`, actor);
      res.json({ ok: true, path: relPath, pendingFiles });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete file.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/admin/release', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    res.json({
      latest: getLatestRelease(),
      pendingFiles: getPendingFiles(),
      revision: getRuntimeRevision(),
    });
  });

  app.post('/api/admin/publish-update', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const actor = req.authNumber!;
    const pending = getPendingFiles();
    if (pending.length === 0) {
      res.status(400).json({
        error: 'No updates made to any file yet. Add, edit, upload, or delete a file before pushing an update.',
      });
      return;
    }

    const reload = await reloadBotRuntime();
    if (!reload.ok) {
      res.status(400).json({ error: `Bot files contain an error: ${reload.error}` });
      return;
    }

    const release = publishPendingRelease(actor);
    log.success('admin', `Published update v${release.version} to all users`, actor);
    res.json({
      ok: true,
      latest: release,
      pendingFiles: [],
      revision: reload.revision,
    });
  });

  app.post('/api/admin/typecheck', requireAuth, requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const tscBin = path.join(WORKSPACE_ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
    try {
      const { stdout, stderr } = await execFileAsync(process.execPath, [tscBin, '--noEmit'], {
        cwd: WORKSPACE_ROOT,
        timeout: 30000,
      });
      const output = [stdout, stderr].filter(Boolean).join('\n').trim();
      res.json({ ok: true, output: output || 'TypeScript check passed with 0 errors.' });
    } catch (err) {
      const execErr = err as { stdout?: string; stderr?: string; message?: string };
      const output = [execErr.stdout, execErr.stderr, execErr.message].filter(Boolean).join('\n').trim();
      res.json({ ok: false, output: output || 'TypeScript check failed.' });
    }
  });

  app.post('/api/admin/diagnostics', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const testAi = Boolean(req.body?.testAi);
    const result = await runSystemDiagnostics({ testAi });
    res.json(result);
  });

  // Optional external API compatibility (/pair & /status protected by PAIR_API_KEY)
  app.get('/status', (req: Request, res: Response) => {
    if (!PAIR_API_KEY || req.headers['x-api-key'] !== PAIR_API_KEY) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const number = cleanNumber(req.query.number);
    if (!isValidPhoneNumber(number)) {
      res.status(400).json({ error: 'Invalid number' });
      return;
    }
    res.json({ linked: isPaired(number), connected: isConnected(number) });
  });

  app.post('/pair', async (req: Request, res: Response) => {
    if (!PAIR_API_KEY || req.headers['x-api-key'] !== PAIR_API_KEY) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ip = getClientIp(req);
    if (isRateLimited(`ext:${ip}`, 10)) {
      res.status(429).json({ error: 'Too many requests.' });
      return;
    }
    const number = cleanNumber(req.body?.number ?? req.query.number);
    if (!isValidPhoneNumber(number)) {
      res.status(400).json({ error: 'Enter the full number with country code.' });
      return;
    }
    try {
      const result = await requestPairingCodeForNumber(number);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pairing failed.';
      res.status(502).json({ error: msg });
    }
  });

  // Frontend middleware (Vite in dev, dist/ in production)
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    log.success('server', `SMILEY HOST Bot Console listening on http://0.0.0.0:${PORT}`);
    void restoreAllSessions();
    startWatchdog();
  });
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
