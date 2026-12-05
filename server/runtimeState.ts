import {
  analyzeImageBuffer,
  askGeminiPrompt,
  clearChatHistory,
  generateChatReply,
  generateCodeHelp,
  summarizeText,
  translateText,
} from './aiClient.ts';
import { BOT_MENU_CATEGORIES } from './commandsCatalog.ts';
import type { CommandCategory } from './types.ts';

export interface ActiveAiClient {
  askGeminiPrompt: typeof askGeminiPrompt;
  generateChatReply: typeof generateChatReply;
  translateText: typeof translateText;
  summarizeText: typeof summarizeText;
  analyzeImageBuffer: typeof analyzeImageBuffer;
  generateCodeHelp: typeof generateCodeHelp;
  clearChatHistory: typeof clearChatHistory;
}

let activeCategories: CommandCategory[] = BOT_MENU_CATEGORIES;
let activeAiClient: ActiveAiClient = {
  askGeminiPrompt,
  generateChatReply,
  translateText,
  summarizeText,
  analyzeImageBuffer,
  generateCodeHelp,
  clearChatHistory,
};

export function getActiveCategories(): CommandCategory[] {
  return activeCategories;
}

export function setActiveCategories(next: CommandCategory[]): void {
  if (Array.isArray(next) && next.length > 0) {
    activeCategories = next;
  }
}

export function getActiveAiClient(): ActiveAiClient {
  return activeAiClient;
}

export function setActiveAiClient(next: ActiveAiClient): void {
  activeAiClient = next;
}

