// Saving Ralph's conversations to the account (convex/agentChats.ts), shared by the
// Financial Agent page and the floating chat.
import { useEffect, useRef } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { getSessionToken } from '../utils/session';
import type { ChatMessage, ChatSession } from '../types';
import type { HistoryEntry } from './agentService';

export type ChatId = Id<'agentChats'>;

export type StoredMessage = {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  senderName?: string;
  senderRole?: string;
  attachmentCount?: number;
};

const LEGACY_KEY = 'amsquare_chat_history';
const SYSTEM = 'System';

const time = (t: Date | string | number | undefined) => {
  const n = t instanceof Date ? t.getTime() : new Date(t ?? Date.now()).getTime();
  return Number.isFinite(n) ? n : Date.now();
};

// Only finished, real messages are kept: no streaming placeholders, no action cards.
export function toStored(messages: ChatMessage[]): StoredMessage[] {
  return messages
    .filter((m) => !m.isStreaming && !m.requestType && m.id !== 'thinking-followup' && m.text.trim())
    .map((m) => ({
      id: String(m.id),
      role: m.role,
      text: m.text,
      timestamp: time(m.timestamp),
      ...(m.senderName ? { senderName: m.senderName } : {}),
      ...(m.senderRole ? { senderRole: m.senderRole } : {}),
      ...(m.attachments?.length ? { attachmentCount: m.attachments.length } : {}),
    }));
}

export function fromStored(messages: StoredMessage[]): ChatMessage[] {
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    text: m.attachmentCount && m.role === 'user' ? `${m.text}\n\n_(${m.attachmentCount} attachment${m.attachmentCount > 1 ? 's' : ''})_` : m.text,
    timestamp: new Date(m.timestamp),
    senderName: m.senderName,
    senderRole: m.senderRole,
  }));
}

// What Ralph is told was said before, oldest first. Turns from the same side are joined.
export function historyFor(messages: ChatMessage[]): HistoryEntry[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const m of messages) {
    if (m.isStreaming || m.requestType || !m.text.trim() || m.senderName === SYSTEM) continue;
    if (m.id === 'welcome') continue;
    const role = m.role === 'user' ? 'user' : 'assistant';
    const text = role === 'assistant' && m.senderRole && m.senderRole !== 'CFO Agent' && m.senderName ? `${m.senderName}: ${m.text}` : m.text;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += `\n\n${text}`;
    else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

const hasUserMessage = (messages: ChatMessage[]) => messages.some((m) => m.role === 'user' && m.text.trim());

/**
 * Saves the conversation shortly after each change once nothing is streaming. The first save
 * creates it on the server and reports its id through onCreated.
 */
export function useChatAutosave(chatId: ChatId | null, messages: ChatMessage[], onCreated: (id: ChatId) => void, busy: boolean) {
  const save = useMutation(api.agentChats.save);
  const creating = useRef(false);
  const latestId = useRef(chatId);
  latestId.current = chatId;

  useEffect(() => {
    if (busy || messages.some((m) => m.isStreaming) || !hasUserMessage(messages)) return;
    const stored = toStored(messages);
    if (!stored.length) return;
    const timer = setTimeout(() => {
      const sessionToken = getSessionToken();
      if (!sessionToken) return;
      if (!latestId.current) {
        if (creating.current) return;
        creating.current = true;
      }
      save({ sessionToken, chatId: latestId.current ?? undefined, messages: stored })
        .then((id) => { if (!latestId.current) onCreated(id); })
        .catch((err) => console.error('Could not save the conversation', err))
        .finally(() => { creating.current = false; });
    }, 500);
    return () => clearTimeout(timer);
  }, [messages, busy, chatId]);
}

/** Conversations kept in this browser by older versions are moved to the account once. */
export function useImportLegacyChats(enabled: boolean) {
  const save = useMutation(api.agentChats.save);
  useEffect(() => {
    if (!enabled) return;
    let saved: ChatSession[] = [];
    try { saved = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]'); } catch { saved = []; }
    const real = (Array.isArray(saved) ? saved : [])
      .filter((s) => !String(s.id).startsWith('mock') && Array.isArray(s.messages) && hasUserMessage(s.messages))
      .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
    if (!real.length) { localStorage.removeItem(LEGACY_KEY); return; }
    const sessionToken = getSessionToken();
    if (!sessionToken) return;
    (async () => {
      for (const s of real) {
        await save({ sessionToken, title: s.title && s.title !== 'New Conversation' ? s.title.slice(0, 60) : undefined, messages: toStored(s.messages) });
      }
      localStorage.removeItem(LEGACY_KEY);
    })().catch((err) => console.error('Could not move saved conversations', err));
  }, [enabled]);
}
