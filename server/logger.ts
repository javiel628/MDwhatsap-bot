import crypto from 'node:crypto';
import type { BotLogEntry, LogLevel } from './types.ts';

const MAX_LOGS_PER_SESSION = 250;
const MAX_GLOBAL_LOGS = 300;

const sessionLogs = new Map<string, BotLogEntry[]>();
const globalLogs: BotLogEntry[] = [];

function record(level: LogLevel, scope: string, message: string, sessionId = 'system'): BotLogEntry {
  const entry: BotLogEntry = {
    id: crypto.randomUUID(),
    ts: new Date().toISOString(),
    level,
    scope,
    sessionId,
    message,
  };

  globalLogs.unshift(entry);
  if (globalLogs.length > MAX_GLOBAL_LOGS) globalLogs.pop();

  if (sessionId && sessionId !== 'system') {
    const list = sessionLogs.get(sessionId) ?? [];
    list.unshift(entry);
    if (list.length > MAX_LOGS_PER_SESSION) list.pop();
    sessionLogs.set(sessionId, list);
  }

  const stamp = entry.ts.slice(11, 19);
  const tag = sessionId !== 'system' ? `[${scope}:${sessionId}]` : `[${scope}]`;
  if (level === 'error') {
    console.error(`${stamp} ${tag} ${message}`);
  } else if (level === 'warn') {
    console.warn(`${stamp} ${tag} ${message}`);
  } else {
    console.log(`${stamp} ${tag} ${message}`);
  }

  return entry;
}

export const log = {
  info: (scope: string, message: string, sessionId = 'system') => record('info', scope, message, sessionId),
  success: (scope: string, message: string, sessionId = 'system') => record('success', scope, message, sessionId),
  warn: (scope: string, message: string, sessionId = 'system') => record('warn', scope, message, sessionId),
  error: (scope: string, message: string, sessionId = 'system') => record('error', scope, message, sessionId),
};

export function getLogsForSession(sessionId: string): BotLogEntry[] {
  const own = sessionLogs.get(sessionId) ?? [];
  const sys = globalLogs.filter((entry) => entry.sessionId === 'system').slice(0, 40);
  return [...own, ...sys].sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, 200);
}

export function clearLogsForSession(sessionId: string): void {
  sessionLogs.set(sessionId, []);
}
