import type {
  AdminDeletedFileBackup,
  AdminFileBackupMeta,
  AdminFileEntry,
  AdminReleaseState,
  AdminSessionSummary,
  BotLogEntry,
  BotReleaseInfo,
  CommandCategory,
  DiagnosticCheckResult,
  MePayload,
  SessionSettings,
} from '../../server/types';

export interface HealthPayload {
  ok: boolean;
  bot: string;
  uptimeSeconds: number;
  online: number;
  linked: number;
}

export interface AdminOverviewPayload {
  uptimeSeconds: number;
  nodeVersion: string;
  connectedCount: number;
  savedCount: number;
  sessions: AdminSessionSummary[];
}

export interface DiagnosticsPayload {
  ok: boolean;
  checkedAt: string;
  totalCommands: number;
  totalAliases: number;
  checks: DiagnosticCheckResult[];
}

let memoryToken: string | null = null;

async function request<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'SmileyHostConsole',
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    credentials: 'same-origin',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (res.status === 401 && path === '/api/me') {
      memoryToken = null;
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  health: () => request<HealthPayload>('/api/health'),
  commands: () => request<{ categories: CommandCategory[] }>('/api/commands'),
  me: () => request<MePayload>('/api/me'),
  register: async (payload: { number: string; password: string; code?: string }) => {
    const res = await request<{ status: 'ok' | 'verify'; token?: string; me?: MePayload }>('/api/register', payload);
    if (res.token) memoryToken = res.token;
    return res;
  },
  login: async (payload: { number: string; password: string }) => {
    const res = await request<{ status: 'ok'; token?: string; me: MePayload }>('/api/login', payload);
    if (res.token) memoryToken = res.token;
    return res;
  },
  logout: async () => {
    memoryToken = null;
    return request<{ ok: boolean }>('/api/logout', {});
  },
  link: () => request<{ status: 'code' | 'already_linked'; code?: string }>('/api/link', {}),
  unlink: () => request<{ ok: boolean; me: MePayload }>('/api/unlink', {}),
  reconnect: () => request<{ ok: boolean; me: MePayload }>('/api/reconnect', {}),
  pingSelf: () => request<{ ok: boolean }>('/api/ping-self', {}),
  updateSettings: (updates: Partial<SessionSettings> & { reset?: boolean }) =>
    request<{ settings: SessionSettings }>('/api/settings', updates),
  logs: () => request<{ logs: BotLogEntry[] }>('/api/logs'),
  clearLogs: () => request<{ ok: boolean }>('/api/logs', undefined, 'DELETE'),
  testChat: (payload: { message?: string; reset?: boolean }) =>
    request<{ reply?: string; reset?: boolean }>('/api/chat-test', payload),
  applyUpdate: () =>
    request<{
      ok: boolean;
      me: MePayload;
      categories: CommandCategory[];
      release: BotReleaseInfo;
      websiteUpdated: boolean;
    }>('/api/apply-update', {}),

  adminOverview: () => request<AdminOverviewPayload>('/api/admin/overview'),
  adminSessionAction: (payload: { number: string; action: 'reconnect' | 'unlink' | 'promote' | 'demote' }) =>
    request<{ ok: boolean; message: string }>('/api/admin/session-action', payload),
  adminReconnectAll: () =>
    request<{ ok: boolean; reconnected: number; total: number }>('/api/admin/reconnect-all', {}),
  adminFiles: () =>
    request<{
      files: AdminFileEntry[];
      protectedFiles: string[];
      deletedBackups: AdminDeletedFileBackup[];
    }>('/api/admin/files'),
  adminReadFile: (filePath: string) =>
    request<{
      path: string;
      content: string;
      size: number;
      updatedAt: string;
      backups: AdminFileBackupMeta[];
    }>(`/api/admin/file?path=${encodeURIComponent(filePath)}`),
  adminFileHistory: (filePath: string) =>
    request<{ path: string; backups: AdminFileBackupMeta[] }>(
      `/api/admin/file-history?path=${encodeURIComponent(filePath)}`
    ),
  adminWriteFile: (filePath: string, content: string) =>
    request<{
      ok: boolean;
      changed: boolean;
      path: string;
      size: number;
      updatedAt: string;
      pendingFiles: string[];
      backups: AdminFileBackupMeta[];
      reloadWarning?: string;
    }>('/api/admin/file', {
      path: filePath,
      content,
    }),
  adminRestoreFile: (filePath: string, backupId?: string) =>
    request<{
      ok: boolean;
      path: string;
      content: string;
      size: number;
      updatedAt: string;
      restoredFrom: string;
      pendingFiles: string[];
      backups: AdminFileBackupMeta[];
      reloadWarning?: string;
    }>('/api/admin/restore-file', {
      path: filePath,
      ...(backupId ? { backupId } : {}),
    }),
  adminDeleteFile: (filePath: string) =>
    request<{ ok: boolean; path: string; pendingFiles: string[] }>(
      `/api/admin/file?path=${encodeURIComponent(filePath)}`,
      undefined,
      'DELETE'
    ),
  adminRelease: () => request<AdminReleaseState>('/api/admin/release'),
  adminPublishUpdate: () =>
    request<{ ok: boolean; latest: BotReleaseInfo; pendingFiles: string[]; revision: number }>(
      '/api/admin/publish-update',
      {}
    ),
  adminTypecheck: () => request<{ ok: boolean; output: string }>('/api/admin/typecheck', {}),
  adminDiagnostics: (testAi = false) =>
    request<DiagnosticsPayload>('/api/admin/diagnostics', { testAi }),
};
