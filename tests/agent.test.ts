// @vitest-environment node
import { beforeEach, expect, test, vi } from "vitest";

const me = vi.fn();
vi.mock("convex/browser", () => ({ ConvexHttpClient: class { query = me; } }));
const streamArgs: any[] = [];
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error { status = 500; }
  class Anthropic {
    static APIError = APIError; static RateLimitError = class extends APIError {}; static AuthenticationError = class extends APIError {};
    beta = { messages: { stream: (args: any) => {
      streamArgs.push(args);
      const events = [{ type: "content_block_delta", delta: { type: "text_delta", text: "Hello " } }, { type: "content_block_delta", delta: { type: "text_delta", text: "Gideon" } }];
      return { async *[Symbol.asyncIterator]() { yield* events; }, finalMessage: async () => ({ stop_reason: "end_turn" }) };
    } } };
  }
  return { default: Anthropic };
});

const call = async (body: object) => {
  const { POST } = await import("../api/agent");
  return POST(new Request("http://x/api/agent", { method: "POST", body: JSON.stringify(body) }));
};

beforeEach(() => { process.env.amsquare_api_key = "k"; process.env.VITE_CONVEX_URL = "https://c"; me.mockReset(); streamArgs.length = 0; });

test("rejects missing or expired sessions and wrong roles", async () => {
  expect((await call({ messages: [] })).status).toBe(401);
  me.mockResolvedValue(null);
  expect((await call({ sessionToken: "t", messages: [{ role: "user", content: "hi" }] })).status).toBe(401);
  me.mockResolvedValue({ userType: "staff", accessLevel: "Viewer" });
  expect((await call({ sessionToken: "t", messages: [{ role: "user", content: "hi" }] })).status).toBe(403);
  delete process.env.amsquare_api_key;
  expect((await call({ sessionToken: "t" })).status).toBe(503);
});

test("streams Claude's answer and builds the prompt on the server", async () => {
  me.mockResolvedValueOnce({ userType: "main" }).mockResolvedValueOnce({ transactions: { revenue: 10 } });
  const res = await call({ sessionToken: "t", kind: "chat", agent: { name: "Ralph", personality: "pirate", context: "Revenue: 1800000" },
    messages: [{ role: "assistant", content: "welcome" }, { role: "user", content: [{ inlineData: { mimeType: "image/png", data: "AAAA" } }, { text: "what is this?" }] }] });
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("Hello Gideon");
  const a = streamArgs[0];
  expect(a.model).toBe("claude-opus-5-5");
  expect(a.fallbacks).toBe("default");
  expect(a.system).toContain("You are Ralph");
  expect(a.system).toContain("pirate");
  // Business data comes from Convex on the server, never from the browser
  expect(a.system).toContain('"revenue": 10');
  expect(a.system).not.toContain("1800000");
  expect(a.system).toContain("Never invent");
  expect(a.messages[0].role).toBe("user"); // leading assistant welcome dropped
  expect(a.messages[0].content[0].type).toBe("image");
  expect(a.output_config.effort).toBe("low");
  expect(a.temperature).toBeUndefined();
});

test("reports use the report prompt at high effort", async () => {
  me.mockResolvedValueOnce({ userType: "staff", accessLevel: "Manager" }).mockResolvedValueOnce({ transactions: { count: 0 } });
  const res = await call({ sessionToken: "t", kind: "report", topic: "Q4 cash forecast" });
  expect(await res.text()).toBe("Hello Gideon");
  expect(streamArgs[0].messages[0].content).toContain("Q4 cash forecast");
  expect(streamArgs[0].messages[0].content).toContain('"count": 0');
  expect(streamArgs[0].output_config.effort).toBe("high");
});
