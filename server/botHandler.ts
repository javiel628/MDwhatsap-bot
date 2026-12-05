import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import {
  downloadMediaMessage,
  generateWAMessageFromContent,
  jidNormalizedUser,
  prepareWAMessageMedia,
  proto,
  type WASocket,
  type WAMessage,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import {
  downloadApkPackage,
  downloadSongAudio,
  downloadTikTokMedia,
  formatDuration,
  searchAndDownloadImages,
  searchYouTubeVideos,
} from './downloadUtils.ts';
import {
  fetchAdvice,
  fetchAnimeOrManga,
  fetchBibleVerse,
  fetchCountryInfo,
  fetchCrypto,
  fetchCurrencyFx,
  fetchDictionary,
  fetchFact,
  fetchGithubUser,
  fetchJoke,
  fetchLyrics,
  fetchMovieInfo,
  fetchNpmPackage,
  fetchPypiPackage,
  fetchQuranAyah,
  fetchRiddle,
  fetchTechNews,
  fetchTriviaQuestion,
  fetchTvShowInfo,
  fetchUrbanDefinition,
  fetchWeather,
  fetchWikiSummary,
  fetchWorldTime,
  formatFancyText,
  shortenUrl,
} from './liveSearchUtils.ts';
import { log } from './logger.ts';
import { getActiveAiClient, getActiveCategories } from './runtimeState.ts';
import type { SessionSettingsStore } from './settingsStore.ts';
import {
  applyAudioFilter,
  attachStickerExif,
  convertAudioToPttOpus,
  convertMediaToGifMp4,
  convertMediaToSticker,
  convertStickerToPng,
  convertVideoToAudioMp3,
  createCircleSticker,
  createMemeImage,
  STICKER_AUTHOR,
  synthesizeTtsVoiceNote,
  transformImageEffect,
} from './stickerUtils.ts';
import type { AntiCallMode, AntiDeleteMode, AntiLinkMode, AutoChatMode, WorkMode } from './types.ts';

const DEFAULT_BANNER_PATH = path.join(
  process.cwd(),
  'src/assets/images/bot_menu_banner.jpeg'
);
const DEFAULT_BANNER_URL = 'https://files.catbox.moe/9bob75.jpeg';

const BOT_DISPLAY = '么 𝐒𝚳𝚰𝐋𝚵 𝚳𝐃 么';
const BOT_PLAIN = '么 SMILE MD 么';
const AUTHOR_NAME = '𝐒𝚳𝚰𝐋𝚵 𝚳𝚯𝐃𝐙';
const CHANNEL_BUTTON_URL = 'https://whatsapp.com/channel/0029Vb794NKBadmdwkPN6i0B';

export interface SessionStats {
  commandsHandled: number;
  messagesSeen: number;
  aiReplies: number;
  lastEventAt: string | null;
}

interface MenuWindow {
  at: number;
  step: number | 'main';
}

interface CachedAntiDeleteEntry {
  from: string;
  sender: string;
  text: string;
  at: number;
  media?: {
    kind: 'image' | 'video' | 'audio' | 'sticker' | 'document';
    buffer: Buffer;
    mimetype?: string;
    caption?: string;
    ptt?: boolean;
    fileName?: string;
  };
}

const menuState = new Map<string, MenuWindow>();
const MENU_WINDOW_MS = 5 * 60 * 1000;
const messageCache = new Map<string, CachedAntiDeleteEntry>();
const alwaysOnlineTimers = new Map<string, ReturnType<typeof setInterval>>();
const muteTimers = new Map<string, ReturnType<typeof setTimeout>>();
const reminderTimers = new Map<string, Set<ReturnType<typeof setTimeout>>>();
const relaySentIds = new Set<string>();

const QUOTES = [
  'Simplicity is prerequisite for reliability. — Edsger W. Dijkstra',
  'Make it work, make it right, make it fast. — Kent Beck',
  'Premature optimization is the root of all evil. — Donald Knuth',
  'Programs must be written for people to read, and only incidentally for machines to execute. — Harold Abelson',
  'First, solve the problem. Then, write the code. — John Johnson',
  'Controlling complexity is the essence of computer programming. — Brian Kernighan',
];

const TRUTHS = [
  'What is the biggest bug you ever shipped to production?',
  'Have you ever accidentally replied to the wrong group chat?',
  'What is one habit you wish you could automate away?',
  'Which app on your phone do you open way too often?',
  'What is a skill you pretend to know better than you actually do?',
];

const DARES = [
  'Send a voice note saying "Systems nominal" in a dramatic announcer voice.',
  'Type your next message without using the letter E.',
  'Share the last photo in your camera roll (or describe it honestly).',
  'Change your status for 10 minutes to "Powered by caffeine and optimism".',
  'Compliment the person who texted right before you.',
];

const EIGHT_BALL = [
  'It is certain.',
  'Without a doubt.',
  'Most likely.',
  'Outlook good.',
  'Reply hazy, try again.',
  'Ask again later.',
  'Cannot predict now.',
  'Don\'t count on it.',
  'My sources say no.',
  'Very doubtful.',
];

const MORSE_MAP: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.',
  G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..',
  M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.',
  S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..', '0': '-----', '1': '.----', '2': '..---',
  '3': '...--', '4': '....-', '5': '.....', '6': '-....', '7': '--...',
  '8': '---..', '9': '----.', ' ': '/',
};

function numOf(jid: string | null | undefined): string {
  if (!jid) return '';
  return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
}

function unwrapMessage(msg: proto.IMessage | null | undefined): proto.IMessage | null | undefined {
  if (!msg) return msg;
  if (msg.ephemeralMessage?.message) return unwrapMessage(msg.ephemeralMessage.message);
  if (msg.viewOnceMessage?.message) return unwrapMessage(msg.viewOnceMessage.message);
  if (msg.viewOnceMessageV2?.message) return unwrapMessage(msg.viewOnceMessageV2.message);
  if (msg.viewOnceMessageV2Extension?.message) return unwrapMessage(msg.viewOnceMessageV2Extension.message);
  if (msg.documentWithCaptionMessage?.message) return unwrapMessage(msg.documentWithCaptionMessage.message);
  return msg;
}

function extractText(msg: proto.IMessage | null | undefined): string {
  const m = unwrapMessage(msg);
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.listResponseMessage?.title ||
    ''
  ).trim();
}

function extractContextInfo(msg: proto.IMessage | null | undefined): proto.IContextInfo | undefined {
  const m = unwrapMessage(msg);
  if (!m) return undefined;
  return (
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    m.audioMessage?.contextInfo ||
    m.stickerMessage?.contextInfo ||
    undefined
  );
}

function parseSwitch(val: string | undefined): boolean | null {
  const v = (val || '').toLowerCase();
  if (['on', 'true', 'yes', 'enable', '1'].includes(v)) return true;
  if (['off', 'false', 'no', 'disable', '0'].includes(v)) return false;
  return null;
}

function getOwnNumbers(sock: WASocket): string[] {
  const user = sock.user as { id?: string; lid?: string } | undefined;
  return [numOf(user?.id), numOf(user?.lid)].filter(Boolean);
}

function getSenderNumbers(raw: WAMessage, senderJid: string, isGroup: boolean): string[] {
  const key = raw.key as WAMessage['key'] & {
    participantAlt?: string;
    participantPn?: string;
    remoteJidAlt?: string;
    senderPn?: string;
  };
  const alt = isGroup
    ? key.participantAlt || key.participantPn
    : key.remoteJidAlt || key.senderPn;
  return [...new Set([numOf(senderJid), numOf(alt)].filter(Boolean))];
}

function isOwnerOrSudo(senderNumbers: string[], sock: WASocket, settings: SessionSettingsStore): boolean {
  const own = getOwnNumbers(sock);
  if (senderNumbers.some((n) => own.includes(n))) return true;
  const owners = settings.get('owners').map(numOf);
  const sudo = settings.get('sudo').map(numOf);
  return senderNumbers.some((n) => owners.includes(n) || sudo.includes(n));
}

async function isGroupAdmin(sock: WASocket, groupJid: string, targetNumbers: string[]): Promise<boolean> {
  try {
    const meta = await sock.groupMetadata(groupJid);
    return meta.participants.some((p) => {
      const part = p as typeof p & { lid?: string; phoneNumber?: string; jid?: string };
      const ids = [part.id, part.lid, part.phoneNumber, part.jid].map(numOf).filter(Boolean);
      return Boolean(p.admin) && ids.some((id) => targetNumbers.includes(id));
    });
  } catch {
    return false;
  }
}

async function isBotGroupAdmin(sock: WASocket, groupJid: string): Promise<boolean> {
  const own = getOwnNumbers(sock);
  if (!own.length) return false;
  return isGroupAdmin(sock, groupJid, own);
}

function resolveTargets(raw: WAMessage, args: string[]): string[] {
  const ctx = extractContextInfo(raw.message);
  const out = new Set<string>();
  for (const jid of ctx?.mentionedJid ?? []) {
    out.add(jidNormalizedUser(jid));
  }
  if (ctx?.quotedMessage && ctx.participant) {
    out.add(jidNormalizedUser(ctx.participant));
  }
  for (const arg of args) {
    const digits = arg.replace(/\D/g, '');
    if (digits.length >= 7 && !arg.startsWith('@')) {
      out.add(`${digits}@s.whatsapp.net`);
    }
  }
  return [...out];
}

async function resolveTargetPhoneNumbers(
  sock: WASocket,
  from: string,
  isGroup: boolean,
  raw: WAMessage,
  args: string[]
): Promise<string[]> {
  const jids = resolveTargets(raw, args);
  if (!isGroup || !jids.some((j) => j.endsWith('@lid'))) {
    return [...new Set(jids.map(numOf).filter(Boolean))];
  }
  try {
    const meta = await sock.groupMetadata(from);
    const out = new Set<string>();
    for (const jid of jids) {
      if (!jid.endsWith('@lid')) {
        const n = numOf(jid);
        if (n) out.add(n);
        continue;
      }
      const lidNum = numOf(jid);
      const match = meta.participants.find((p) => {
        const part = p as typeof p & { lid?: string; phoneNumber?: string; jid?: string };
        return numOf(part.id) === lidNum || numOf(part.lid) === lidNum;
      }) as ({ id: string; lid?: string; phoneNumber?: string; jid?: string } | undefined);
      const resolved = numOf(match?.phoneNumber || match?.jid || match?.id || jid);
      if (resolved) out.add(resolved);
    }
    return [...out];
  } catch {
    return [...new Set(jids.map(numOf).filter(Boolean))];
  }
}

