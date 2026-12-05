import fs from 'node:fs';
import path from 'node:path';
import type { SessionSettings } from './types.ts';

const AUTH_ROOT = path.join(process.cwd(), 'session');

export function createDefaultSettings(): SessionSettings {
  return {
    public: true,
    prefix: process.env.PREFIX || '.',
    botName: process.env.BOT_NAME || '𝐒𝚳𝚰𝐋𝚵 𝚳𝐃',
    workMode: 'all',
    menuImage: '',
    autoStatusView: true,
    autoStatusLike: true,
    statusEmojis: ['❤️', '🔥'],
    antidelete: { enabled: false, mode: 'chat' },
    antiCall: 'off',
    alwaysOnline: false,
    autoRead: false,
    autoType: false,
    autoRecord: false,
    autoReply: 'off',
    chatPersona: 'You are 𝐒𝚳𝚰𝐋𝚵 𝚳𝐃 AI, a concise, helpful WhatsApp assistant. Keep answers clear and direct (1-3 sentences) and reply in the user\'s language.',
    chatTriggers: ['bot', 'smile', 'ai'],
    owners: [],
    sudo: [],
    banned: [],
    antilink: {},
    antilinkWarns: {},
    warnLimits: {},
    welcome: {},
    goodbye: {},
    notifiedConnected: false,
  };
}

export class SessionSettingsStore {
  private readonly file: string;
  private data: SessionSettings;

  constructor(sessionId: string) {
    const dir = path.join(AUTH_ROOT, sessionId);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.file = path.join(dir, 'bot-settings.json');
    this.data = createDefaultSettings();
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.file)) {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<SessionSettings>;
        this.data = {
          ...createDefaultSettings(),
          ...parsed,
          antidelete: {
            ...createDefaultSettings().antidelete,
            ...(parsed.antidelete ?? {}),
          },
        };
      } else {
        this.save();
      }
    } catch {
      this.save();
    }
  }

  private save(): void {
    const dir = path.dirname(this.file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
  }

  get<K extends keyof SessionSettings>(key: K): SessionSettings[K] {
    return this.data[key];
  }

  set<K extends keyof SessionSettings>(key: K, value: SessionSettings[K]): SessionSettings[K] {
    this.data[key] = value;
    this.save();
    return value;
  }

  patch(updates: Partial<SessionSettings>): SessionSettings {
    const next: SessionSettings = {
      ...this.data,
      ...updates,
      antidelete: updates.antidelete
        ? { ...this.data.antidelete, ...updates.antidelete }
        : this.data.antidelete,
    };

    if (typeof next.prefix === 'string') {
      next.prefix = next.prefix.trim().slice(0, 3) || '.';
    }
    if (typeof next.botName === 'string') {
      next.botName = next.botName.trim().slice(0, 48);
    }
    if (typeof next.chatPersona === 'string') {
      next.chatPersona = next.chatPersona.trim().slice(0, 350);
    }
    if (Array.isArray(next.statusEmojis)) {
      const cleaned = next.statusEmojis.map((e) => String(e).trim()).filter(Boolean).slice(0, 8);
      next.statusEmojis = cleaned.length ? cleaned : ['❤️'];
    }
    if (Array.isArray(next.chatTriggers)) {
      next.chatTriggers = [...new Set(next.chatTriggers.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 15);
    }
    if (Array.isArray(next.sudo)) {
      next.sudo = [...new Set(next.sudo.map((n) => String(n).replace(/\D/g, '')).filter((n) => n.length >= 7))];
    }
    if (Array.isArray(next.banned)) {
      next.banned = [...new Set(next.banned.map((n) => String(n).replace(/\D/g, '')).filter((n) => n.length >= 7))];
    }

    this.data = next;
    this.save();
    return this.data;
  }

  all(): SessionSettings {
    return structuredClone(this.data);
  }

  reset(): SessionSettings {
    const owners = [...this.data.owners];
    this.data = { ...createDefaultSettings(), owners, notifiedConnected: this.data.notifiedConnected };
    this.save();
    return this.all();
  }
}
