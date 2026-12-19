/// <reference types="vite/client" />
// Ralph's conversations are saved per person and per business, and nobody else can read them.
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { currencyForLocation, formatMoney } from "./lib/currency";

const modules = import.meta.glob("./**/*.ts");
Object.assign(process.env, { AMSQUARE_LOG_CODES: "1" });
afterEach(() => { vi.useRealTimers(); });

async function signIn(t: ReturnType<typeof convexTest>, email: string, location = "Lagos, Nigeria") {
    const logs: string[] = [];
    const orig = console.log; console.log = (...a: any[]) => { logs.push(a.join(" ")); };
    await t.mutation(api.auth.completeSignup, { email, firstName: "A", lastName: "B", businessName: "Main", niche: "n", location, legalStructure: "LLC", operationRange: [], size: "1" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    console.log = orig;
    const code = logs.join("\n").match(new RegExp(`OTP for ${email.toLowerCase()}: (\\d{6})`))![1];
    const v: any = await t.mutation(api.auth.verifyOTP, { email, code });
    await t.mutation(api.businesses.ensureDefault, { sessionToken: v.sessionToken }).catch(() => {});
    return v.sessionToken as string;
}

const msg = (id: string, role: "user" | "model", text: string) => ({ id, role, text, timestamp: Date.now() });

test("a conversation is saved, listed, reopened, updated and deleted", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const s = await signIn(t, "owner@x.com");
    const id = await t.mutation(api.agentChats.save, { sessionToken: s, messages: [msg("1", "user", "How much did we spend in March?"), msg("2", "model", "You spent 120,000 NGN.")] });
    let list = await t.query(api.agentChats.list, { sessionToken: s });
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe("How much did we spend in March?");
    expect(list[0].preview).toBe("You spent 120,000 NGN.");

    await t.mutation(api.agentChats.save, { sessionToken: s, chatId: id, messages: [msg("1", "user", "How much did we spend in March?"), msg("2", "model", "You spent 120,000 NGN."), msg("3", "user", "And April?")] });
    const chat = await t.query(api.agentChats.get, { sessionToken: s, chatId: id });
    expect(chat?.messages.map((m) => m.text)).toEqual(["How much did we spend in March?", "You spent 120,000 NGN.", "And April?"]);

    await t.mutation(api.agentChats.remove, { sessionToken: s, chatId: id });
    list = await t.query(api.agentChats.list, { sessionToken: s });
    expect(list).toHaveLength(0);
});

test("conversations stay with their business and their owner", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const a = await signIn(t, "a@x.com");
    const b = await signIn(t, "b@x.com");
    const id = await t.mutation(api.agentChats.save, { sessionToken: a, messages: [msg("1", "user", "Private question")] });
    expect(await t.query(api.agentChats.get, { sessionToken: b, chatId: id })).toBeNull();
    await expect(t.mutation(api.agentChats.save, { sessionToken: b, chatId: id, messages: [] })).rejects.toThrow();
    await t.mutation(api.agentChats.remove, { sessionToken: b, chatId: id });
    expect(await t.query(api.agentChats.list, { sessionToken: a })).toHaveLength(1);

    // Another business of the same owner starts with an empty history.
    const other = await t.mutation(api.businesses.create, { sessionToken: a, name: "Second", kind: "Business" });
    await t.mutation(api.businesses.switchTo, { sessionToken: a, businessId: (other as any).businessId ?? other });
    expect(await t.query(api.agentChats.list, { sessionToken: a })).toHaveLength(0);
});

test("the business currency comes from Settings, else the location", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const s = await signIn(t, "c@x.com", "Porto-Novo, Benin");
    expect((await t.query(api.auth.me, { sessionToken: s }) as any).currency).toBe("XOF");
    await t.mutation(api.auth.updateUser, { sessionToken: s, updates: { currency: "EUR" } });
    expect((await t.query(api.auth.me, { sessionToken: s }) as any).currency).toBe("EUR");
    await t.mutation(api.auth.updateUser, { sessionToken: s, updates: { currency: "not a code" } });
    expect((await t.query(api.auth.me, { sessionToken: s }) as any).currency).toBe("EUR");
});

test("currency helpers", () => {
    expect(currencyForLocation("Lagos, Nigeria")).toBe("NGN");
    expect(currencyForLocation("Cotonou")).toBe("XOF");
    expect(currencyForLocation("Somewhere")).toBeNull();
    expect(formatMoney(7750, "XOF", "en-GB")).toBe("7,750 XOF");
    expect(formatMoney(1250.5, "USD", "en-US")).toBe("$1,250.50");
});