async function loadMenuImage(settings: SessionSettingsStore): Promise<Buffer | null> {
  const source = settings.get('menuImage') || '';
  try {
    if (/^https?:\/\//i.test(source)) {
      const res = await fetch(source, { signal: AbortSignal.timeout(15000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    } else if (source && fs.existsSync(source)) {
      return fs.readFileSync(source);
    } else if (fs.existsSync(DEFAULT_BANNER_PATH)) {
      return fs.readFileSync(DEFAULT_BANNER_PATH);
    } else {
      const res = await fetch(DEFAULT_BANNER_URL, { signal: AbortSignal.timeout(15000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn('menu-image', msg);
  }
  return null;
}

function buildMainMenuText(settings: SessionSettingsStore): string {
  const prefix = settings.get('prefix') || '.';
  const customName = settings.get('botName');
  const cleanBotName = (customName || BOT_DISPLAY).replace(/^么\s*/, '').replace(/\s*么$/, '');
  const categories = getActiveCategories();
  const totalCmds = categories.reduce((s, c) => s + c.commands.length, 0);
  const categoryLines = categories.map((c, i) => {
    const num = String(i + 1).padStart(2, '0');
    return `┃ ${num}  ${c.title}  ·  ${c.commands.length}`;
  });

  return [
    `╭═══〘 *${cleanBotName}* 〙═══╮`,
    '┃✫╭═─────────────────═╮',
    `┃✬│ Dev     : ${AUTHOR_NAME}`,
    `┃✫│ Prefix  : ${prefix || 'none'}`,
    `┃✫│ Edition : PRIME`,
    `┃✯│ Status  : ONLINE`,
    `┃✬│ Cmds    : ${totalCmds}`,
    '┃✫│═════════════════════',
    `┃✬│ ${cleanBotName}`,
    '┃✫│═════════════════════',
    '╰══──────────────────══╯',
    '',
    '●════ 〘 *CATEGORIES* 〙═──═●',
    '╭══───────◇───────══╮',
    ...categoryLines,
    '╰══───────◇───────══╯',
    '',
    '●════ 〘 *HOW TO USE* 〙═──═●',
    '╭══───────◇───────══╮',
    `┃ ✧ Reply with a number (1–${categories.length})`,
    '┃ ✧ Type 0 to close menu',
    `┃ ✧ Example: ${prefix || ''}ping`,
    '╰══───────◇───────══╯',
    '',
    '么 *𝐒𝚳𝚰𝐋𝚵 𝐌𝚯𝐃𝐙* 么',
  ].join('\n');
}

function buildCategoryText(index: number, settings: SessionSettingsStore): string {
  const category = getActiveCategories()[index];
  if (!category) return '';
  const prefix = settings.get('prefix') || '.';
  const customName = settings.get('botName');
  const cleanBotName = (customName || BOT_DISPLAY).replace(/^么\s*/, '').replace(/\s*么$/, '');
  const cmds = category.commands;
  const totalCmds = cmds.length;
  const lines = cmds.map((c, i) => {
    const bullet = totalCmds === 1
      ? '╰─❖'
      : i === 0
      ? '╭─❖'
      : i === totalCmds - 1
      ? '╰─❖'
      : '├─❖';
    return `  ${bullet} *${prefix}${c.name}*`;
  });

  return [
    `╭═══〘 *${cleanBotName}* 〙═══╮`,
    '┃✫╭═─────────────────═╮',
    `┃✬│ Dev     : ${AUTHOR_NAME}`,
    `┃✫│ Prefix  : ${prefix || 'none'}`,
    `┃✫│ Edition : PRIME`,
    `┃✯│ Status  : ONLINE`,
    `┃✬│ Cmds    : ${totalCmds}`,
    '┃✫│═════════════════════',
    `┃✬│ ${cleanBotName}`,
    '┃✫│═════════════════════',
    '╰══──────────────────══╯',
    `●════ 〘 ${category.name} 〙═──═●`,
    '',
    '╭══───────◇───────══╮',
    ...lines.map((l) => '┃' + l),
    '╰══───────◇───────══╯',
    '',
    '么 *𝐒𝚳𝚰𝐋𝚵  𝚳𝐃* 么',
  ].join('\n');
}

function buildCompactAllMenuText(settings: SessionSettingsStore): string {
  const prefix = settings.get('prefix') || '.';
  const customName = settings.get('botName');
  const cleanBotName = (customName || BOT_DISPLAY).replace(/^么\s*/, '').replace(/\s*么$/, '');
  const categories = getActiveCategories();
  const totalCmds = categories.reduce((s, c) => s + c.commands.length, 0);

  const blocks = categories.map((cat) => {
    const cmdList = cat.commands.map((c) => `\`${prefix}${c.name}\``).join(' · ');
    return `*【 ${cat.name} 】* (${cat.commands.length})\n${cmdList}`;
  });

  return [
    `╔══〘 *${cleanBotName} · ALL* 〙══╗`,
    `║ Dev: ${AUTHOR_NAME}`,
    `║ Prefix: ${prefix || 'none'}  |  Commands: ${totalCmds}`,
    `╚═══════════════════════╝`,
    '',
    ...blocks,
    '',
    '么 *𝐒𝚳𝚰𝐋𝚵 𝚳𝚯𝐃𝐙* 么',
  ].join('\n');
}

async function sendChannelButton(
  sock: WASocket,
  jid: string,
  { text, imageBuffer }: { text: string; imageBuffer: Buffer | null },
  quoted: WAMessage
): Promise<void> {
  const InteractiveMessage = proto.Message.InteractiveMessage;
  let header: ReturnType<typeof InteractiveMessage.Header.create> | null = null;
  if (imageBuffer?.length) {
    const media = await prepareWAMessageMedia({ image: imageBuffer }, { upload: sock.waUploadToServer });
    header = InteractiveMessage.Header.create({ ...media, title: '', subtitle: '', hasMediaAttachment: true });
  }
  if (!header) {
    header = InteractiveMessage.Header.create({ title: '', subtitle: '', hasMediaAttachment: false });
  }

  const msg = generateWAMessageFromContent(
    jid,
    {
      viewOnceMessage: {
        message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
          interactiveMessage: InteractiveMessage.create({
            header,
            body: InteractiveMessage.Body.create({ text }),
            footer: InteractiveMessage.Footer.create({ text: BOT_PLAIN }),
            nativeFlowMessage: InteractiveMessage.NativeFlowMessage.create({
              buttons: [
                {
                  name: 'cta_url',
                  buttonParamsJson: JSON.stringify({
                    display_text: '📢 Channel',
                    url: CHANNEL_BUTTON_URL,
                    merchant_url: CHANNEL_BUTTON_URL,
                  }),
                },
              ],
              messageParamsJson: '',
            }),
          }),
        },
      },
    },
    { quoted, userJid: sock.user?.id || jid }
  );

  if (msg.key?.id) {
    relaySentIds.add(msg.key.id);
    if (relaySentIds.size > 2000) {
      const oldest = relaySentIds.values().next().value;
      if (oldest) relaySentIds.delete(oldest);
    }
  }

  await sock.relayMessage(jid, msg.message!, {
    messageId: msg.key.id!,
    additionalNodes: [
      {
        tag: 'biz',
        attrs: {},
        content: [
          {
            tag: 'interactive',
            attrs: { type: 'native_flow', v: '1' },
            content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
          },
        ],
      },
    ],
  });
}

async function sendMainMenu(
  from: string,
  raw: WAMessage,
  sock: WASocket,
  settings: SessionSettingsStore,
  sessionId: string
): Promise<void> {
  const imageBuffer = await loadMenuImage(settings);
  const text = buildMainMenuText(settings);
  try {
    await sendChannelButton(sock, from, { text, imageBuffer }, raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn('menu', `button send failed, falling back: ${msg}`, sessionId);
    const payload = imageBuffer ? { image: imageBuffer, caption: text } : { text };
    await sock.sendMessage(from, payload, { quoted: raw }).catch(() => {});
  }
  menuState.set(`${sessionId}:${from}`, { step: 'main', at: Date.now() });
  log.info('menu', `main menu sent to ${from}`, sessionId);
}

async function sendCategoryPage(
  from: string,
  raw: WAMessage,
  sock: WASocket,
  settings: SessionSettingsStore,
  sessionId: string,
  index: number
): Promise<void> {
  const category = getActiveCategories()[index];
  if (!category) return;
  const imageBuffer = await loadMenuImage(settings);
  const text = buildCategoryText(index, settings);
  try {
    await sendChannelButton(sock, from, { text, imageBuffer }, raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn('menu', `button send failed, falling back: ${msg}`, sessionId);
    const payload = imageBuffer ? { image: imageBuffer, caption: text } : { text };
    await sock.sendMessage(from, payload, { quoted: raw }).catch(() => {});
  }
  menuState.set(`${sessionId}:${from}`, { step: index, at: Date.now() });
}

async function sendFullBannerMenu(
  from: string,
  raw: WAMessage,
  sock: WASocket,
  settings: SessionSettingsStore,
  sessionId: string
): Promise<void> {
  const imageBuffer = await loadMenuImage(settings);
  const text = buildCompactAllMenuText(settings);
  try {
    await sendChannelButton(sock, from, { text, imageBuffer }, raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn('menu2', `button send failed, falling back: ${msg}`, sessionId);
    const payload = imageBuffer ? { image: imageBuffer, caption: text } : { text };
    await sock.sendMessage(from, payload, { quoted: raw }).catch(() => {});
  }
  log.info('menu', `compact full menu sent to ${from}`, sessionId);
}

export function safeEvalArithmetic(expr: string): number {
  const cleaned = expr.replace(/\s+/g, '');
  if (!cleaned || !/^[0-9+\-*/().%^]+$/.test(cleaned)) {
    throw new Error('Only numbers and + - * / ( ) % ^ operators are supported.');
  }

  let pos = 0;

  function parseExpression(): number {
    let val = parseTerm();
    while (pos < cleaned.length && (cleaned[pos] === '+' || cleaned[pos] === '-')) {
      const op = cleaned[pos++];
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parsePower();
    while (pos < cleaned.length && (cleaned[pos] === '*' || cleaned[pos] === '/' || cleaned[pos] === '%')) {
      const op = cleaned[pos++];
      const rhs = parsePower();
      if (op === '*') val *= rhs;
      else if (op === '/') val /= rhs;
      else val %= rhs;
    }
    return val;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (pos < cleaned.length && cleaned[pos] === '^') {
      pos++;
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (cleaned[pos] === '+') {
      pos++;
      return parseUnary();
    }
    if (cleaned[pos] === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (cleaned[pos] === '(') {
      pos++;
      const val = parseExpression();
      if (cleaned[pos] !== ')') throw new Error('Unbalanced parentheses.');
      pos++;
      return val;
    }
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
    if (start === pos) throw new Error('Invalid syntax in expression.');
    const num = Number(cleaned.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number in expression.');
    return num;
  }

  const result = parseExpression();
  if (pos !== cleaned.length || !Number.isFinite(result)) {
    throw new Error('Expression did not evaluate to a finite number.');
  }
  return result;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  const v4Match = normalized.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!v4Match) return false;
  const [, a, b] = v4Match.map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

async function assertPublicHost(hostname: string): Promise<void> {
  const lower = hostname.toLowerCase();
  if (!lower || lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) {
    throw new Error('Private or loopback hosts are blocked.');
  }
  if (isPrivateOrLoopbackIp(lower)) {
    throw new Error('Private IP addresses are blocked.');
  }
  const records = await dns.lookup(lower, { all: true });
  if (records.some((r) => isPrivateOrLoopbackIp(r.address))) {
    throw new Error('Target resolves to a private or loopback IP.');
  }
}

export function syncAlwaysOnline(sessionId: string, sock: WASocket, settings: SessionSettingsStore): void {
  const existing = alwaysOnlineTimers.get(sessionId);
  if (existing) {
    clearInterval(existing);
    alwaysOnlineTimers.delete(sessionId);
  }
  if (settings.get('alwaysOnline')) {
    sock.sendPresenceUpdate('available').catch(() => {});
    const timer = setInterval(() => {
      sock.sendPresenceUpdate('available').catch(() => {});
    }, 25000);
    timer.unref();
    alwaysOnlineTimers.set(sessionId, timer);
  }
}

export function stopSessionTimers(sessionId: string): void {
  const timer = alwaysOnlineTimers.get(sessionId);
  if (timer) {
    clearInterval(timer);
    alwaysOnlineTimers.delete(sessionId);
  }
  for (const [key, mTimer] of muteTimers.entries()) {
    if (key.startsWith(`${sessionId}:`)) {
      clearTimeout(mTimer);
      muteTimers.delete(key);
    }
  }
  const remSet = reminderTimers.get(sessionId);
  if (remSet) {
    for (const rTimer of remSet) clearTimeout(rTimer);
    reminderTimers.delete(sessionId);
  }
}

export async function handleSessionOpen(
  sock: WASocket,
  sessionId: string,
  settings: SessionSettingsStore
): Promise<void> {
  const ownJid = jidNormalizedUser(sock.user?.id || `${sessionId}@s.whatsapp.net`);
  const ownNum = numOf(ownJid);
  const owners = settings.get('owners');
  if (ownNum && !owners.some((o) => numOf(o) === ownNum)) {
    settings.set('owners', [...owners, ownNum]);
  }

  syncAlwaysOnline(sessionId, sock, settings);

  if (!settings.get('notifiedConnected')) {
    settings.set('notifiedConnected', true);
    const botName = settings.get('botName') || '𝐒𝚳𝚰𝐋𝚵 𝚳𝐃';
    const prefix = settings.get('prefix') || '.';
    await sock
      .sendMessage(ownJid, {
        text: `*${botName}* is now connected and active on +${sessionId}.\n\nPrefix: \`${prefix}\`\nSend \`${prefix}menu\` to view all commands.`,
      })
      .catch(() => {});
  }
}

export async function handleIncomingMessages(params: {
  sock: WASocket;
  sessionId: string;
  settings: SessionSettingsStore;
  stats: SessionStats;
  upsert: { messages: WAMessage[]; type: string };
  botSentIds?: Set<string>;
}): Promise<void> {
  const { sock, sessionId, settings, stats, upsert, botSentIds } = params;
  if (upsert.type !== 'notify') return;

  for (const raw of upsert.messages) {
    try {
      if (!raw.message) continue;
      if (raw.key.id && (botSentIds?.has(raw.key.id) || relaySentIds.has(raw.key.id))) continue;

      const from = raw.key.remoteJid || '';
      if (!from) continue;

      // Auto Status View & Like
      if (from === 'status@broadcast') {
        if (!raw.key.fromMe) {
          if (settings.get('autoStatusView')) {
            await sock.readMessages([raw.key]).catch(() => {});
          }
          if (settings.get('autoStatusLike')) {
            const emojis = settings.get('statusEmojis');
            const emoji = emojis[Math.floor(Math.random() * emojis.length)] || '❤️';
            const participant = raw.key.participant || raw.participant || '';
            if (participant) {
              await sock
                .sendMessage(
                  'status@broadcast',
                  { react: { key: raw.key, text: emoji } },
                  { statusJidList: [participant] }
                )
                .catch(() => {});
            }
          }
        }
        continue;
      }

      const isGroup = from.endsWith('@g.us');
      const fromMe = Boolean(raw.key.fromMe);
      if (!fromMe && settings.get('autoRead')) {
        await sock.readMessages([raw.key]).catch(() => {});
      }
      const senderJid = isGroup ? raw.key.participant || from : fromMe ? `${sessionId}@s.whatsapp.net` : from;
      const senderNumbers = getSenderNumbers(raw, senderJid, isGroup);
      const senderNum = senderNumbers[0] || sessionId;

      // Anti-Delete & Edited-Message Antilink check
      const protoMsg = unwrapMessage(raw.message)?.protocolMessage;
      if (protoMsg?.editedMessage && isGroup) {
        const editedText = extractText(protoMsg.editedMessage);
        const ownerEdited = fromMe || isOwnerOrSudo(senderNumbers, sock, settings);
        const groupLinkCfg = settings.get('antilink')[from];
        if (!ownerEdited && groupLinkCfg && groupLinkCfg.mode !== 'off' && editedText) {
          const hasLink = /(https?:\/\/[^\s]+|chat\.whatsapp\.com\/[A-Za-z0-9]+)/i.test(editedText);
          if (hasLink && !(await isGroupAdmin(sock, from, senderNumbers)) && (await isBotGroupAdmin(sock, from))) {
            await sock.sendMessage(from, { delete: protoMsg.key || raw.key }).catch(() => {});
            log.warn('antilink', `Deleted edited link from +${senderNum}`, sessionId);
          }
        }
        continue;
      }

      if (protoMsg && protoMsg.type === proto.Message.ProtocolMessage.Type.REVOKE && protoMsg.key?.id) {
        const antidel = settings.get('antidelete');
        if (antidel.enabled) {
          const cached = messageCache.get(`${sessionId}:${protoMsg.key.id}`);
          if (cached) {
            const ownerTarget = `${sessionId}@s.whatsapp.net`;
            const target = antidel.mode === 'dm' ? ownerTarget : from;
            const header = `*Anti-Delete Recovered*\nFrom: +${cached.sender}\nChat: ${from}`;
            if (cached.media) {
              const m = cached.media;
              const cap = `${header}${cached.text ? `\nCaption: ${cached.text}` : ''}`;
              if (m.kind === 'image') {
                await sock.sendMessage(target, { image: m.buffer, caption: cap }).catch(() => {});
              } else if (m.kind === 'video') {
                await sock.sendMessage(target, { video: m.buffer, caption: cap }).catch(() => {});
              } else if (m.kind === 'sticker') {
                await sock.sendMessage(target, { sticker: m.buffer }).catch(() => {});
                await sock.sendMessage(target, { text: `${header}\nType: Deleted Sticker` }).catch(() => {});
              } else if (m.kind === 'audio') {
                await sock
                  .sendMessage(target, {
                    audio: m.buffer,
                    mimetype: m.mimetype || 'audio/ogg; codecs=opus',
                    ptt: Boolean(m.ptt),
                  })
                  .catch(() => {});
                await sock.sendMessage(target, { text: `${header}\nType: Deleted Audio` }).catch(() => {});
              } else if (m.kind === 'document') {
                await sock
                  .sendMessage(target, {
                    document: m.buffer,
                    mimetype: m.mimetype || 'application/octet-stream',
                    fileName: m.fileName || 'recovered-file',
                    caption: cap,
                  })
                  .catch(() => {});
              }
            } else if (cached.text) {
              await sock
                .sendMessage(target, { text: `${header}\nMessage: ${cached.text}` })
                .catch(() => {});
            }
            log.info('antidelete', `Recovered revoked message from +${cached.sender}`, sessionId);
          }
        }
        continue;
      }

      const text = extractText(raw.message);

      // Remember messages (text & media when antidelete enabled) for Anti-Delete
      if (raw.key.id) {
        const unwrapped = unwrapMessage(raw.message);
        const antidelOn = settings.get('antidelete').enabled;
        let cachedMedia: CachedAntiDeleteEntry['media'];
        if (antidelOn && unwrapped) {
          const mediaInfo = unwrapped.imageMessage
            ? { kind: 'image' as const, msg: unwrapped.imageMessage }
            : unwrapped.videoMessage
              ? { kind: 'video' as const, msg: unwrapped.videoMessage }
              : unwrapped.stickerMessage
                ? { kind: 'sticker' as const, msg: unwrapped.stickerMessage }
                : unwrapped.audioMessage
                  ? { kind: 'audio' as const, msg: unwrapped.audioMessage }
                  : unwrapped.documentMessage
                    ? { kind: 'document' as const, msg: unwrapped.documentMessage }
                    : null;
          const rawLen = (mediaInfo?.msg as { fileLength?: number | string | { toNumber?: () => number } } | undefined)?.fileLength;
          const fileLen = typeof rawLen === 'object' && rawLen?.toNumber ? rawLen.toNumber() : Number(rawLen || 0);
          if (mediaInfo && fileLen <= 6 * 1024 * 1024) {
            try {
              const dl = await downloadMediaMessage(
                raw,
                'buffer',
                {},
                { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
              );
              if (Buffer.isBuffer(dl) && dl.length <= 6 * 1024 * 1024) {
                cachedMedia = {
                  kind: mediaInfo.kind,
                  buffer: dl,
                  mimetype: (mediaInfo.msg as { mimetype?: string }).mimetype || undefined,
                  ptt: Boolean((mediaInfo.msg as { ptt?: boolean }).ptt),
                  fileName: (mediaInfo.msg as { fileName?: string }).fileName || undefined,
                };
              }
            } catch {
              // skip unrecoverable media
            }
          }
        }

        if (text || cachedMedia) {
          messageCache.set(`${sessionId}:${raw.key.id}`, {
            from,
            sender: senderNum,
            text,
            at: Date.now(),
            ...(cachedMedia ? { media: cachedMedia } : {}),
          });
          if (messageCache.size > 400) {
            const oldest = messageCache.keys().next().value;
            if (oldest) messageCache.delete(oldest);
          }
        }
      }

      stats.messagesSeen += 1;
      stats.lastEventAt = new Date().toISOString();

      const owner = fromMe || isOwnerOrSudo(senderNumbers, sock, settings);

      // Banned user check (owner is exempt)
      const bannedList = settings.get('banned');
      if (!owner && senderNumbers.some((n) => bannedList.includes(n))) continue;

      if (!settings.get('public') && !owner) continue;

      const workMode = settings.get('workMode');
      if (!owner && workMode === 'gc' && !isGroup) continue;
      if (!owner && workMode === 'dm' && isGroup) continue;

      // Group Antilink enforcement
      if (isGroup && !owner && text) {
        const groupLinkCfg = settings.get('antilink')[from];
        if (groupLinkCfg && groupLinkCfg.mode !== 'off') {
          const hasLink = /(https?:\/\/[^\s]+|chat\.whatsapp\.com\/[A-Za-z0-9]+)/i.test(text);
          if (hasLink) {
            const senderIsAdmin = await isGroupAdmin(sock, from, senderNumbers);
            const botAdmin = await isBotGroupAdmin(sock, from);
            if (!senderIsAdmin && botAdmin) {
              await sock.sendMessage(from, { delete: raw.key }).catch(() => {});
              if (groupLinkCfg.mode === 'kick') {
                await sock.groupParticipantsUpdate(from, [senderJid], 'remove').catch(() => {});
                await sock
                  .sendMessage(from, {
                    text: `Removed @${senderNum} for posting links.`,
                    mentions: [senderJid],
                  })
                  .catch(() => {});
              } else if (groupLinkCfg.mode === 'warn') {
                const warnsMap = settings.get('antilinkWarns');
                const groupWarns = { ...(warnsMap[from] ?? {}) };
                const count = (groupWarns[senderNum] ?? 0) + 1;
                groupWarns[senderNum] = count;
                settings.set('antilinkWarns', { ...warnsMap, [from]: groupWarns });
                const limit = settings.get('warnLimits')?.[from] || groupLinkCfg.limit || 3;
                if (count >= limit) {
                  delete groupWarns[senderNum];
                  settings.set('antilinkWarns', { ...warnsMap, [from]: groupWarns });
                  await sock.groupParticipantsUpdate(from, [senderJid], 'remove').catch(() => {});
                  await sock
                    .sendMessage(from, {
                      text: `Removed @${senderNum} after reaching ${limit} link warnings.`,
                      mentions: [senderJid],
                    })
                    .catch(() => {});
                } else {
                  await sock
                    .sendMessage(from, {
                      text: `@${senderNum} links are not allowed (${count}/${limit}).`,
                      mentions: [senderJid],
                    })
                    .catch(() => {});
                }
              }
              log.warn('antilink', `Moderated link from +${senderNum} (${groupLinkCfg.mode})`, sessionId);
              continue;
            }
          }
        }
      }

      // Interactive Menu number reply window (within 5 min)
      const menuKey = `${sessionId}:${from}`;
      const activeMenu = menuState.get(menuKey);
      if (activeMenu && Date.now() - activeMenu.at < MENU_WINDOW_MS && /^\d+$/.test(text)) {
        const choice = Number(text);
        if (choice === 0) {
          menuState.delete(menuKey);
          await sock.sendMessage(from, { text: 'Menu closed.' }, { quoted: raw }).catch(() => {});
          continue;
        }
        if (choice >= 1 && choice <= getActiveCategories().length) {
          await sendCategoryPage(from, raw, sock, settings, sessionId, choice - 1);
          continue;
        }
      }

      const prefix = settings.get('prefix') || '.';
      if (text.startsWith(prefix) && text.length > prefix.length) {
        const body = text.slice(prefix.length).trim();
        const parts = body.split(/\s+/);
        const cmd = (parts[0] || '').toLowerCase();
        const args = parts.slice(1);
        if (cmd) {
          await runCommand({
            cmd,
            args,
            from,
            isGroup,
            senderJid,
            senderNum,
            senderNumbers,
            owner,
            raw,
            sock,
            sessionId,
            settings,
            stats,
          });
          continue;
        }
      }

      // Gemini Auto-Chat when no command matched (skip own messages to avoid self-loops)
      const autoMode = settings.get('autoReply');
      if (autoMode !== 'off' && !fromMe && text) {
        const ownNums = getOwnNumbers(sock);
        const ctx = extractContextInfo(raw.message);
        const mentioned = (ctx?.mentionedJid ?? []).some((j) => ownNums.includes(numOf(j)));
        const repliedToBot = Boolean(ctx?.quotedMessage && ownNums.includes(numOf(ctx?.participant)));
        const triggers = settings.get('chatTriggers');
        const lower = text.toLowerCase();
        const triggered = triggers.some((t) => lower.includes(t));

        let shouldReply = false;
        if (autoMode === 'all') shouldReply = true;
        else if (autoMode === 'dm' && !isGroup) shouldReply = true;
        else if (autoMode === 'mention' && (mentioned || !isGroup)) shouldReply = true;
        else if (autoMode === 'reply' && (repliedToBot || !isGroup)) shouldReply = true;
        else if (autoMode === 'trigger' && triggered) shouldReply = true;

        if (shouldReply) {
          if (settings.get('autoType')) {
            await sock.sendPresenceUpdate('composing', from).catch(() => {});
          }
          try {
            const reply = await getActiveAiClient().generateChatReply({
              sessionId,
              chatJid: from,
              userText: text,
              persona: settings.get('chatPersona'),
            });
            if (reply) {
              await sock.sendMessage(from, { text: reply }, { quoted: raw });
              stats.aiReplies += 1;
              stats.lastEventAt = new Date().toISOString();
              log.info('autochat', `Replied to +${senderNum} in ${isGroup ? 'group' : 'DM'}`, sessionId);
            }
          } catch {
            // already logged in aiClient
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('message', msg, sessionId);
    }
  }
}

export async function handleGroupParticipants(params: {
  sock: WASocket;
  sessionId: string;
  settings: SessionSettingsStore;
  update: { id: string; participants: Array<string | { id?: string; jid?: string }>; action: string };
}): Promise<void> {
  const { sock, sessionId, settings, update } = params;
  const groupJid = update.id;
  if (!groupJid) return;

  const participantJids = update.participants
    .map((p) => (typeof p === 'string' ? p : p.id || p.jid || ''))
    .filter(Boolean)
    .map((p) => jidNormalizedUser(p));

  if (!participantJids.length) return;

  try {
    if (update.action === 'add' && settings.get('welcome')[groupJid]) {
      const meta = await sock.groupMetadata(groupJid);
      const names = participantJids.map((j) => `@${numOf(j)}`).join(', ');
      await sock.sendMessage(groupJid, {
        text: `Welcome ${names} to *${meta.subject}*!`,
        mentions: participantJids,
      });
      log.info('welcome', `Greeted ${participantJids.length} new member(s)`, sessionId);
    } else if (update.action === 'remove' && settings.get('goodbye')[groupJid]) {
      const names = participantJids.map((j) => `@${numOf(j)}`).join(', ');
      await sock.sendMessage(groupJid, {
        text: `Goodbye ${names}.`,
        mentions: participantJids,
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn('group-update', msg, sessionId);
  }
}

export async function handleIncomingCalls(params: {
  sock: WASocket;
  sessionId: string;
  settings: SessionSettingsStore;
  calls: Array<{ id: string; from: string; status: string }>;
}): Promise<void> {
  const { sock, sessionId, settings, calls } = params;
  const mode = settings.get('antiCall');
  if (mode === 'off') return;

  for (const call of calls) {
    if (call.status !== 'offer') continue;
    try {
      await sock.rejectCall(call.id, call.from);
      if (mode === 'block') {
        await sock.updateBlockStatus(call.from, 'block');
      }
      log.warn('anticall', `Rejected call from +${numOf(call.from)} (${mode})`, sessionId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warn('anticall', msg, sessionId);
    }
  }
}

async function runCommand(ctx: {
  cmd: string;
  args: string[];
  from: string;
  isGroup: boolean;
  senderJid: string;
  senderNum: string;
  senderNumbers: string[];
  owner: boolean;
  raw: WAMessage;
  sock: WASocket;
  sessionId: string;
  settings: SessionSettingsStore;
  stats: SessionStats;
}): Promise<void> {
  const { cmd, args, from, isGroup, senderJid, senderNum, senderNumbers, owner, raw, sock, sessionId, settings, stats } = ctx;
  const P = settings.get('prefix') || '.';
  const argText = args.join(' ').trim();

  const reply = async (text: string, mentions?: string[]) => {
    if (settings.get('autoType')) {
      await sock.sendPresenceUpdate('composing', from).catch(() => {});
    } else if (settings.get('autoRecord')) {
      await sock.sendPresenceUpdate('recording', from).catch(() => {});
    }
    return sock.sendMessage(from, mentions ? { text, mentions } : { text }, { quoted: raw });
  };

  stats.commandsHandled += 1;
  stats.lastEventAt = new Date().toISOString();
  log.info('cmd', `${P}${cmd} by +${senderNum}`, sessionId);

  switch (cmd) {
    case 'menu':
    case 'help': {
      const categories = getActiveCategories();
      const sub = (args[0] || '').toLowerCase().trim();
      if (sub) {
        const idx = categories.findIndex(
          (c) => c.id === sub || c.name.toLowerCase() === sub || c.title.toLowerCase().includes(sub)
        );
        if (idx !== -1) {
          await sendCategoryPage(from, raw, sock, settings, sessionId, idx);
          return;
        }
      }
      await sendMainMenu(from, raw, sock, settings, sessionId);
      return;
    }

    case 'menu2':
    case 'help2': {
      await sendFullBannerMenu(from, raw, sock, settings, sessionId);
      return;
    }

    case 'allmenu':
    case 'fullmenu': {
      const sections = getActiveCategories().map((_, i) => buildCategoryText(i, settings)).join('\n\n────────────────\n\n');
      await reply(sections);
      return;
    }

    case 'ping': {
      const t0 = Date.now();
      const sent = await reply('Checking latency...');
      const ms = Date.now() - t0;
      if (sent?.key) {
        await sock
          .sendMessage(from, { text: `Pong! Latency: *${ms}ms*`, edit: sent.key })
          .catch(async () => {
            await reply(`Pong! Latency: *${ms}ms*`);
          });
      } else {
        await reply(`Pong! Latency: *${ms}ms*`);
      }
      return;
    }

    case 'alive': {
      const botName = settings.get('botName') || '𝐒𝚳𝚰𝐋𝚵 𝚳𝐃';
      await reply(
        `*${botName}* is online.\nPrefix: \`${P}\`\nMode: ${settings.get('public') ? 'Public' : 'Self'} (${settings.get('workMode')})\nAI Auto-Chat: ${settings.get('autoReply')}`
      );
      return;
    }

    case 'owner': {
      const owners = settings.get('owners');
      await reply(`Session Owner: +${owners[0] || sessionId}`);
      return;
    }

    case 'settings':
    case 'config': {
      if (!owner) return void reply('Owner only command.');
      const s = settings.all();
      await reply(
        [
          `*${s.botName}* Configuration`,
          `• Prefix: \`${s.prefix}\``,
          `• Access: ${s.public ? 'Public' : 'Self'}`,
          `• Scope: ${s.workMode}`,
          `• AI Auto-Chat: ${s.autoReply}`,
          `• Status View / Like: ${s.autoStatusView ? 'On' : 'Off'} / ${s.autoStatusLike ? 'On' : 'Off'}`,
          `• Anti-Delete: ${s.antidelete.enabled ? s.antidelete.mode : 'Off'}`,
          `• Anti-Call: ${s.antiCall}`,
          `• Always Online: ${s.alwaysOnline ? 'On' : 'Off'}`,
        ].join('\n')
      );
      return;
    }

    case 'public': {
      if (!owner) return void reply('Owner only command.');
      settings.set('public', true);
      await reply('Bot set to *Public* mode.');
      return;
    }

    case 'self': {
      if (!owner) return void reply('Owner only command.');
      settings.set('public', false);
      await reply('Bot set to *Self* mode (owner & sudo only).');
      return;
    }

    case 'mode': {
      if (!owner) return void reply('Owner only command.');
      const m = (args[0] || '').toLowerCase() as WorkMode;
      if (!['all', 'gc', 'dm'].includes(m)) {
        return void reply(`Usage: \`${P}mode <all|gc|dm>\``);
      }
      settings.set('workMode', m);
      await reply(`Work mode set to *${m}*.`);
      return;
    }

    case 'setprefix': {
      if (!owner) return void reply('Owner only command.');
      if (!argText) return void reply(`Usage: \`${P}setprefix <char>\``);
      const next = argText.slice(0, 3);
      settings.set('prefix', next);
      await reply(`Prefix updated to \`${next}\`.`);
      return;
    }

    case 'setbotname': {
      if (!owner) return void reply('Owner only command.');
      if (!argText) return void reply(`Usage: \`${P}setbotname <name>\``);
      settings.set('botName', argText.slice(0, 48));
      await reply(`Bot name updated to *${argText.slice(0, 48)}*.`);
      return;
    }

    case 'addsudo':
    case 'delsudo': {
      if (!owner) return void reply('Owner only command.');
      const list = await resolveTargetPhoneNumbers(sock, from, isGroup, raw, args);
      if (!list.length) return void reply(`Usage: \`${P}${cmd} <number or @mention>\``);
      const current = new Set(settings.get('sudo'));
      for (const n of list) {
        if (cmd === 'addsudo') current.add(n);
        else current.delete(n);
      }
      settings.set('sudo', [...current]);
      await reply(`Sudo list updated (${current.size} total).`);
      return;
    }

    case 'listsudo': {
      if (!owner) return void reply('Owner only command.');
      const sudo = settings.get('sudo');
      await reply(sudo.length ? `Sudo numbers:\n${sudo.map((n) => `• +${n}`).join('\n')}` : 'No sudo numbers configured.');
      return;
    }

    case 'ban':
    case 'unban': {
      if (!owner) return void reply('Owner only command.');
      const list = await resolveTargetPhoneNumbers(sock, from, isGroup, raw, args);
      if (!list.length) return void reply(`Usage: \`${P}${cmd} <number or @mention>\``);
      const current = new Set(settings.get('banned'));
      for (const n of list) {
        if (cmd === 'ban') current.add(n);
        else current.delete(n);
      }
      settings.set('banned', [...current]);
      await reply(`Banned list updated (${current.size} total).`);
      return;
    }

    case 'resetsettings': {
      if (!owner) return void reply('Owner only command.');
      settings.reset();
      await reply('Session settings restored to defaults.');
      return;
    }

    // ─── OWNER & ACCOUNT ────────────────────────────────────────
    case 'vv2':
    case 'save':
    case 'vvdm': {
      if (!owner) return void reply('Owner only command.');
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      if (!quoted) return void reply('Reply to a view-once image, video, or audio.');
      const img = quoted.imageMessage;
      const vid = quoted.videoMessage;
      const aud = quoted.audioMessage;
      if (!img && !vid && !aud) return void reply('Quoted message is not a view-once image, video, or audio.');
      try {
        const mediaMsg = {
          key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
          message: quoted,
        } as WAMessage;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const ownerDm = `${sessionId}@s.whatsapp.net`;
        const srcTag = `Saved View-Once from ${isGroup ? `group ${from}` : `+${numOf(ctx?.participant || from)}`}`;
        if (img) {
          await sock.sendMessage(ownerDm, { image: buf, caption: img.caption ? `${srcTag}\n\n${img.caption}` : srcTag });
        } else if (vid) {
          await sock.sendMessage(ownerDm, { video: buf, caption: vid.caption ? `${srcTag}\n\n${vid.caption}` : srcTag });
        } else if (aud) {
          await sock.sendMessage(ownerDm, {
            audio: buf,
            mimetype: aud.mimetype || 'audio/ogg; codecs=opus',
            ptt: Boolean(aud.ptt),
          });
        }
        await sock.sendMessage(from, { react: { text: '✅', key: raw.key } }).catch(() => {});
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Failed to capture view-once media: ${msg}`);
      }
      return;
    }

    case 'block':
    case 'unblock': {
      if (!owner) return void reply('Owner only command.');
      const targets = resolveTargets(raw, args);
      const target = targets[0] || (!isGroup ? from : '');
      if (!target) return void reply(`Usage: \`${P}${cmd} <@user or number>\``);
      try {
        await sock.updateBlockStatus(target, cmd);
        await reply(`${cmd === 'block' ? 'Blocked' : 'Unblocked'} +${numOf(target)}.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not ${cmd} user: ${msg}`);
      }
      return;
    }

    case 'setbio':
    case 'setstatus': {
      if (!owner) return void reply('Owner only command.');
      if (!argText) return void reply(`Usage: \`${P}setbio <text>\``);
      try {
        await sock.updateProfileStatus(argText.slice(0, 139));
        await reply(`WhatsApp bio updated to:\n${argText.slice(0, 139)}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update bio: ${msg}`);
      }
      return;
    }

    case 'setpp': {
      if (!owner) return void reply('Owner only command.');
      const ctx = extractContextInfo(raw.message);
      const direct = unwrapMessage(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const imgMsg = quoted?.imageMessage ? quoted : direct?.imageMessage ? direct : null;
      if (!imgMsg) return void reply('Send or reply to an image to set the bot profile picture.');
      try {
        const mediaMsg = quoted?.imageMessage
          ? ({
              key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
              message: quoted,
            } as WAMessage)
          : raw;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const ownJid = jidNormalizedUser(sock.user?.id || `${sessionId}@s.whatsapp.net`);
        await sock.updateProfilePicture(ownJid, buf);
        await reply('Profile picture updated.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update profile picture: ${msg}`);
      }
      return;
    }

    case 'join': {
      if (!owner) return void reply('Owner only command.');
      if (!argText) return void reply(`Usage: \`${P}join https://chat.whatsapp.com/<code>\``);
      const codeMatch = argText.match(/chat\.whatsapp\.com\/([0-9A-Za-z_-]{10,})/i);
      const code = codeMatch?.[1] || argText.replace(/[^0-9A-Za-z_-]/g, '');
      if (!code || code.length < 10) return void reply('Provide a valid WhatsApp group invite link or code.');
      try {
        const gid = await sock.groupAcceptInvite(code);
        await reply(`Joined group${gid ? `: ${gid}` : '.'}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not join group: ${msg}`);
      }
      return;
    }

    case 'system':
    case 'uptime':
    case 'runtime': {
      const procSec = Math.floor(process.uptime());
      const hostSec = Math.floor(os.uptime());
      const fmtDur = (sec: number) => {
        const d = Math.floor(sec / 86400);
        const h = Math.floor((sec % 86400) / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        return [d ? `${d}d` : '', h ? `${h}h` : '', m ? `${m}m` : '', `${s}s`].filter(Boolean).join(' ');
      };
      const totalMb = Math.round(os.totalmem() / 1048576);
      const freeMb = Math.round(os.freemem() / 1048576);
      const rssMb = Math.round(process.memoryUsage().rss / 1048576);
      const load = os.loadavg()[0]?.toFixed(2) || '0.00';
      await reply(
        [
          `*${settings.get('botName') || '𝐒𝚳𝚰𝐋𝚵 𝚳𝐃'} System Status*`,
          `• Bot Uptime: *${fmtDur(procSec)}*`,
          `• Host Uptime: ${fmtDur(hostSec)}`,
          `• Node.js: ${process.version} (${os.platform()} ${os.arch()})`,
          `• Process RAM: ${rssMb} MB`,
          `• System RAM: ${totalMb - freeMb}/${totalMb} MB`,
          `• CPU: ${os.cpus().length} core(s) · Load ${load}`,
          `• Session Stats: ${stats.commandsHandled} cmds · ${stats.messagesSeen} msgs`,
        ].join('\n')
      );
      return;
    }

    case 'bc':
    case 'broadcast': {
      if (!owner) return void reply('Owner only command.');
      if (!argText) return void reply(`Usage: \`${P}bc <announcement>\``);
      try {
        const groups = await sock.groupFetchAllParticipating();
        const jids = Object.keys(groups).filter((j) => j.endsWith('@g.us'));
        if (!jids.length) return void reply('No joined groups found.');
        await reply(`Broadcasting to *${jids.length}* group(s)...`);
        let sent = 0;
        for (const gid of jids) {
          try {
            await sock.sendMessage(gid, { text: `*Broadcast Notice*\n\n${argText}` });
            sent += 1;
          } catch {
            // continue remaining groups
          }
          await new Promise((r) => setTimeout(r, 450));
        }
        await reply(`Broadcast complete: sent to *${sent}/${jids.length}* group(s).`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Broadcast failed: ${msg}`);
      }
      return;
    }

    case 'listgc':
    case 'groups': {
      if (!owner) return void reply('Owner only command.');
      try {
        const groups = await sock.groupFetchAllParticipating();
        const list = Object.values(groups);
        if (!list.length) return void reply('No joined groups found.');
        const lines = list.slice(0, 40).map((g, i) => `${i + 1}. *${g.subject}* (${g.participants.length})\n   ${g.id}`);
        await reply(`*Joined Groups (${list.length})*\n\n${lines.join('\n')}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not list groups: ${msg}`);
      }
      return;
    }

    case 'setname':
    case 'setpushname': {
      if (!owner) return void reply('Owner only command.');
      if (!argText) return void reply(`Usage: \`${P}setname <display name>\``);
      try {
        await sock.updateProfileName(argText.slice(0, 25));
        await reply(`WhatsApp display name updated to *${argText.slice(0, 25)}*.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update display name: ${msg}`);
      }
      return;
    }

    case 'jid': {
      const targets = resolveTargets(raw, args);
      await reply(targets[0] || from);
      return;
    }

    case 'whois':
    case 'userinfo': {
      const targets = resolveTargets(raw, args);
      const target = targets[0] || senderJid;
      let bioText = 'Hidden or not set';
      try {
        const statusRes = await sock.fetchStatus(target);
        const entry = Array.isArray(statusRes) ? statusRes[0] : statusRes;
        const bio = (entry as { status?: { status?: string } | string } | undefined)?.status;
        if (typeof bio === 'string' && bio.trim()) bioText = bio.trim();
        else if (bio && typeof bio === 'object' && bio.status) bioText = String(bio.status);
      } catch {
        // hidden privacy
      }
      const caption = [
        `*User Info*`,
        `• Number: +${numOf(target)}`,
        `• JID: ${target}`,
        `• Bio: ${bioText}`,
      ].join('\n');
      try {
        const dpUrl = await sock.profilePictureUrl(target, 'image');
        if (dpUrl) {
          await sock.sendMessage(from, { image: { url: dpUrl }, caption }, { quoted: raw });
          return;
        }
      } catch {
        // hidden dp
      }
      await reply(caption);
      return;
    }

    case 'autoread': {
      if (!owner) return void reply('Owner only command.');
      const on = parseSwitch(args[0]);
      if (on === null) return void reply(`Usage: \`${P}autoread <on|off>\``);
      settings.set('autoRead', on);
      await reply(`Auto-read turned *${on ? 'on' : 'off'}*.`);
      return;
    }

    case 'react': {
      if (!owner) return void reply('Owner only command.');
      const ctx = extractContextInfo(raw.message);
      const emoji = args[0] || '❤️';
      if (!ctx?.stanzaId) return void reply(`Reply to a message with \`${P}react 🔥\`.`);
      await sock
        .sendMessage(from, {
          react: {
            text: emoji,
            key: {
              remoteJid: from,
              fromMe: Boolean(ctx.participant && getOwnNumbers(sock).includes(numOf(ctx.participant))),
              id: ctx.stanzaId,
              ...(ctx.participant ? { participant: ctx.participant } : {}),
            },
          },
        })
        .catch(() => {});
      return;
    }

    case 'pin':
    case 'unpin': {
      if (!owner) return void reply('Owner only command.');
      try {
        await sock.chatModify({ pin: cmd === 'pin' }, from);
        await reply(`Chat ${cmd === 'pin' ? 'pinned' : 'unpinned'}.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not ${cmd} chat: ${msg}`);
      }
      return;
    }

    case 'archive':
    case 'unarchive': {
      if (!owner) return void reply('Owner only command.');
      try {
        await sock.chatModify(
          {
            archive: cmd === 'archive',
            lastMessages: [
              {
                key: raw.key,
                messageTimestamp: Number(raw.messageTimestamp || Math.floor(Date.now() / 1000)),
              },
            ],
          },
          from
        );
        await reply(`Chat ${cmd === 'archive' ? 'archived' : 'unarchived'}.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not ${cmd} chat: ${msg}`);
      }
      return;
    }

    // ─── AI & SMART ─────────────────────────────────────────────
    case 'ai': {
      const quoted = extractText(extractContextInfo(raw.message)?.quotedMessage);
      const prompt = argText || quoted;
      if (!prompt) return void reply(`Usage: \`${P}ai <your question>\``);
      try {
        const answer = await getActiveAiClient().askGeminiPrompt(prompt, settings.get('chatPersona'));
        stats.aiReplies += 1;
        await reply(answer);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`AI request failed: ${msg}`);
      }
      return;
    }

    case 'chatbot':
    case 'autochat': {
      if (!owner) return void reply('Owner only command.');
      const sub = (args[0] || '').toLowerCase();
      if (!sub || sub === 'status') {
        await reply(
          [
            `*AI Auto-Chat*`,
            `Mode: *${settings.get('autoReply')}*`,
            `Triggers: ${settings.get('chatTriggers').join(', ') || 'none'}`,
            '',
            `Modes: \`off\`, \`dm\`, \`mention\`, \`reply\`, \`trigger\`, \`all\``,
            `Extras: \`${P}chatbot persona <text>\`, \`${P}chatbot trigger <w1,w2>\`, \`${P}chatbot reset\``,
          ].join('\n')
        );
        return;
      }
      if (sub === 'reset') {
        getActiveAiClient().clearChatHistory(sessionId, from);
        await reply('Chat memory cleared for this chat.');
        return;
      }
      if (sub === 'persona') {
        const persona = args.slice(1).join(' ').trim();
        if (!persona) return void reply(`Usage: \`${P}chatbot persona <instructions>\``);
        settings.set('chatPersona', persona.slice(0, 350));
        await reply(`Persona updated.`);
        return;
      }
      if (sub === 'trigger') {
        const words = args
          .slice(1)
          .join(' ')
          .split(',')
          .map((w) => w.trim().toLowerCase())
          .filter(Boolean);
        if (!words.length) return void reply(`Usage: \`${P}chatbot trigger bot,hey,help\``);
        settings.set('chatTriggers', words);
        await reply(`Triggers set: ${words.join(', ')}`);
        return;
      }
      if (!['off', 'dm', 'mention', 'reply', 'trigger', 'all'].includes(sub)) {
        return void reply('Use one of: `off`, `dm`, `mention`, `reply`, `trigger`, `all`.');
      }
      settings.set('autoReply', sub as AutoChatMode);
      await reply(`AI auto-chat mode set to *${sub}*.`);
      return;
    }

    case 'trt':
    case 'translate': {
      const lang = args[0];
      const quoted = extractText(extractContextInfo(raw.message)?.quotedMessage);
      const body = args.slice(1).join(' ').trim() || quoted;
      if (!lang || !body) return void reply(`Usage: \`${P}trt <language> <text>\``);
      try {
        const out = await getActiveAiClient().translateText(lang, body);
        await reply(out || 'Could not translate.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Translation failed: ${msg}`);
      }
      return;
    }

    case 'summarize':
    case 'tldr': {
      const quoted = extractText(extractContextInfo(raw.message)?.quotedMessage);
      const body = argText || quoted;
      if (!body) return void reply(`Usage: \`${P}summarize <text or reply to message>\``);
      try {
        const out = await getActiveAiClient().summarizeText(body);
        await reply(out);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Summary failed: ${msg}`);
      }
      return;
    }

    case 'vision':
    case 'analyze':
    case 'ocr': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const direct = unwrapMessage(raw.message);
      const targetMsg = quoted?.imageMessage ? quoted : direct?.imageMessage ? direct : null;
      if (!targetMsg?.imageMessage) {
        return void reply(`Send or reply to an image with \`${P}vision [question]\`.`);
      }
      try {
        const mediaMsg = quoted?.imageMessage
          ? ({
              key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
              message: quoted,
            } as WAMessage)
          : raw;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const out = await getActiveAiClient().analyzeImageBuffer(
          buf,
          targetMsg.imageMessage.mimetype || 'image/jpeg',
          argText
        );
        await reply(out);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Vision analysis failed: ${msg}`);
      }
      return;
    }

    case 'code': {
      const quoted = extractText(extractContextInfo(raw.message)?.quotedMessage);
      const prompt = argText || quoted;
      if (!prompt) return void reply(`Usage: \`${P}code <describe what you need>\``);
      try {
        const out = await getActiveAiClient().generateCodeHelp(prompt);
        await reply(out);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Code generation failed: ${msg}`);
      }
      return;
    }

    // ─── GROUP MANAGEMENT ───────────────────────────────────────
    case 'kick':
    case 'remove':
    case 'promote':
    case 'demote': {
      if (!isGroup) return void reply('This command works in groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      const targets = resolveTargets(raw, args);
      if (!targets.length) return void reply(`Mention, reply to, or type a phone number.`);
      const action = cmd === 'promote' ? 'promote' : cmd === 'demote' ? 'demote' : 'remove';
      const protectedSet = new Set([...settings.get('owners').map(numOf), ...settings.get('sudo').map(numOf)]);
      const done: string[] = [];
      for (const jid of targets) {
        if (action === 'remove' && protectedSet.has(numOf(jid))) continue;
        await sock.groupParticipantsUpdate(from, [jid], action).catch(() => {});
        done.push(jid);
      }
      if (done.length) {
        await reply(`Updated ${done.map((j) => `@${numOf(j)}`).join(', ')} (${action}).`, done);
      }
      return;
    }

    case 'add': {
      if (!isGroup) return void reply('This command works in groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      const nums = args.map((a) => a.replace(/\D/g, '')).filter((n) => n.length >= 7);
      if (!nums.length) return void reply(`Usage: \`${P}add <number>\``);
      try {
        const res = await sock.groupParticipantsUpdate(
          from,
          nums.map((n) => `${n}@s.whatsapp.net`),
          'add'
        );
        const lines = (Array.isArray(res) ? res : []).map((r) => {
          const code = String(r.status || '');
          const n = numOf(r.jid);
          if (code === '200') return `• +${n}: Added`;
          if (code === '409') return `• +${n}: Already in group`;
          if (code === '403') return `• +${n}: Privacy settings blocked direct add (send invite link)`;
          return `• +${n}: Status ${code || 'done'}`;
        });
        await reply(lines.length ? lines.join('\n') : `Attempted to add ${nums.length} member(s).`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not add member(s): ${msg}`);
      }
      return;
    }

    case 'open':
    case 'close': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      try {
        await sock.groupSettingUpdate(from, cmd === 'open' ? 'not_announcement' : 'announcement');
        await reply(cmd === 'open' ? 'Group opened for all members.' : 'Group closed (admins only).');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update group setting: ${msg}`);
      }
      return;
    }

    case 'mute':
    case 'lockchat': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      const mins = Math.min(1440, Math.max(1, Math.round(Number(args[0]) || 0)));
      if (!args[0] || !Number.isFinite(Number(args[0])) || Number(args[0]) < 1) {
        return void reply(`Usage: \`${P}mute <minutes>\` (1–1440)`);
      }
      try {
        await sock.groupSettingUpdate(from, 'announcement');
        const mKey = `${sessionId}:${from}`;
        const existingTimer = muteTimers.get(mKey);
        if (existingTimer) clearTimeout(existingTimer);
        const timer = setTimeout(async () => {
          muteTimers.delete(mKey);
          try {
            await sock.groupSettingUpdate(from, 'not_announcement');
            await sock.sendMessage(from, { text: `Group automatically unmuted after ${mins} minute(s).` });
          } catch {
            // ignore if bot left/demoted
          }
        }, mins * 60 * 1000);
        timer.unref();
        muteTimers.set(mKey, timer);
        await reply(`Group muted for *${mins} minute(s)* (admins only).`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not mute group: ${msg}`);
      }
      return;
    }

    case 'unmute': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      const mKey = `${sessionId}:${from}`;
      const existingTimer = muteTimers.get(mKey);
      if (existingTimer) {
        clearTimeout(existingTimer);
        muteTimers.delete(mKey);
      }
      try {
        await sock.groupSettingUpdate(from, 'not_announcement');
        await reply('Group unmuted for all members.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not unmute group: ${msg}`);
      }
      return;
    }

    case 'poll': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      const parts = argText.split('|').map((p) => p.trim()).filter(Boolean);
      if (parts.length < 3) {
        return void reply(`Usage: \`${P}poll Question | Option 1 | Option 2 | Option 3\``);
      }
      const [name, ...values] = parts;
      try {
        await sock.sendMessage(from, {
          poll: {
            name: name.slice(0, 255),
            values: values.slice(0, 12).map((v) => v.slice(0, 100)),
            selectableCount: 1,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not create poll: ${msg}`);
      }
      return;
    }

    case 'setgcpp': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      const ctx = extractContextInfo(raw.message);
      const direct = unwrapMessage(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const imgMsg = quoted?.imageMessage ? quoted : direct?.imageMessage ? direct : null;
      if (!imgMsg) return void reply('Send or reply to an image to set the group photo.');
      try {
        const mediaMsg = quoted?.imageMessage
          ? ({
              key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
              message: quoted,
            } as WAMessage)
          : raw;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        await sock.updateProfilePicture(from, buf);
        await reply('Group profile photo updated.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update group photo: ${msg}`);
      }
      return;
    }

    case 'requests': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      try {
        const pending = await sock.groupRequestParticipantsList(from);
        if (!pending.length) return void reply('No pending join requests.');
        const lines = pending.map((r, i) => `${i + 1}. +${numOf(r.jid)} (${r.request_method || 'invite'})`);
        await reply(`*Pending Join Requests (${pending.length})*\n${lines.join('\n')}\n\nUse \`${P}approveall\` to approve all.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not fetch join requests: ${msg}`);
      }
      return;
    }

    case 'approveall': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      try {
        const pending = await sock.groupRequestParticipantsList(from);
        const jids = pending.map((r) => r.jid).filter(Boolean);
        if (!jids.length) return void reply('No pending join requests to approve.');
        await sock.groupRequestParticipantsUpdate(from, jids, 'approve');
        await reply(`Approved *${jids.length}* pending join request(s).`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not approve requests: ${msg}`);
      }
      return;
    }

    case 'disappear':
    case 'ephemeral': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      const val = (args[0] || '').toLowerCase();
      const map: Record<string, number> = { off: 0, '0': 0, '24h': 86400, '1d': 86400, '7d': 604800, '90d': 7776000 };
      if (!(val in map)) {
        return void reply(`Usage: \`${P}disappear <off|24h|7d|90d>\``);
      }
      try {
        await sock.groupToggleEphemeral(from, map[val]);
        await reply(val === 'off' || val === '0' ? 'Disappearing messages turned *off*.' : `Disappearing messages set to *${val}*.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update disappearing timer: ${msg}`);
      }
      return;
    }

    case 'joinapproval': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      const on = parseSwitch(args[0]);
      if (on === null) return void reply(`Usage: \`${P}joinapproval <on|off>\``);
      try {
        await sock.groupJoinApprovalMode(from, on ? 'on' : 'off');
        await reply(`Admin join approval turned *${on ? 'on' : 'off'}*.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update join approval mode: ${msg}`);
      }
      return;
    }

    case 'addmode':
    case 'memberadd': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      const m = (args[0] || '').toLowerCase();
      if (!['admins', 'all'].includes(m)) return void reply(`Usage: \`${P}addmode <admins|all>\``);
      try {
        await sock.groupMemberAddMode(from, m === 'admins' ? 'admin_add' : 'all_member_add');
        await reply(`Group member add mode set to *${m}*.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update add mode: ${msg}`);
      }
      return;
    }

    case 'tagall':
    case 'everyone':
    case 'all':
    case 'hidetag': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      const meta = await sock.groupMetadata(from);
      const mentions = meta.participants.map((p) => p.id);
      if (cmd === 'hidetag') {
        await sock.sendMessage(from, { text: argText || 'Attention everyone.', mentions });
      } else {
        const list = mentions.map((j) => `• @${numOf(j)}`).join('\n');
        await sock.sendMessage(from, { text: `${argText ? `${argText}\n\n` : ''}${list}`, mentions });
      }
      return;
    }

    case 'admins': {
      if (!isGroup) return void reply('Groups only.');
      const meta = await sock.groupMetadata(from);
      const admins = meta.participants.filter((p) => p.admin).map((p) => p.id);
      await reply(`*Group Admins (${admins.length})*\n${admins.map((j) => `• @${numOf(j)}`).join('\n')}`, admins);
      return;
    }

    case 'gcinfo':
    case 'groupinfo': {
      if (!isGroup) return void reply('Groups only.');
      const meta = await sock.groupMetadata(from);
      const al = settings.get('antilink')[from]?.mode || 'off';
      const wel = settings.get('welcome')[from] ? 'On' : 'Off';
      await reply(
        `*${meta.subject}*\nMembers: ${meta.participants.length}\nAntilink: ${al}\nWelcome: ${wel}\nID: ${from}`
      );
      return;
    }

    case 'link': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      try {
        const code = await sock.groupInviteCode(from);
        await reply(`https://chat.whatsapp.com/${code}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not fetch group link: ${msg}`);
      }
      return;
    }

    case 'resetlink':
    case 'revoke': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      try {
        const code = await sock.groupRevokeInvite(from);
        await reply(`Link reset: https://chat.whatsapp.com/${code}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not reset group link: ${msg}`);
      }
      return;
    }

    case 'setgcname': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      if (!argText) return void reply(`Usage: \`${P}setgcname <name>\``);
      try {
        await sock.groupUpdateSubject(from, argText.slice(0, 100));
        await reply('Group subject updated.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update group name: ${msg}`);
      }
      return;
    }

    case 'setdesc': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      if (!(await isBotGroupAdmin(sock, from))) return void reply('Make the bot a group admin first.');
      try {
        await sock.groupUpdateDescription(from, argText);
        await reply('Group description updated.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not update group description: ${msg}`);
      }
      return;
    }

    case 'welcome':
    case 'goodbye': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      const on = parseSwitch(args[0]);
      if (on === null) return void reply(`Usage: \`${P}${cmd} <on|off>\``);
      const map = { ...settings.get(cmd) };
      map[from] = on;
      settings.set(cmd, map);
      await reply(`${cmd} messages turned *${on ? 'on' : 'off'}* for this group.`);
      return;
    }

    case 'antilink': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      const mode = (args[0] || '').toLowerCase() as AntiLinkMode;
      if (!['off', 'del', 'warn', 'kick'].includes(mode)) {
        return void reply(`Usage: \`${P}antilink <off|del|warn|kick>\``);
      }
      const map = { ...settings.get('antilink') };
      map[from] = { mode, limit: 3 };
      settings.set('antilink', map);
      await reply(`Group antilink set to *${mode}*.`);
      return;
    }

    case 'setwarnlimit':
    case 'warnlimit': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      const limit = Math.round(Number(args[0]));
      if (!Number.isFinite(limit) || limit < 2 || limit > 10) {
        return void reply(`Usage: \`${P}setwarnlimit <2-10>\``);
      }
      const limitsMap = { ...(settings.get('warnLimits') ?? {}) };
      limitsMap[from] = limit;
      settings.set('warnLimits', limitsMap);
      await reply(`Group warning limit set to *${limit}*.`);
      return;
    }

    case 'warn':
    case 'unwarn':
    case 'warns':
    case 'checkwarn':
    case 'resetwarn': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) return void reply('Group admins only.');
      const targets = resolveTargets(raw, args);
      if (!targets.length) return void reply('Mention or reply to a user.');
      const targetJid = targets[0];
      const phoneNums = await resolveTargetPhoneNumbers(sock, from, isGroup, raw, args);
      const tNum = phoneNums[0] || numOf(targetJid);
      const warnsMap = { ...settings.get('antilinkWarns') };
      const groupWarns = { ...(warnsMap[from] ?? {}) };
      const cur = groupWarns[tNum] ?? 0;
      const limit = settings.get('warnLimits')?.[from] || settings.get('antilink')[from]?.limit || 3;

      if (cmd === 'warns' || cmd === 'checkwarn') {
        await reply(`@${tNum} currently has ${cur}/${limit} warning(s).`, [targetJid]);
        return;
      }
      if (cmd === 'resetwarn') {
        delete groupWarns[tNum];
        settings.set('antilinkWarns', { ...warnsMap, [from]: groupWarns });
        await reply(`Cleared warnings for @${tNum}.`, [targetJid]);
        return;
      }
      if (cmd === 'unwarn') {
        groupWarns[tNum] = Math.max(0, cur - 1);
        settings.set('antilinkWarns', { ...warnsMap, [from]: groupWarns });
        await reply(`@${tNum} now has ${groupWarns[tNum]}/${limit} warning(s).`, [targetJid]);
        return;
      }
      const next = cur + 1;
      if (next >= limit) {
        const protectedSet = new Set([...settings.get('owners').map(numOf), ...settings.get('sudo').map(numOf)]);
        const botAdmin = await isBotGroupAdmin(sock, from);
        if (botAdmin && !protectedSet.has(tNum)) {
          delete groupWarns[tNum];
          settings.set('antilinkWarns', { ...warnsMap, [from]: groupWarns });
          await sock.groupParticipantsUpdate(from, [targetJid], 'remove').catch(() => {});
          await reply(`Removed @${tNum} after reaching ${limit}/${limit} warnings.`, [targetJid]);
          return;
        }
        groupWarns[tNum] = next;
        settings.set('antilinkWarns', { ...warnsMap, [from]: groupWarns });
        await reply(`Warned @${tNum} (${next}/${limit}).${!botAdmin ? ' Make bot admin to auto-kick.' : ''}`, [targetJid]);
        return;
      }
      groupWarns[tNum] = next;
      settings.set('antilinkWarns', { ...warnsMap, [from]: groupWarns });
      await reply(`Warned @${tNum} (${next}/${limit}).`, [targetJid]);
      return;
    }

    case 'idgc': {
      if (!isGroup) return void reply('Groups only.');
      await reply(from);
      return;
    }

    case 'leave': {
      if (!isGroup) return void reply('Groups only.');
      if (!owner) return void reply('Owner only command.');
      await reply('Leaving group.');
      await sock.groupLeave(from).catch(() => {});
      return;
    }

    // ─── MEDIA & STICKERS (Author locked: 𝐒𝚳𝚰𝐋𝚵 𝚳𝚯𝐃𝐙) ───────────
    case 'sticker':
    case 's': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const direct = unwrapMessage(raw.message);
      const holder = quoted?.imageMessage || quoted?.videoMessage || quoted?.stickerMessage
        ? quoted
        : direct?.imageMessage || direct?.videoMessage
          ? direct
          : null;
      const isFromQuote = holder === quoted;

      if (!holder) {
        return void reply(`Send or reply to an image, GIF, or short video with \`${P}sticker\`.`);
      }

      const mediaMsg = isFromQuote
        ? ({
            key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
            message: holder,
          } as WAMessage)
        : raw;

      try {
        if (holder.stickerMessage) {
          const buf = (await downloadMediaMessage(
            mediaMsg,
            'buffer',
            {},
            { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
          )) as Buffer;
          const branded = await attachStickerExif(buf, STICKER_AUTHOR, '');
          await sock.sendMessage(from, { sticker: branded }, { quoted: raw });
          return;
        }

        if (holder.videoMessage) {
          const sec = Number(holder.videoMessage.seconds || 0);
          if (sec > 15) {
            return void reply('Video is too long for a sticker (max 15 seconds).');
          }
          const buf = (await downloadMediaMessage(
            mediaMsg,
            'buffer',
            {},
            { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
          )) as Buffer;
          const webpBuf = await convertMediaToSticker(buf, 'video', holder.videoMessage.mimetype || 'video/mp4');
          await sock.sendMessage(from, { sticker: webpBuf }, { quoted: raw });
          return;
        }

        if (holder.imageMessage) {
          const buf = (await downloadMediaMessage(
            mediaMsg,
            'buffer',
            {},
            { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
          )) as Buffer;
          const webpBuf = await convertMediaToSticker(buf, 'image', holder.imageMessage.mimetype || 'image/jpeg');
          await sock.sendMessage(from, { sticker: webpBuf }, { quoted: raw });
          return;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Sticker conversion failed: ${msg}`);
      }
      return;
    }

    case 'circle':
    case 'round': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const direct = unwrapMessage(raw.message);
      const holder = quoted?.imageMessage || quoted?.stickerMessage
        ? quoted
        : direct?.imageMessage
          ? direct
          : null;
      if (!holder) return void reply(`Send or reply to an image with \`${P}circle\`.`);
      try {
        const mediaMsg = holder === quoted
          ? ({
              key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
              message: holder,
            } as WAMessage)
          : raw;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const webpBuf = await createCircleSticker(buf);
        await sock.sendMessage(from, { sticker: webpBuf }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Circle sticker failed: ${msg}`);
      }
      return;
    }

    case 'toimg': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      if (!quoted?.stickerMessage) {
        return void reply(`Reply to a sticker with \`${P}toimg\`.`);
      }
      try {
        const mediaMsg = {
          key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
          message: quoted,
        } as WAMessage;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const pngBuf = await convertStickerToPng(buf);
        await sock.sendMessage(from, { image: pngBuf, caption: 'Converted to image.' }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not convert sticker: ${msg}`);
      }
      return;
    }

    case 'take':
    case 'steal': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      if (!quoted?.stickerMessage) {
        return void reply(`Reply to a sticker with \`${P}take\`.`);
      }
      try {
        const mediaMsg = {
          key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
          message: quoted,
        } as WAMessage;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const branded = await attachStickerExif(buf, STICKER_AUTHOR, '');
        await sock.sendMessage(from, { sticker: branded }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not re-brand sticker: ${msg}`);
      }
      return;
    }

    case 'meme': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const direct = unwrapMessage(raw.message);
      const holder = quoted?.imageMessage || quoted?.stickerMessage
        ? quoted
        : direct?.imageMessage
          ? direct
          : null;
      if (!holder) return void reply(`Send or reply to an image with \`${P}meme Top Text | Bottom Text\`.`);
      if (!argText) return void reply(`Usage: \`${P}meme Top Text | Bottom Text\``);
      const [topText = '', bottomText = ''] = argText.split('|').map((s) => s.trim());
      try {
        const mediaMsg = holder === quoted
          ? ({
              key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
              message: holder,
            } as WAMessage)
          : raw;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const out = await createMemeImage(buf, topText, bottomText);
        await sock.sendMessage(from, { image: out }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Meme creation failed: ${msg}`);
      }
      return;
    }

    case 'blur':
    case 'bw':
    case 'grayscale':
    case 'invert':
    case 'pixelate':
    case 'flipimg':
    case 'mirror':
    case 'rotate': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const direct = unwrapMessage(raw.message);
      const holder = quoted?.imageMessage || quoted?.stickerMessage
        ? quoted
        : direct?.imageMessage
          ? direct
          : null;
      if (!holder) return void reply(`Send or reply to an image with \`${P}${cmd}\`.`);
      const effect =
        cmd === 'grayscale' ? 'bw' : cmd === 'mirror' ? 'flipimg' : (cmd as 'blur' | 'bw' | 'invert' | 'pixelate' | 'flipimg' | 'rotate');
      const angle = Number(args[0]) || 90;
      try {
        const mediaMsg = holder === quoted
          ? ({
              key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
              message: holder,
            } as WAMessage)
          : raw;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const out = await transformImageEffect(buf, effect, angle);
        await sock.sendMessage(from, { image: out }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Image effect failed: ${msg}`);
      }
      return;
    }

    case 'tomp3':
    case 'toaudio':
    case 'tovn':
    case 'ptt':
    case 'toptt': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const media = quoted?.videoMessage || quoted?.audioMessage;
      if (!media) return void reply(`Reply to a video or audio message with \`${P}${cmd}\`.`);
      try {
        const mediaMsg = {
          key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
          message: quoted,
        } as WAMessage;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const mime = (media as { mimetype?: string }).mimetype || '';
        if (cmd === 'tomp3' || cmd === 'toaudio') {
          const mp3Buf = await convertVideoToAudioMp3(buf, mime);
          await sock.sendMessage(from, { audio: mp3Buf, mimetype: 'audio/mpeg', ptt: false }, { quoted: raw });
        } else {
          const oggBuf = await convertAudioToPttOpus(buf, mime);
          await sock.sendMessage(from, { audio: oggBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: raw });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Audio conversion failed: ${msg}`);
      }
      return;
    }

    case 'togif': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const direct = unwrapMessage(raw.message);
      const holder = quoted?.stickerMessage || quoted?.videoMessage
        ? quoted
        : direct?.videoMessage
          ? direct
          : null;
      if (!holder) return void reply(`Reply to an animated sticker or short video with \`${P}togif\`.`);
      try {
        const mediaMsg = holder === quoted
          ? ({
              key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
              message: holder,
            } as WAMessage)
          : raw;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const mp4Buf = await convertMediaToGifMp4(buf, Boolean(holder.stickerMessage));
        await sock.sendMessage(from, { video: mp4Buf, gifPlayback: true }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`GIF conversion failed: ${msg}`);
      }
      return;
    }

    case 'bass':
    case 'slow':
    case 'fast':
    case 'nightcore': {
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      const aud = quoted?.audioMessage || quoted?.videoMessage;
      if (!aud) return void reply(`Reply to an audio or voice note with \`${P}${cmd}\`.`);
      try {
        const mediaMsg = {
          key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
          message: quoted,
        } as WAMessage;
        const buf = (await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        )) as Buffer;
        const out = await applyAudioFilter(buf, cmd, (aud as { mimetype?: string }).mimetype || '');
        await sock.sendMessage(from, { audio: out, mimetype: 'audio/mpeg', ptt: Boolean(quoted?.audioMessage?.ptt) }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Audio filter failed: ${msg}`);
      }
      return;
    }

    // ─── DOWNLOADS ──────────────────────────────────────────────
    case 'play':
    case 'song':
    case 'music':
    case 'mp3':
    case 'playdoc':
    case 'audiodoc': {
      if (!argText) return void reply(`Usage: \`${P}${cmd} <song name or SoundCloud URL>\``);
      const asDoc = cmd === 'playdoc' || cmd === 'audiodoc';
      await reply(`Searching & downloading *${argText.slice(0, 60)}*...`);
      try {
        const track = await downloadSongAudio(argText);
        const infoCaption = [
          `*${track.title}*`,
          `Artist: ${track.artist}`,
          `Duration: ${formatDuration(track.durationSec)} · Source: ${track.source}`,
          track.sourceUrl,
        ].join('\n');

        if (asDoc) {
          await sock.sendMessage(
            from,
            {
              document: track.audioBuffer,
              mimetype: 'audio/mpeg',
              fileName: track.fileName,
              caption: infoCaption,
            },
            { quoted: raw }
          );
        } else {
          if (track.artworkUrl) {
            await sock
              .sendMessage(from, { image: { url: track.artworkUrl }, caption: infoCaption }, { quoted: raw })
              .catch(() => {});
          } else {
            await reply(infoCaption);
          }
          await sock.sendMessage(
            from,
            {
              audio: track.audioBuffer,
              mimetype: 'audio/mpeg',
              fileName: track.fileName,
              ptt: false,
            },
            { quoted: raw }
          );
        }
      } catch (err) {
        await reply(`Music download failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'tiktok':
    case 'tt':
    case 'ttdl': {
      if (!argText) return void reply(`Usage: \`${P}${cmd} <tiktok url>\``);
      await reply('Fetching TikTok video (no watermark)...');
      try {
        const res = await downloadTikTokMedia(argText, 'video');
        const caption = `*${res.title}*\nCreator: ${res.author}${res.durationSec ? ` · ${formatDuration(res.durationSec)}` : ''}`;
        await sock.sendMessage(from, { video: res.mediaBuffer, caption }, { quoted: raw });
      } catch (err) {
        await reply(`TikTok download failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'ttmp3':
    case 'tiktokaudio':
    case 'ttaudio': {
      if (!argText) return void reply(`Usage: \`${P}${cmd} <tiktok url>\``);
      await reply('Extracting TikTok audio...');
      try {
        const res = await downloadTikTokMedia(argText, 'audio');
        await sock.sendMessage(
          from,
          { audio: res.mediaBuffer, mimetype: 'audio/mpeg', fileName: res.fileName, ptt: false },
          { quoted: raw }
        );
      } catch (err) {
        await reply(`TikTok audio failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'yts':
    case 'ytsearch': {
      if (!argText) return void reply(`Usage: \`${P}${cmd} <search query>\``);
      try {
        const res = await searchYouTubeVideos(argText);
        if (res.thumbUrl) {
          await sock
            .sendMessage(from, { image: { url: res.thumbUrl }, caption: res.text }, { quoted: raw })
            .catch(() => reply(res.text));
        } else {
          await reply(res.text);
        }
      } catch (err) {
        await reply(`YouTube search failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'apk':
    case 'app': {
      if (!argText) return void reply(`Usage: \`${P}${cmd} <app name>\``);
      await reply(`Searching APK for *${argText.slice(0, 50)}*...`);
      try {
        const pkg = await downloadApkPackage(argText);
        const caption = [
          `*${pkg.name}* (v${pkg.version})`,
          `Package: \`${pkg.packageName}\``,
          `Source: ${pkg.source} · Size: ${pkg.sizeNote}`,
          pkg.summary,
          ...(pkg.apkBuffer ? [] : ['', `Download: ${pkg.downloadUrl}`]),
        ].join('\n');

        if (pkg.apkBuffer) {
          await sock.sendMessage(
            from,
            {
              document: pkg.apkBuffer,
              mimetype: 'application/vnd.android.package-archive',
              fileName: pkg.fileName,
              caption,
            },
            { quoted: raw }
          );
        } else {
          await reply(caption);
        }
      } catch (err) {
        await reply(`APK download failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'img':
    case 'image':
    case 'pic': {
      if (!argText) return void reply(`Usage: \`${P}${cmd} <search query>\``);
      try {
        const imgs = await searchAndDownloadImages(argText, 3);
        for (const [idx, item] of imgs.entries()) {
          await sock.sendMessage(
            from,
            {
              image: item.buffer,
              caption: idx === 0 ? `*${item.title}*\n${item.sourceUrl}` : item.title,
            },
            { quoted: raw }
          );
        }
      } catch (err) {
        await reply(`Image search failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    // ─── PRIVACY & AUTOMATION ───────────────────────────────────
    case 'autostatusview':
    case 'autostatuslike':
    case 'alwaysonline':
    case 'autotype':
    case 'autorecord': {
      if (!owner) return void reply('Owner only command.');
      const on = parseSwitch(args[0]);
      if (on === null) return void reply(`Usage: \`${P}${cmd} <on|off>\``);
      const keyMap = {
        autostatusview: 'autoStatusView',
        autostatuslike: 'autoStatusLike',
        alwaysonline: 'alwaysOnline',
        autotype: 'autoType',
        autorecord: 'autoRecord',
      } as const;
      const key = keyMap[cmd];
      settings.set(key, on);
      if (cmd === 'alwaysonline') syncAlwaysOnline(sessionId, sock, settings);
      await reply(`${cmd} turned *${on ? 'on' : 'off'}*.`);
      return;
    }

    case 'statusemoji': {
      if (!owner) return void reply('Owner only command.');
      if (!args.length) return void reply(`Usage: \`${P}statusemoji ❤️ 🔥 💯\``);
      settings.set('statusEmojis', args.slice(0, 8));
      await reply(`Status reaction emojis updated: ${args.slice(0, 8).join(' ')}`);
      return;
    }

    case 'antidelete':
    case 'antidel': {
      if (!owner) return void reply('Owner only command.');
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'off') {
        settings.set('antidelete', { enabled: false, mode: settings.get('antidelete').mode });
        return void reply('Anti-delete turned *off*.');
      }
      if (sub === 'chat' || sub === 'dm' || sub === 'on') {
        const mode: AntiDeleteMode = sub === 'dm' ? 'dm' : 'chat';
        settings.set('antidelete', { enabled: true, mode });
        return void reply(`Anti-delete enabled (*${mode}*).`);
      }
      await reply(`Usage: \`${P}antidelete <off|chat|dm>\``);
      return;
    }

    case 'anticall': {
      if (!owner) return void reply('Owner only command.');
      const sub = (args[0] || '').toLowerCase() as AntiCallMode;
      if (!['off', 'hang', 'block'].includes(sub)) {
        return void reply(`Usage: \`${P}anticall <off|hang|block>\``);
      }
      settings.set('antiCall', sub);
      await reply(`Anti-call set to *${sub}*.`);
      return;
    }

    case 'vv':
    case 'rvo': {
      if (!owner) return void reply('Owner only command.');
      const ctx = extractContextInfo(raw.message);
      const quoted = unwrapMessage(ctx?.quotedMessage);
      if (!quoted) return void reply('Reply to a view-once image, video, or audio.');
      const img = quoted.imageMessage;
      const vid = quoted.videoMessage;
      const aud = quoted.audioMessage;
      if (!img && !vid && !aud) return void reply('Quoted message is not a view-once image, video, or audio.');
      try {
        const mediaMsg = {
          key: { remoteJid: from, id: ctx?.stanzaId || raw.key.id || '', participant: ctx?.participant },
          message: quoted,
        } as WAMessage;
        const buf = await downloadMediaMessage(
          mediaMsg,
          'buffer',
          {},
          { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        );
        if (img) {
          await sock.sendMessage(from, { image: buf as Buffer, caption: img.caption || '' }, { quoted: raw });
        } else if (vid) {
          await sock.sendMessage(from, { video: buf as Buffer, caption: vid.caption || '' }, { quoted: raw });
        } else if (aud) {
          await sock.sendMessage(
            from,
            { audio: buf as Buffer, mimetype: aud.mimetype || 'audio/ogg; codecs=opus', ptt: Boolean(aud.ptt) },
            { quoted: raw }
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Failed to extract media: ${msg}`);
      }
      return;
    }

    case 'del':
    case 'delete': {
      if (!isGroup && !owner) return;
      const ctx = extractContextInfo(raw.message);
      if (!ctx?.stanzaId) return void reply('Reply to the message you want to delete.');
      const ownNums = getOwnNumbers(sock);
      const targetIsBot = !ctx.participant || ownNums.includes(numOf(ctx.participant));
      if (isGroup && !targetIsBot) {
        if (!owner && !(await isGroupAdmin(sock, from, senderNumbers))) {
          return void reply('Group admins only.');
        }
        if (!(await isBotGroupAdmin(sock, from))) {
          return void reply('Make the bot a group admin first.');
        }
      }
      try {
        await sock.sendMessage(from, {
          delete: {
            remoteJid: from,
            fromMe: targetIsBot,
            id: ctx.stanzaId,
            ...(ctx.participant ? { participant: ctx.participant } : {}),
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not delete message: ${msg}`);
      }
      return;
    }

    case 'getdp': {
      const targets = resolveTargets(raw, args);
      const target = targets[0] || (isGroup ? from : senderJid);
      try {
        const url = await sock.profilePictureUrl(target, 'image');
        if (url) {
          await sock.sendMessage(from, { image: { url }, caption: `Profile picture for ${numOf(target)}` }, { quoted: raw });
        } else {
          await reply('No profile picture available.');
        }
      } catch {
        await reply('Profile picture is hidden or unavailable.');
      }
      return;
    }

    // ─── SEARCH & LIVE INFO ─────────────────────────────────────
    case 'weather': {
      if (!argText) return void reply(`Usage: \`${P}weather <city>\``);
      try {
        await reply(await fetchWeather(argText));
      } catch (err) {
        await reply(`Weather lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'wiki': {
      if (!argText) return void reply(`Usage: \`${P}wiki <topic>\``);
      try {
        await reply(await fetchWikiSummary(argText));
      } catch (err) {
        await reply(`Wikipedia lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'define':
    case 'dict': {
      if (!argText) return void reply(`Usage: \`${P}define <word>\``);
      try {
        await reply(await fetchDictionary(args[0]));
      } catch (err) {
        await reply(`Dictionary lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'crypto': {
      if (!argText) return void reply(`Usage: \`${P}crypto <coin or ticker>\``);
      try {
        await reply(await fetchCrypto(argText));
      } catch (err) {
        await reply(`Crypto lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'fx':
    case 'currency': {
      const amount = Number(args[0]);
      const fromCur = args[1];
      const toCur = args[2];
      if (!Number.isFinite(amount) || amount <= 0 || !fromCur || !toCur) {
        return void reply(`Usage: \`${P}fx 100 USD KES\``);
      }
      try {
        await reply(await fetchCurrencyFx(amount, fromCur, toCur));
      } catch (err) {
        await reply(`Conversion failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'country': {
      if (!argText) return void reply(`Usage: \`${P}country <name>\``);
      try {
        await reply(await fetchCountryInfo(argText));
      } catch (err) {
        await reply(`Country lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'github':
    case 'gh': {
      if (!argText) return void reply(`Usage: \`${P}github <username>\``);
      try {
        await reply(await fetchGithubUser(args[0]));
      } catch (err) {
        await reply(`GitHub lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'lyrics': {
      if (!argText) return void reply(`Usage: \`${P}lyrics <song name>\``);
      try {
        await reply(await fetchLyrics(argText));
      } catch (err) {
        await reply(`Lyrics lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'anime':
    case 'manga': {
      if (!argText) return void reply(`Usage: \`${P}${cmd} <title>\``);
      try {
        const res = await fetchAnimeOrManga(argText, cmd === 'manga' ? 'MANGA' : 'ANIME');
        if (res.imageUrl) {
          await sock.sendMessage(from, { image: { url: res.imageUrl }, caption: res.text }, { quoted: raw });
        } else {
          await reply(res.text);
        }
      } catch (err) {
        await reply(`${cmd} lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'movie': {
      if (!argText) return void reply(`Usage: \`${P}movie <title>\``);
      try {
        const res = await fetchMovieInfo(argText);
        if (res.imageUrl) {
          await sock.sendMessage(from, { image: { url: res.imageUrl }, caption: res.text }, { quoted: raw });
        } else {
          await reply(res.text);
        }
      } catch (err) {
        await reply(`Movie lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'tv':
    case 'show': {
      if (!argText) return void reply(`Usage: \`${P}tv <show title>\``);
      try {
        const res = await fetchTvShowInfo(argText);
        if (res.imageUrl) {
          await sock.sendMessage(from, { image: { url: res.imageUrl }, caption: res.text }, { quoted: raw });
        } else {
          await reply(res.text);
        }
      } catch (err) {
        await reply(`TV lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'npm': {
      if (!argText) return void reply(`Usage: \`${P}npm <package>\``);
      try {
        await reply(await fetchNpmPackage(args[0]));
      } catch (err) {
        await reply(`npm lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'pypi': {
      if (!argText) return void reply(`Usage: \`${P}pypi <package>\``);
      try {
        await reply(await fetchPypiPackage(args[0]));
      } catch (err) {
        await reply(`PyPI lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'news':
    case 'technews': {
      try {
        await reply(await fetchTechNews());
      } catch (err) {
        await reply(`News fetch failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'urban':
    case 'ud': {
      if (!argText) return void reply(`Usage: \`${P}urban <slang>\``);
      try {
        await reply(await fetchUrbanDefinition(argText));
      } catch (err) {
        await reply(`Urban lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'bible': {
      if (!argText) return void reply(`Usage: \`${P}bible John 3:16\``);
      try {
        await reply(await fetchBibleVerse(argText));
      } catch (err) {
        await reply(`Bible lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'quran': {
      if (!argText) return void reply(`Usage: \`${P}quran 2:255\``);
      try {
        await reply(await fetchQuranAyah(argText));
      } catch (err) {
        await reply(`Quran lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    // ─── WEB & NETWORK ──────────────────────────────────────────
    case 'dns':
    case 'nslookup': {
      const host = (args[0] || '').replace(/^https?:\/\//i, '').split('/')[0];
      if (!host) return void reply(`Usage: \`${P}dns example.com\``);
      try {
        const [a, aaaa, mx, txt] = await Promise.all([
          dns.resolve4(host).catch(() => [] as string[]),
          dns.resolve6(host).catch(() => [] as string[]),
          dns.resolveMx(host).catch(() => []),
          dns.resolveTxt(host).catch(() => [] as string[][]),
        ]);
        const txtLines = txt.map((parts) => parts.join('')).slice(0, 4);
        await reply(
          [
            `*DNS for ${host}*`,
            `A: ${a.join(', ') || 'none'}`,
            `AAAA: ${aaaa.join(', ') || 'none'}`,
            `MX: ${mx.map((m) => `${m.exchange} (${m.priority})`).join(', ') || 'none'}`,
            `TXT: ${txtLines.length ? txtLines.join(' | ') : 'none'}`,
          ].join('\n')
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`DNS lookup failed: ${msg}`);
      }
      return;
    }

    case 'httpstatus':
    case 'headers': {
      const rawUrl = args[0];
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return void reply(`Usage: \`${P}${cmd} https://example.com\``);
      try {
        const parsed = new URL(rawUrl);
        await assertPublicHost(parsed.hostname);
        const t0 = Date.now();
        const res = await fetch(parsed.toString(), { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(8000) });
        const ms = Date.now() - t0;
        if (cmd === 'httpstatus') {
          await reply(`${parsed.toString()}\nStatus: *${res.status} ${res.statusText}* (${ms}ms)`);
        } else {
          const lines: string[] = [];
          res.headers.forEach((v, k) => {
            if (lines.length < 12) lines.push(`${k}: ${v}`);
          });
          await reply(`*Headers (${res.status})*\n${lines.join('\n')}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Request failed: ${msg}`);
      }
      return;
    }

    case 'ssl':
    case 'cert': {
      const host = (args[0] || '').replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
      if (!host) return void reply(`Usage: \`${P}ssl example.com\``);
      try {
        await assertPublicHost(host);
        const info = await new Promise<string>((resolve, reject) => {
          const socket = tls.connect(443, host, { servername: host, timeout: 6000 }, () => {
            const cert = socket.getPeerCertificate();
            socket.end();
            resolve(
              `*TLS Certificate: ${host}*\nSubject: ${cert.subject?.CN || host}\nIssuer: ${cert.issuer?.O || cert.issuer?.CN || 'Unknown'}\nValid From: ${cert.valid_from}\nValid To: ${cert.valid_to}`
            );
          });
          socket.on('timeout', () => {
            socket.destroy();
            reject(new Error('TLS connection timed out.'));
          });
          socket.on('error', reject);
        });
        await reply(info);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`TLS inspection failed: ${msg}`);
      }
      return;
    }

    case 'ipinfo':
    case 'ip': {
      const ip = (args[0] || '').trim();
      if (!ip || !/^[0-9a-fA-F:.]{3,45}$/.test(ip)) return void reply(`Usage: \`${P}ipinfo <ip-address>\``);
      try {
        const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
          signal: AbortSignal.timeout(7000),
        });
        const data = (await res.json()) as {
          success?: boolean;
          message?: string;
          country?: string;
          region?: string;
          city?: string;
          connection?: { org?: string; isp?: string };
        };
        if (data.success) {
          const org = data.connection?.org || data.connection?.isp || 'N/A';
          await reply(
            `*IP ${ip}*\nCountry: ${data.country || 'N/A'}\nRegion: ${data.region || 'N/A'}\nCity: ${data.city || 'N/A'}\nOrg: ${org}`
          );
          return;
        }
        return void reply(`IP lookup failed: ${data.message || 'Invalid IP'}`);
      } catch {
        await reply('IP lookup failed.');
      }
      return;
    }

    // ─── UTILITIES & FUN ────────────────────────────────────────
    case 'qr': {
      const textToEncode = argText || extractText(extractContextInfo(raw.message)?.quotedMessage);
      if (!textToEncode) return void reply(`Usage: \`${P}qr <text or url>\``);
      try {
        const buf = await QRCode.toBuffer(textToEncode, { width: 512, margin: 2 });
        await sock.sendMessage(from, { image: buf, caption: textToEncode.slice(0, 120) }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`QR generation failed: ${msg}`);
      }
      return;
    }

    case 'base64': {
      const op = (args[0] || '').toLowerCase();
      const quoted = extractText(extractContextInfo(raw.message)?.quotedMessage);
      const body = args.slice(1).join(' ') || quoted;
      if (!body || !['enc', 'dec'].includes(op)) {
        return void reply(`Usage: \`${P}base64 <enc|dec> <text>\``);
      }
      const out = op === 'enc'
        ? Buffer.from(body, 'utf8').toString('base64')
        : Buffer.from(body, 'base64').toString('utf8');
      await reply(out);
      return;
    }

    case 'hash': {
      const target = argText || extractText(extractContextInfo(raw.message)?.quotedMessage);
      if (!target) return void reply(`Usage: \`${P}hash <text>\``);
      const sha256 = crypto.createHash('sha256').update(target).digest('hex');
      const md5 = crypto.createHash('md5').update(target).digest('hex');
      await reply(`SHA-256:\n${sha256}\n\nMD5:\n${md5}`);
      return;
    }

    case 'morsecode': {
      const target = argText || extractText(extractContextInfo(raw.message)?.quotedMessage);
      if (!target) return void reply(`Usage: \`${P}morsecode <text>\``);
      const out = target
        .toUpperCase()
        .split('')
        .map((ch) => MORSE_MAP[ch] ?? ch)
        .join(' ');
      await reply(out);
      return;
    }

    case 'wordcount': {
      const target = argText || extractText(extractContextInfo(raw.message)?.quotedMessage);
      if (!target) return void reply(`Usage: \`${P}wordcount <text>\``);
      const words = target.trim().split(/\s+/).filter(Boolean).length;
      const chars = target.length;
      const lines = target.split('\n').length;
      await reply(`Words: *${words}*\nCharacters: *${chars}*\nLines: *${lines}*`);
      return;
    }

    case 'math':
    case 'solve': {
      if (!argText) return void reply(`Usage: \`${P}math (12 + 8) * 3\``);
      try {
        const res = safeEvalArithmetic(argText);
        await reply(`${argText} = *${res}*`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(msg);
      }
      return;
    }

    case 'password': {
      const len = Math.min(64, Math.max(8, Number(args[0]) || 16));
      const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
      let out = '';
      for (let i = 0; i < len; i++) {
        out += charset[crypto.randomInt(0, charset.length)];
      }
      await reply(out);
      return;
    }

    case '8ball': {
      if (!argText) return void reply(`Usage: \`${P}8ball <question>\``);
      await reply(EIGHT_BALL[Math.floor(Math.random() * EIGHT_BALL.length)]);
      return;
    }

    case 'truth': {
      await reply(TRUTHS[Math.floor(Math.random() * TRUTHS.length)]);
      return;
    }

    case 'dare': {
      await reply(DARES[Math.floor(Math.random() * DARES.length)]);
      return;
    }

    case 'rps': {
      const pick = (args[0] || '').toLowerCase();
      const choices = ['rock', 'paper', 'scissors'] as const;
      if (!choices.includes(pick as (typeof choices)[number])) {
        return void reply(`Usage: \`${P}rps <rock|paper|scissors>\``);
      }
      const botPick = choices[Math.floor(Math.random() * 3)];
      let outcome = 'Draw.';
      if (
        (pick === 'rock' && botPick === 'scissors') ||
        (pick === 'paper' && botPick === 'rock') ||
        (pick === 'scissors' && botPick === 'paper')
      ) {
        outcome = 'You win!';
      } else if (pick !== botPick) {
        outcome = 'Bot wins!';
      }
      await reply(`You: *${pick}*\nBot: *${botPick}*\n${outcome}`);
      return;
    }

    case 'short':
    case 'tinyurl': {
      const rawUrl = argText || extractText(extractContextInfo(raw.message)?.quotedMessage);
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        return void reply(`Usage: \`${P}short https://example.com/long-path\``);
      }
      try {
        const parsed = new URL(rawUrl.trim());
        await assertPublicHost(parsed.hostname);
        const out = await shortenUrl(parsed.toString());
        await reply(`Short Link:\n${out}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`Could not shorten URL: ${msg}`);
      }
      return;
    }

    case 'time':
    case 'worldtime': {
      if (!argText) return void reply(`Usage: \`${P}time <city>\``);
      try {
        await reply(await fetchWorldTime(argText));
      } catch (err) {
        await reply(`Time lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'uuid': {
      await reply(crypto.randomUUID());
      return;
    }

    case 'flip':
    case 'coin': {
      const side = crypto.randomInt(0, 2) === 0 ? 'Heads' : 'Tails';
      await reply(`Coin Flip: *${side}*`);
      return;
    }

    case 'dice':
    case 'roll': {
      const sides = Math.min(1000, Math.max(2, Math.round(Number(args[0]) || 6)));
      const roll = crypto.randomInt(1, sides + 1);
      await reply(`Rolled a d${sides}: *${roll}*`);
      return;
    }

    case 'trivia': {
      await reply(await fetchTriviaQuestion());
      return;
    }

    case 'ship': {
      const ctx = extractContextInfo(raw.message);
      const mentioned = ctx?.mentionedJid ?? [];
      let p1 = '';
      let p2 = '';
      const mentions: string[] = [];

      if (mentioned.length >= 2) {
        p1 = `@${numOf(mentioned[0])}`;
        p2 = `@${numOf(mentioned[1])}`;
        mentions.push(mentioned[0], mentioned[1]);
      } else if (mentioned.length === 1) {
        p1 = `@${senderNum}`;
        p2 = `@${numOf(mentioned[0])}`;
        mentions.push(senderJid, mentioned[0]);
      } else if (ctx?.quotedMessage && ctx.participant) {
        p1 = `@${senderNum}`;
        p2 = `@${numOf(ctx.participant)}`;
        mentions.push(senderJid, ctx.participant);
      } else if (args.length >= 2) {
        p1 = args[0];
        p2 = args.slice(1).join(' ');
      } else {
        return void reply(`Usage: \`${P}ship @user1 @user2\` or \`${P}ship Name1 Name2\``);
      }

      const pct = crypto.randomInt(1, 101);
      const filled = Math.round(pct / 10);
      const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
      const verdict =
        pct >= 85
          ? 'Perfect match!'
          : pct >= 60
            ? 'Strong chemistry.'
            : pct >= 35
              ? 'Could work with effort.'
              : 'Better as friends.';
      await reply(
        `*Compatibility Meter*\n${p1}  ×  ${p2}\n[${bar}] *${pct}%*\n${verdict}`,
        mentions.length ? mentions : undefined
      );
      return;
    }

    case 'quote': {
      await reply(QUOTES[Math.floor(Math.random() * QUOTES.length)]);
      return;
    }

    case 'fancy':
    case 'style': {
      const target = argText || extractText(extractContextInfo(raw.message)?.quotedMessage);
      if (!target) return void reply(`Usage: \`${P}fancy <text>\``);
      await reply(formatFancyText(target));
      return;
    }

    case 'remind':
    case 'reminder': {
      const mins = Math.round(Number(args[0]));
      const note = args.slice(1).join(' ').trim();
      if (!Number.isFinite(mins) || mins < 1 || mins > 1440 || !note) {
        return void reply(`Usage: \`${P}remind <minutes 1-1440> <message>\``);
      }
      let set = reminderTimers.get(sessionId);
      if (!set) {
        set = new Set();
        reminderTimers.set(sessionId, set);
      }
      const rTimer = setTimeout(async () => {
        reminderTimers.get(sessionId)?.delete(rTimer);
        await sock
          .sendMessage(
            from,
            {
              text: `*Reminder* for @${senderNum}\n${note}`,
              mentions: [senderJid],
            },
            { quoted: raw }
          )
          .catch(() => {});
      }, mins * 60 * 1000);
      rTimer.unref();
      set.add(rTimer);
      await reply(`Reminder set for *${mins} minute(s)* from now.`);
      return;
    }

    case 'tts':
    case 'say': {
      const quoted = extractText(extractContextInfo(raw.message)?.quotedMessage);
      let lang = 'en';
      let speechText = '';
      if (args.length >= 2 && /^[a-z]{2}(-[a-z]{2})?$/i.test(args[0])) {
        lang = args[0];
        speechText = args.slice(1).join(' ').trim();
      } else {
        speechText = argText || quoted;
      }
      if (!speechText) return void reply(`Usage: \`${P}tts [lang] <text>\``);
      try {
        const oggBuf = await synthesizeTtsVoiceNote(lang, speechText);
        await sock.sendMessage(from, { audio: oggBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: raw });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await reply(`TTS failed: ${msg}`);
      }
      return;
    }

    case 'binary': {
      const op = (args[0] || '').toLowerCase();
      const quoted = extractText(extractContextInfo(raw.message)?.quotedMessage);
      const body = args.slice(1).join(' ').trim() || quoted;
      if (!body || !['enc', 'dec'].includes(op)) {
        return void reply(`Usage: \`${P}binary <enc|dec> <text>\``);
      }
      if (op === 'enc') {
        const out = [...Buffer.from(body, 'utf8')].map((b) => b.toString(2).padStart(8, '0')).join(' ');
        await reply(out);
      } else {
        const bytes = body.trim().split(/\s+/).map((b) => parseInt(b, 2));
        if (bytes.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
          return void reply('Invalid binary string.');
        }
        await reply(Buffer.from(bytes).toString('utf8'));
      }
      return;
    }

    case 'hex': {
      const op = (args[0] || '').toLowerCase();
      const quoted = extractText(extractContextInfo(raw.message)?.quotedMessage);
      const body = args.slice(1).join(' ').trim() || quoted;
      if (!body || !['enc', 'dec'].includes(op)) {
        return void reply(`Usage: \`${P}hex <enc|dec> <text>\``);
      }
      if (op === 'enc') {
        await reply(Buffer.from(body, 'utf8').toString('hex'));
      } else {
        const cleaned = body.replace(/\s+/g, '');
        if (!/^[0-9a-fA-F]+$/.test(cleaned) || cleaned.length % 2 !== 0) {
          return void reply('Invalid hex string.');
        }
        await reply(Buffer.from(cleaned, 'hex').toString('utf8'));
      }
      return;
    }

    case 'pick':
    case 'choose': {
      const opts = argText.split('|').map((s) => s.trim()).filter(Boolean);
      if (opts.length < 2) return void reply(`Usage: \`${P}pick Pizza | Burgers | Tacos\``);
      const picked = opts[crypto.randomInt(0, opts.length)];
      await reply(`I pick: *${picked}*`);
      return;
    }

    case 'joke': {
      await reply(await fetchJoke());
      return;
    }

    case 'fact': {
      try {
        await reply(await fetchFact());
      } catch (err) {
        await reply(`Fact lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'advice': {
      try {
        await reply(await fetchAdvice());
      } catch (err) {
        await reply(`Advice lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    case 'riddle': {
      try {
        await reply(await fetchRiddle());
      } catch (err) {
        await reply(`Riddle lookup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    default:
      return;
  }
}
