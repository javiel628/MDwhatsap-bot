import { GoogleGenAI } from '@google/genai';
import { log } from './logger.ts';

const MODEL_NAME = 'gemini-4-hydrogen';
const HISTORY_TURNS = 6;
const HISTORY_TTL_MS = 30 * 60 * 1000;
const COOLDOWN_MS = 2000;

interface Turn {
  user: string;
  model: string;
}

interface ChatHistoryEntry {
  at: number;
  turns: Turn[];
}

const histories = new Map<string, ChatHistoryEntry>();
const cooldowns = new Map<string, number>();

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Secrets.');
  }
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return client;
}

function getHistoryKey(sessionId: string, chatJid: string): string {
  return `${sessionId}:${chatJid}`;
}

export function clearChatHistory(sessionId: string, chatJid: string): void {
  histories.delete(getHistoryKey(sessionId, chatJid));
}

function loadHistory(key: string): Turn[] {
  const entry = histories.get(key);
  if (!entry) return [];
  if (Date.now() - entry.at > HISTORY_TTL_MS) {
    histories.delete(key);
    return [];
  }
  return entry.turns;
}

function saveTurn(key: string, user: string, model: string): void {
  const turns = loadHistory(key);
  turns.push({ user, model });
  if (turns.length > HISTORY_TURNS) {
    turns.splice(0, turns.length - HISTORY_TURNS);
  }
  histories.set(key, { at: Date.now(), turns });
}

export async function askGeminiPrompt(
  prompt: string,
  systemInstruction?: string
): Promise<string> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: prompt,
    config: systemInstruction ? { systemInstruction } : undefined,
  });
  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Empty response from Gemini.');
  }
  return text;
}

export async function generateChatReply(params: {
  sessionId: string;
  chatJid: string;
  userText: string;
  persona: string;
  bypassCooldown?: boolean;
}): Promise<string | null> {
  const { sessionId, chatJid, userText, persona, bypassCooldown } = params;
  const key = getHistoryKey(sessionId, chatJid);

  if (!bypassCooldown) {
    const last = cooldowns.get(key) ?? 0;
    if (Date.now() - last < COOLDOWN_MS) {
      return null;
    }
    cooldowns.set(key, Date.now());
  }

  const ai = getClient();
  const pastTurns = loadHistory(key);

  const contents = [
    ...pastTurns.flatMap((turn) => [
      { role: 'user' as const, parts: [{ text: turn.user }] },
      { role: 'model' as const, parts: [{ text: turn.model }] },
    ]),
    { role: 'user' as const, parts: [{ text: userText.slice(0, 1200) }] },
  ];

  try {
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents,
      config: {
        systemInstruction:
          persona ||
          'You are 𝐒𝚳𝚰𝐋𝚵 𝚳𝐃 AI, a helpful WhatsApp bot assistant. Reply clearly in 1-3 sentences in the same language as the user.',
      },
    });
    const reply = (response.text ?? '').trim();
    if (!reply) return null;
    saveTurn(key, userText.slice(0, 1200), reply.slice(0, 1200));
    return reply;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error('gemini', `AI chat error: ${msg}`, sessionId);
    throw err;
  }
}

export async function translateText(targetLang: string, text: string): Promise<string> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: `Translate the following text into ${targetLang}. Return only the translated text with no commentary:\n\n${text}`,
  });
  return (response.text ?? '').trim();
}

export async function summarizeText(text: string): Promise<string> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: `Summarize the following text concisely using clear bullet points:\n\n${text.slice(0, 8000)}`,
  });
  const out = (response.text ?? '').trim();
  if (!out) {
    throw new Error('Empty summary from Gemini.');
  }
  return out;
}

export async function analyzeImageBuffer(
  buffer: Buffer,
  mimeType = 'image/jpeg',
  prompt?: string
): Promise<string> {
  const ai = getClient();
  const imagePart = {
    inlineData: {
      mimeType,
      data: buffer.toString('base64'),
    },
  };
  const textPart = {
    text:
      prompt?.trim() ||
      'Analyze this image clearly. If it contains readable text, transcribe the key text accurately and summarize what is shown.',
  };
  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: { parts: [imagePart, textPart] },
  });
  const out = (response.text ?? '').trim();
  if (!out) {
    throw new Error('Empty vision response from Gemini.');
  }
  return out;
}

export async function generateCodeHelp(prompt: string): Promise<string> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: prompt.slice(0, 4000),
    config: {
      systemInstruction:
        'You are a senior software engineer in a WhatsApp bot chat. Provide clean, working code with minimal explanation formatted nicely for WhatsApp.',
    },
  });
  const out = (response.text ?? '').trim();
  if (!out) {
    throw new Error('Empty code response from Gemini.');
  }
  return out;
}
