import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AccountRecord {
  number: string;
  salt: string;
  hash: string;
  role?: 'admin' | 'user';
  createdAt: string;
}

interface PendingVerification {
  code: string;
  expiresAt: number;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const SECRET_FILE = path.join(DATA_DIR, '.auth-secret');

const COOKIE_NAME = 'shadow_session';
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

let cachedSecret: string | null = null;
const pendingVerifications = new Map<string, PendingVerification>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getSecret(): string {
  if (cachedSecret) return cachedSecret;
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    cachedSecret = process.env.AUTH_SECRET;
    return cachedSecret;
  }
  ensureDataDir();
  if (fs.existsSync(SECRET_FILE)) {
    cachedSecret = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (cachedSecret.length >= 16) return cachedSecret;
  }
  cachedSecret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, cachedSecret, { mode: 0o600 });
  return cachedSecret;
}

function readAccounts(): Record<string, AccountRecord> {
  ensureDataDir();
  if (!fs.existsSync(ACCOUNTS_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')) as Record<string, AccountRecord>;
  } catch {
    return {};
  }
}

function writeAccounts(accounts: Record<string, AccountRecord>): void {
  ensureDataDir();
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2));
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function cleanNumber(raw: unknown): string {
  return String(raw ?? '').replace(/[^0-9]/g, '');
}

export function isValidPhoneNumber(num: string): boolean {
  return /^[1-9][0-9]{7,14}$/.test(num);
}

export function accountExists(number: string): boolean {
  const accounts = readAccounts();
  return Boolean(accounts[number]);
}

export const PRIMARY_ADMIN_NUMBER = '254107065646';

function getConfiguredAdminNumbers(): Set<string> {
  const admins = new Set<string>([PRIMARY_ADMIN_NUMBER]);
  for (const entry of (process.env.ADMIN_NUMBERS || '').split(',')) {
    const cleaned = cleanNumber(entry);
    if (cleaned) admins.add(cleaned);
  }
  return admins;
}

export function createAccount(number: string, password: string): AccountRecord {
  if (!isValidPhoneNumber(number)) {
    throw new Error('Enter a valid phone number with country code (digits only, 8-15 digits).');
  }
  if (!password || password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  const accounts = readAccounts();
  if (accounts[number]) {
    throw new Error('An account for this number already exists. Sign in instead.');
  }
  const role: 'admin' | 'user' = getConfiguredAdminNumbers().has(number) ? 'admin' : 'user';

  const salt = crypto.randomBytes(16).toString('hex');
  const record: AccountRecord = {
    number,
    salt,
    hash: hashPassword(password, salt),
    role,
    createdAt: new Date().toISOString(),
  };
  accounts[number] = record;
  writeAccounts(accounts);
  return record;
}

export function isAdminNumber(number: string): boolean {
  const cleaned = cleanNumber(number);
  if (!cleaned) return false;
  return getConfiguredAdminNumbers().has(cleaned);
}

export function listAllAccounts(): Array<{ number: string; role: 'admin' | 'user'; createdAt: string }> {
  const accounts = readAccounts();
  return Object.values(accounts).map((acc) => ({
    number: acc.number,
    role: isAdminNumber(acc.number) ? 'admin' : 'user',
    createdAt: acc.createdAt,
  }));
}

export function setAccountRole(number: string, role: 'admin' | 'user'): void {
  const accounts = readAccounts();
  if (!accounts[number]) {
    throw new Error('Account not found.');
  }
  accounts[number].role = isAdminNumber(number) ? 'admin' : role;
  writeAccounts(accounts);
}

export function verifyCredentials(number: string, password: string): boolean {
  const accounts = readAccounts();
  const record = accounts[number];
  if (!record) return false;
  const candidate = Buffer.from(hashPassword(password, record.salt), 'hex');
  const stored = Buffer.from(record.hash, 'hex');
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}

export function issueVerificationCode(number: string): string {
  const code = String(crypto.randomInt(100000, 999999));
  pendingVerifications.set(number, {
    code,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });
  return code;
}

export function verifyOwnershipCode(number: string, submitted: string): boolean {
  const entry = pendingVerifications.get(number);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    pendingVerifications.delete(number);
    return false;
  }
  if (entry.code !== submitted.trim()) return false;
  pendingVerifications.delete(number);
  return true;
}

export function signSessionCookie(number: string): string {
  const exp = Date.now() + TOKEN_TTL_MS;
  const payload = `${number}.${exp}`;
  const sig = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionCookie(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [number, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!number || !Number.isFinite(exp) || Date.now() > exp) return null;
  const expected = crypto.createHmac('sha256', getSecret()).update(`${number}.${expStr}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return number;
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

export function getAuthNumberFromRequest(
  cookieHeader: string | undefined,
  authHeader?: string | undefined
): string | null {
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const fromBearer = verifySessionCookie(bearer);
    if (fromBearer) return fromBearer;
  }
  const cookies = parseCookieHeader(cookieHeader);
  return verifySessionCookie(cookies[COOKIE_NAME]);
}

export const SESSION_COOKIE_NAME = COOKIE_NAME;
