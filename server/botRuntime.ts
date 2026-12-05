import * as initialBotHandler from './botHandler.ts';
import { log } from './logger.ts';
import { setActiveAiClient, setActiveCategories, type ActiveAiClient } from './runtimeState.ts';
import type { CommandCategory } from './types.ts';

export interface BotRuntimeModule {
  handleIncomingMessages: typeof initialBotHandler.handleIncomingMessages;
  handleGroupParticipants: typeof initialBotHandler.handleGroupParticipants;
  handleIncomingCalls: typeof initialBotHandler.handleIncomingCalls;
  handleSessionOpen: typeof initialBotHandler.handleSessionOpen;
  stopSessionTimers: typeof initialBotHandler.stopSessionTimers;
}

let currentRuntime: BotRuntimeModule = {
  handleIncomingMessages: initialBotHandler.handleIncomingMessages,
  handleGroupParticipants: initialBotHandler.handleGroupParticipants,
  handleIncomingCalls: initialBotHandler.handleIncomingCalls,
  handleSessionOpen: initialBotHandler.handleSessionOpen,
  stopSessionTimers: initialBotHandler.stopSessionTimers,
};

let revision = 1;

export function getBotRuntime(): BotRuntimeModule {
  return currentRuntime;
}

export function getRuntimeRevision(): number {
  return revision;
}

export async function reloadBotRuntime(): Promise<{ ok: boolean; revision: number; error?: string }> {
  const nextRev = revision + 1;
  try {
    const catalogMod = (await import(`./commandsCatalog.ts?rev=${nextRev}`)) as {
      BOT_MENU_CATEGORIES?: CommandCategory[];
    };
    if (catalogMod.BOT_MENU_CATEGORIES) {
      setActiveCategories(catalogMod.BOT_MENU_CATEGORIES);
    }

    const aiMod = (await import(`./aiClient.ts?rev=${nextRev}`)) as Partial<ActiveAiClient>;
    if (
      typeof aiMod.askGeminiPrompt === 'function' &&
      typeof aiMod.generateChatReply === 'function' &&
      typeof aiMod.translateText === 'function' &&
      typeof aiMod.summarizeText === 'function' &&
      typeof aiMod.analyzeImageBuffer === 'function' &&
      typeof aiMod.generateCodeHelp === 'function' &&
      typeof aiMod.clearChatHistory === 'function'
    ) {
      setActiveAiClient({
        askGeminiPrompt: aiMod.askGeminiPrompt,
        generateChatReply: aiMod.generateChatReply,
        translateText: aiMod.translateText,
        summarizeText: aiMod.summarizeText,
        analyzeImageBuffer: aiMod.analyzeImageBuffer,
        generateCodeHelp: aiMod.generateCodeHelp,
        clearChatHistory: aiMod.clearChatHistory,
      });
    }

    const handlerMod = (await import(`./botHandler.ts?rev=${nextRev}`)) as Partial<BotRuntimeModule>;
    if (
      typeof handlerMod.handleIncomingMessages !== 'function' ||
      typeof handlerMod.handleGroupParticipants !== 'function' ||
      typeof handlerMod.handleIncomingCalls !== 'function' ||
      typeof handlerMod.handleSessionOpen !== 'function' ||
      typeof handlerMod.stopSessionTimers !== 'function'
    ) {
      throw new Error('Reloaded botHandler.ts is missing required exports.');
    }

    currentRuntime = {
      handleIncomingMessages: handlerMod.handleIncomingMessages,
      handleGroupParticipants: handlerMod.handleGroupParticipants,
      handleIncomingCalls: handlerMod.handleIncomingCalls,
      handleSessionOpen: handlerMod.handleSessionOpen,
      stopSessionTimers: handlerMod.stopSessionTimers,
    };
    revision = nextRev;
    log.success('runtime', `Hot-reloaded bot runtime (rev ${revision})`);
    return { ok: true, revision };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn('runtime', `Could not hot-reload bot runtime: ${msg}`);
    return { ok: false, revision, error: msg };
  }
}
