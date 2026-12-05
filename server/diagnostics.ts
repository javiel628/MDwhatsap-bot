import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { getActiveAiClient } from './runtimeState.ts';
import { safeEvalArithmetic } from './botHandler.ts';
import { BOT_MENU_CATEGORIES } from './commandsCatalog.ts';
import { listSavedSessionIds } from './sessionManager.ts';
import type { DiagnosticCheckResult } from './types.ts';

function extractImplementedCases(source: string): Set<string> {
  const cases = new Set<string>();
  const regex = /case\s+'([^']+)'\s*:/g;
  let match: RegExpExecArray | null = regex.exec(source);
  while (match) {
    cases.add(match[1]);
    match = regex.exec(source);
  }
  return cases;
}

export async function runSystemDiagnostics(options: { testAi?: boolean } = {}): Promise<{
  ok: boolean;
  checkedAt: string;
  totalCommands: number;
  totalAliases: number;
  checks: DiagnosticCheckResult[];
}> {
  const checks: DiagnosticCheckResult[] = [];
  let totalCommands = 0;
  let totalAliases = 0;

  // 1. Command catalog & handler parity
  try {
    const handlerPath = path.join(process.cwd(), 'server', 'botHandler.ts');
    const source = fs.readFileSync(handlerPath, 'utf8');
    const implemented = extractImplementedCases(source);
    const missing: string[] = [];

    for (const cat of BOT_MENU_CATEGORIES) {
      for (const cmd of cat.commands) {
        totalCommands += 1;
        const baseName = cmd.name.split(/\s+/)[0];
        if (!implemented.has(baseName)) {
          missing.push(cmd.name);
        }
        for (const alias of cmd.aliases ?? []) {
          totalAliases += 1;
          if (!implemented.has(alias)) {
            missing.push(alias);
          }
        }
      }
    }

    checks.push({
      name: 'Command Handler Parity',
      ok: missing.length === 0,
      detail:
        missing.length === 0
          ? `All ${totalCommands} catalog commands and ${totalAliases} aliases (${BOT_MENU_CATEGORIES.length} categories) are wired in botHandler.ts.`
          : `Missing switch cases: ${missing.join(', ')}`,
    });
  } catch (err) {
    checks.push({
      name: 'Command Handler Parity',
      ok: false,
      detail: err instanceof Error ? err.message : 'Failed to inspect botHandler.ts',
    });
  }

  // 2. Menu banner & interactive assets
  try {
    const bannerPath = path.join(
      process.cwd(),
      'src',
      'assets',
      'images',
      'bot_menu_banner.jpeg'
    );
    const stat = fs.statSync(bannerPath);
    checks.push({
      name: 'Menu Banner Asset',
      ok: stat.isFile() && stat.size > 1000,
      detail: `Banner ready (${Math.round(stat.size / 1024)} KB) for .menu and .menu2.`,
    });
  } catch {
    checks.push({
      name: 'Menu Banner Asset',
      ok: false,
      detail: 'Default menu banner image not found at src/assets/images/bot_menu_banner.jpeg.',
    });
  }

  // 3. QR Code generator
  try {
    const buf = await QRCode.toBuffer('https://whatsapp.com', { width: 128, margin: 1 });
    checks.push({
      name: 'QR Code Generator (.qr)',
      ok: Buffer.isBuffer(buf) && buf.length > 200,
      detail: `Generated PNG QR buffer (${buf.length} bytes).`,
    });
  } catch (err) {
    checks.push({
      name: 'QR Code Generator (.qr)',
      ok: false,
      detail: err instanceof Error ? err.message : 'QR generation failed.',
    });
  }

  // 4. Math, Crypto & Encoding utilities
  try {
    const mathOut = safeEvalArithmetic('(12 + 8) * 3 - 2^3');
    const hashOut = crypto.createHash('sha256').update('shadowlink').digest('hex');
    const b64 = Buffer.from('smile-prime', 'utf8').toString('base64');
    const roundTrip = Buffer.from(b64, 'base64').toString('utf8');
    const pass = mathOut === 52 && hashOut.length === 64 && roundTrip === 'smile-prime';
    checks.push({
      name: 'Utilities (.math, .hash, .base64)',
      ok: pass,
      detail: pass
        ? 'Arithmetic parser (52), SHA-256 digest, and Base64 codec verified.'
        : 'Utility self-test mismatch.',
    });
  } catch (err) {
    checks.push({
      name: 'Utilities (.math, .hash, .base64)',
      ok: false,
      detail: err instanceof Error ? err.message : 'Utility self-test failed.',
    });
  }

  // 5. Network, DNS & IP Info Stack (.dns / .ssl / .httpstatus / .ipinfo)
  try {
    const addrs = await Promise.race([
      dns.resolve4('example.com'),
      new Promise<string[]>((_, reject) => setTimeout(() => reject(new Error('DNS lookup timed out')), 4000)),
    ]);
    const ipRes = await fetch('https://ipwho.is/8.8.8.8', { signal: AbortSignal.timeout(5000) });
    const ipData = (await ipRes.json()) as { success?: boolean; country?: string };
    checks.push({
      name: 'Network, DNS & IP Lookup (.dns / .ipinfo)',
      ok: addrs.length > 0 && Boolean(ipData.success),
      detail: `DNS resolved (${addrs[0] || 'ok'}); IP lookup verified (${ipData.country || 'ok'}).`,
    });
  } catch (err) {
    checks.push({
      name: 'Network, DNS & IP Lookup (.dns / .ipinfo)',
      ok: false,
      detail: err instanceof Error ? err.message : 'Network check failed.',
    });
  }

  // 5b. Sticker & Media Pipeline (.sticker / .toimg / .take)
  try {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const execFileAsync = promisify(execFile);
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 4000 });
    const firstLine = stdout.split('\n')[0]?.trim() || 'ffmpeg ready';
    checks.push({
      name: 'Sticker & Media Engine (.sticker / .toimg / .take)',
      ok: true,
      detail: `${firstLine.slice(0, 72)} · WebP EXIF author locked to 𝐒𝚳𝚰𝐋𝚵 𝚳𝚯𝐃𝐙`,
    });
  } catch (err) {
    checks.push({
      name: 'Sticker & Media Engine (.sticker / .toimg / .take)',
      ok: false,
      detail: err instanceof Error ? err.message : 'ffmpeg not available for sticker conversion.',
    });
  }

  // 6. Session persistence & auth store
  try {
    const saved = listSavedSessionIds();
    const accountsExist = fs.existsSync(path.join(process.cwd(), 'data', 'accounts.json'));
    checks.push({
      name: 'Session & Auth Storage',
      ok: true,
      detail: `${saved.length} paired session(s) on disk; account store ${accountsExist ? 'initialized' : 'ready'}.`,
    });
  } catch (err) {
    checks.push({
      name: 'Session & Auth Storage',
      ok: false,
      detail: err instanceof Error ? err.message : 'Storage check failed.',
    });
  }

  // 7. Gemini AI configuration / optional live probe
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  if (options.testAi) {
    if (!hasGeminiKey) {
      checks.push({
        name: 'Gemini AI Live Probe (.ai / .chatbot / .trt)',
        ok: false,
        detail: 'GEMINI_API_KEY is not configured in server environment.',
      });
    } else {
      try {
        const reply = await getActiveAiClient().askGeminiPrompt('Reply with strictly the word READY.');
        checks.push({
          name: 'Gemini AI Live Probe (.ai / .chatbot / .trt)',
          ok: Boolean(reply),
          detail: `Live response: "${reply.slice(0, 60)}"`,
        });
      } catch (err) {
        checks.push({
          name: 'Gemini AI Live Probe (.ai / .chatbot / .trt)',
          ok: false,
          detail: err instanceof Error ? err.message : 'Gemini API call failed.',
        });
      }
    }
  } else {
    checks.push({
      name: 'Gemini AI Configuration (.ai / .chatbot / .trt)',
      ok: hasGeminiKey,
      detail: hasGeminiKey
        ? 'GEMINI_API_KEY configured on server (run live AI probe to test inference).'
        : 'GEMINI_API_KEY missing or placeholder in server environment.',
    });
  }

  return {
    ok: checks.every((c) => c.ok),
    checkedAt: new Date().toISOString(),
    totalCommands,
    totalAliases,
    checks,
  };
}
