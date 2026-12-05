export type WorkMode = 'all' | 'gc' | 'dm';
export type AntiCallMode = 'off' | 'hang' | 'block';
export type AutoChatMode = 'off' | 'dm' | 'mention' | 'reply' | 'trigger' | 'all';
export type AntiLinkMode = 'off' | 'del' | 'warn' | 'kick';
export type AntiDeleteMode = 'chat' | 'dm';

export interface AntilinkGroupConfig {
  mode: AntiLinkMode;
  limit: number;
}

export interface SessionSettings {
  public: boolean;
  prefix: string;
  botName: string;
  workMode: WorkMode;
  menuImage: string;
  autoStatusView: boolean;
  autoStatusLike: boolean;
  statusEmojis: string[];
  antidelete: {
    enabled: boolean;
    mode: AntiDeleteMode;
  };
  antiCall: AntiCallMode;
  alwaysOnline: boolean;
  autoRead: boolean;
  autoType: boolean;
  autoRecord: boolean;
  autoReply: AutoChatMode;
  chatPersona: string;
  chatTriggers: string[];
  owners: string[];
  sudo: string[];
  banned: string[];
  antilink: Record<string, AntilinkGroupConfig>;
  antilinkWarns: Record<string, Record<string, number>>;
  warnLimits: Record<string, number>;
  welcome: Record<string, boolean>;
  goodbye: Record<string, boolean>;
  notifiedConnected: boolean;
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface BotLogEntry {
  id: string;
  ts: string;
  level: LogLevel;
  scope: string;
  sessionId: string;
  message: string;
}

export interface CommandDefinition {
  name: string;
  aliases?: string[];
  category: string;
  usage: string;
  description: string;
  access: 'Everyone' | 'Group Admin' | 'Owner / Sudo';
}

export interface CommandCategory {
  id: string;
  title: string;
  name: string;
  description: string;
  commands: CommandDefinition[];
}

export interface BotReleaseInfo {
  version: number;
  publishedAt: string;
  hasWebsiteChanges: boolean;
}

export interface AdminReleaseState {
  latest: BotReleaseInfo;
  pendingFiles: string[];
  revision: number;
}

export interface UserUpdateStatus {
  appliedVersion: number;
  latest: BotReleaseInfo;
  updateAvailable: boolean;
}

export interface MePayload {
  number: string;
  isAdmin: boolean;
  linked: boolean;
  connected: boolean;
  running: boolean;
  waiting: boolean;
  uptimeSeconds: number;
  settings: SessionSettings;
  stats: {
    commandsHandled: number;
    messagesSeen: number;
    aiReplies: number;
    lastEventAt: string | null;
  };
  updateStatus: UserUpdateStatus;
}

export interface AdminSessionSummary {
  number: string;
  role: 'admin' | 'user';
  createdAt: string | null;
  linked: boolean;
  connected: boolean;
  running: boolean;
  botName: string;
  prefix: string;
  commandsHandled: number;
  messagesSeen: number;
  aiReplies: number;
  lastEventAt: string | null;
}

export interface AdminFileEntry {
  path: string;
  group: 'bot' | 'website';
  size: number;
  updatedAt: string;
}

export interface AdminFileBackupMeta {
  id: string;
  savedAt: string;
  size: number;
}

export interface AdminDeletedFileBackup {
  path: string;
  group: 'bot' | 'website';
  savedAt: string;
  size: number;
}

export interface DiagnosticCheckResult {
  name: string;
  ok: boolean;
  detail: string;
}


