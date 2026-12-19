// Client for Ralph, the AMSquare financial agent. Messages go to /api/agent, which runs
// Claude on the server with the signed-in user's session; no API key reaches the browser.
import { getSessionToken } from '../utils/session';

export type AgentPart = { text?: string; inlineData?: { mimeType: string; data: string } };
export type AgentMessageInput = string | AgentPart[];
export interface AgentChunk { text: string }

interface AgentConfig {
  name?: string;
  personality?: string;
  model?: string; // 'Flash' (quick) or 'Pro' (deeper analysis)
  language?: string; // The app language; Ralph answers in it unless spoken to in another
}

export type HistoryEntry = { role: 'user' | 'assistant'; content: AgentMessageInput };

export interface AgentChat {
  sendMessage(args: { message: AgentMessageInput }): Promise<{ text: string }>;
  sendMessageStream(args: { message: AgentMessageInput }): Promise<AsyncIterable<AgentChunk>>;
}

async function postAgent(body: object): Promise<Response> {
  const res = await fetch('/api/agent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, sessionToken: getSessionToken() }),
  });
  if (!res.ok || !res.body) {
    let message = 'The financial agent is unavailable right now.';
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch { /* not JSON */ }
    throw new Error(message);
  }
  return res;
}

async function* readText(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    if (text) yield text;
  }
  const tail = decoder.decode();
  if (tail) yield tail;
}

// Attachments are sent once; later turns keep only a note, so requests stay small.
const withoutAttachments = (content: AgentMessageInput): AgentMessageInput => {
  if (typeof content === 'string') return content;
  return content.map((p) => (p.inlineData ? { text: `[Attachment: ${p.inlineData.mimeType}]` } : p));
};

/**
 * Creates a chat session with the AMSquare Enterprise Financial Agent.
 */
export const createAnalystChat = (config?: AgentConfig, earlier: HistoryEntry[] = []): AgentChat => {
  // A saved conversation carries on where it stopped: Ralph sees what was said before.
  const history: HistoryEntry[] = [...earlier];
  const agent = {
    name: config?.name,
    personality: config?.personality,
    model: config?.model,
    language: config?.language,
  };

  const stream = async (message: AgentMessageInput): Promise<AsyncIterable<AgentChunk>> => {
    const messages = [...history, { role: 'user' as const, content: message }];
    const res = await postAgent({ kind: 'chat', agent, messages });
    return (async function* () {
      // A user turn only goes into history once it was answered, so a failed send can be retried.
      let full = '';
      for await (const text of readText(res)) {
        full += text;
        yield { text };
      }
      history.push({ role: 'user', content: withoutAttachments(message) });
      history.push({ role: 'assistant', content: full });
    })();
  };

  return {
    sendMessageStream: ({ message }) => stream(message),
    async sendMessage({ message }) {
      let text = '';
      for await (const chunk of await stream(message)) text += chunk.text;
      return { text };
    },
  };
};

/**
 * Generates a financial report based on a topic.
 */
export const generateBusinessReport = async (topic: string): Promise<string> => {
  try {
    const res = await postAgent({ kind: 'report', topic });
    let text = '';
    for await (const chunk of readText(res)) text += chunk;
    return text || 'Failed to generate report.';
  } catch (error) {
    console.error('Report generation error:', error);
    return error instanceof Error ? error.message : 'An error occurred while generating the report. Please try again.';
  }
};
