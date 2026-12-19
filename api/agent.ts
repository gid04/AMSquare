// POST /api/agent: runs Ralph, the AMSquare financial agent, on Claude.
//
// The Claude API key lives only in this server function (Vercel env var `amsquare_api_key`,
// or ANTHROPIC_API_KEY). Callers must send a valid AMSquare session token, and only roles
// allowed to use the agent get an answer. The response is plain text, streamed as it's written.

import Anthropic from "@anthropic-ai/sdk";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { buildChatSystemPrompt, buildReportPrompt, REPORT_SYSTEM_PROMPT } from "../services/agentPrompts.js";

const MODEL = "claude-opus-5-5";
const MAX_MESSAGES = 60;
const MAX_CONTEXT_CHARS = 120_000;
const AGENT_ROLES = new Set(["Admin", "Manager", "Editor"]);
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

type Part = { text?: string; inlineData?: { mimeType?: string; data?: string } };
type IncomingMessage = { role: "user" | "assistant"; content: string | Part[] };
type AgentRequest = {
  sessionToken?: string;
  kind?: "chat" | "report";
  agent?: { name?: string; personality?: string; model?: string; language?: string };
  messages?: IncomingMessage[];
  topic?: string;
};

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function toBlocks(content: string | Part[]): Anthropic.Beta.BetaContentBlockParam[] {
  if (typeof content === "string") return content.trim() ? [{ type: "text", text: content }] : [];
  const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const part of content) {
    if (typeof part?.text === "string" && part.text.trim()) {
      blocks.push({ type: "text", text: part.text });
      continue;
    }
    const mime = part?.inlineData?.mimeType ?? "";
    const data = part?.inlineData?.data ?? "";
    if (!data) continue;
    if (IMAGE_TYPES.has(mime)) {
      blocks.push({
        type: "image",
        source: { type: "base64", media_type: mime as "image/png", data },
      });
    } else if (mime === "application/pdf") {
      blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data } });
    } else if (mime.startsWith("text/") || mime === "application/json" || mime === "text/csv") {
      blocks.push({ type: "text", text: Buffer.from(data, "base64").toString("utf8") });
    } else {
      blocks.push({ type: "text", text: `[An attachment of type ${mime || "unknown"} was shared but can't be read.]` });
    }
  }
  return blocks;
}

function convexClient() {
  const convexUrl = process.env.VITE_CONVEX_URL || process.env.CONVEX_URL;
  if (!convexUrl) throw new Error("VITE_CONVEX_URL is not set");
  return new ConvexHttpClient(convexUrl);
}

async function signedInRole(convex: ConvexHttpClient, sessionToken: string): Promise<string | null> {
  const me = await convex.query(api.auth.me, { sessionToken });
  if (!me) return null;
  return me.userType === "main" ? "Admin" : (me.accessLevel ?? "Viewer");
}

// The business's real records, as the agent sees them. Never taken from the browser.
async function businessData(convex: ConvexHttpClient, sessionToken: string): Promise<string> {
  const data = await convex.query(api.insights.agentContext, { sessionToken });
  return JSON.stringify(data, null, 1).slice(0, MAX_CONTEXT_CHARS);
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.amsquare_api_key || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return json(503, { error: "The financial agent is not configured yet." });

  let body: AgentRequest;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "Invalid request." });
  }

  const sessionToken = typeof body.sessionToken === "string" ? body.sessionToken : "";
  if (!sessionToken) return json(401, { error: "Please sign in again." });
  let role: string | null;
  let convex: ConvexHttpClient;
  try {
    convex = convexClient();
    role = await signedInRole(convex, sessionToken);
  } catch (err) {
    console.error("Session check failed", err);
    return json(502, { error: "Could not verify your session. Please try again." });
  }
  if (!role) return json(401, { error: "Your session has expired. Please sign in again." });
  if (!AGENT_ROLES.has(role)) return json(403, { error: "Your role doesn't include the financial agent." });

  let context: string;
  try {
    context = await businessData(convex, sessionToken);
  } catch (err) {
    console.error("Loading business data failed", err);
    return json(502, { error: "Could not load your business data. Please try again." });
  }

  let system: string;
  let messages: Anthropic.Beta.BetaMessageParam[];
  if (body.kind === "report") {
    const topic = typeof body.topic === "string" ? body.topic.slice(0, 20_000) : "";
    if (!topic.trim()) return json(400, { error: "Missing report topic." });
    system = REPORT_SYSTEM_PROMPT;
    messages = [{ role: "user", content: buildReportPrompt(topic, context) }];
  } else {
    const incoming = Array.isArray(body.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
    messages = incoming
      .filter((m) => m && (m.role === "user" || m.role === "assistant"))
      .map((m) => ({ role: m.role, content: toBlocks(m.content) }))
      .filter((m) => (m.content as unknown[]).length > 0);
    while (messages.length && messages[0].role !== "user") messages.shift();
    if (!messages.length || messages[messages.length - 1].role !== "user") {
      return json(400, { error: "Missing message." });
    }
    system = buildChatSystemPrompt({
      name: body.agent?.name?.slice(0, 60),
      personality: body.agent?.personality?.slice(0, 40),
      language: body.agent?.language === "French" ? "French" : "English",
      context,
    });
  }

  // "Flash" in the agent settings means quick answers; "Pro" means deeper analysis.
  const effort = body.kind === "report" || body.agent?.model === "Pro" ? "high" : "low";
  const client = new Anthropic({ apiKey });
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sentAny = false;
      try {
        const claude = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 16000,
          system,
          messages,
          output_config: { effort },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        });
        for await (const event of claude) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            sentAny = true;
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        const final = await claude.finalMessage();
        if (final.stop_reason === "refusal") {
          controller.enqueue(encoder.encode(`${sentAny ? "\n\n" : ""}I can't help with that request.`));
        } else if (final.stop_reason === "max_tokens") {
          controller.enqueue(encoder.encode("\n\n_(Answer cut short. Ask me to continue.)_"));
        }
      } catch (err) {
        if (err instanceof Anthropic.RateLimitError) {
          console.error("Claude rate limited", err.status);
        } else if (err instanceof Anthropic.AuthenticationError) {
          console.error("Claude API key rejected");
        } else if (err instanceof Anthropic.APIError) {
          console.error("Claude API error", err.status, err.message);
        } else {
          console.error("Agent stream failed", err);
        }
        controller.enqueue(
          encoder.encode(`${sentAny ? "\n\n" : ""}Sorry, I couldn't finish that. Please try again in a moment.`)
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
