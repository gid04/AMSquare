/// <reference types="vite/client" />
// Deleting an AMSquare account from Settings, and when the Kontar account it was made with is deleted.
// Kontar's API is replaced by a fake fetch.
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { createSession } from "./lib/session";

const modules = import.meta.glob("./**/*.ts");

Object.assign(process.env, {
    AMSQUARE_LOG_CODES: "1",
    KONTAR_APP_URL: "https://kontar.test",
    KONTAR_CLIENT_ID: "amsquare",
    KONTAR_CLIENT_SECRET: "client-secret",
    KONTAR_REDIRECT_URI: "https://amsquare.test/?kontar=callback",
    KONTAR_TOKEN_KEY: "token-key",
    CONVEX_SITE_URL: "https://site.convex.test",
});

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

type T = ReturnType<typeof convexTest>;

async function captureLogs<R>(fn: () => Promise<R>): Promise<{ result: R; logs: string }> {
    const lines: string[] = [];
    const orig = console.log; console.log = (...a: any[]) => { lines.push(a.join(" ")); };
    try {
        const result = await fn();
        return { result, logs: lines.join("\n") };
    } finally {
        console.log = orig;
    }
}

async function emailSignUp(t: T, email: string) {
    const { logs } = await captureLogs(async () => {
        await t.mutation(api.auth.completeSignup, { email, firstName: "A", lastName: "B", businessName: "Main", niche: "n", location: "Lagos, Nigeria", legalStructure: "LLC", operationRange: [], size: "1" });
        await t.finishAllScheduledFunctions(vi.runAllTimers);
    });
    const code = logs.match(new RegExp(`OTP for ${email.toLowerCase()}: (\\d{6})`))![1];
    const v: any = await t.mutation(api.auth.verifyOTP, { email, code });
    await t.mutation(api.businesses.ensureDefault, { sessionToken: v.sessionToken }).catch(() => {});
    return v.sessionToken as string;
}

const snapshot = (connection_id: string) => ({
    connection_id,
    business: { id: "kb1", name: "Ada Bakes", niche: "Food", currency: "XOF", plan: "Pro" },
    items: [{ id: "i1", name: "Cake", type: "Product", price: 5000, status: "active", stock: 3 }],
    contacts: [{ id: "c1", name: "Ada", phone: "+229" }],
    sales: [{ id: "s1", date: "2026-12-17", title: "Cake", client_name: "Ada", quantity: 1, unit_price: 5000, amount: 5000, amount_paid: 5000, balance_due: 0, status: "completed", currency: "XOF" }],
    expenses: [],
    ids: { items: ["i1"], contacts: ["c1"], sales: ["s1"], expenses: [] },
    full: true,
    cursor: "2026-12-18T12:00:00.000Z",
});

// A fake Kontar. Set `deleted` to the Kontar user id once that Kontar account is deleted.
function fakeKontar(user: { id: string; email: string; name?: string }) {
    const state = { deleted: "" as string, revoked: [] as string[] };
    let n = 0;
    vi.stubGlobal("fetch", async (url: string, init?: any) => {
        const u = new URL(String(url));
        const auth = String(init?.headers?.Authorization ?? "");
        if (u.pathname === "/api/amsquare/token") {
            n++;
            return Response.json({ access_token: `kta_${n}`, connection_id: `kc${n}`, business: { id: "kb1", name: "Ada Bakes", currency: "XOF", plan: "Pro" }, user });
        }
        if (u.pathname === "/api/amsquare/data") {
            if (state.deleted) return Response.json({ error: "account_deleted", kontar_user_id: state.deleted }, { status: 401 });
            return Response.json(snapshot(`kc${n}`));
        }
        if (u.pathname === "/api/amsquare/revoke") {
            state.revoked.push(auth.replace("Bearer ", ""));
            return state.deleted ? Response.json({ error: "invalid_token" }, { status: 401 }) : Response.json({ revoked: true });
        }
        return new Response("{}", { status: 404 });
    });
    return state;
}

async function kontarSignIn(t: T, signup: boolean) {
    const { url } = await t.mutation(api.kontar.startSignIn, { signup });
    return await t.action(api.kontar.finishSignIn, { code: "ktc_x", state: new URL(url).searchParams.get("state")! });
}

async function syncAllConnections(t: T) {
    const conns = await t.run(async (ctx) => ctx.db.query("kontarConnections").collect());
    for (const c of conns) await t.action(internal.kontar.syncConnection, { connectionId: c._id });
}

const count = (t: T, table: any) => t.run(async (ctx) => (await ctx.db.query(table).collect()).length);

test("an account made by Sign up with Kontar is deleted with its Kontar account", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const kontar = fakeKontar({ id: "ku1", email: "ada@kontar.test", name: "Ada Lovelace" });
    const res: any = await kontarSignIn(t, true);
    expect(res.status).toBe("signedIn");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const user = await t.run(async (ctx) => ctx.db.query("users").first());
    expect(user!.createdVia).toBe("kontar");
    expect(await count(t, "transactions")).toBe(1);

    kontar.deleted = "ku1";
    const { logs } = await captureLogs(async () => {
        await syncAllConnections(t);
        await t.finishAllScheduledFunctions(vi.runAllTimers);
    });
    for (const table of ["users", "businesses", "kontarConnections", "transactions", "services", "clients", "sessions"]) {
        expect(await count(t, table), table).toBe(0);
    }
    expect(await t.query(api.auth.me, { sessionToken: res.sessionToken })).toBeNull();
    expect(logs).toContain("Kontar deletion email to ada@kontar.test");
});

test("accounts made before createdVia existed are recognised by their first Kontar connection", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const kontar = fakeKontar({ id: "ku1", email: "ada@kontar.test" });
    await kontarSignIn(t, true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    // What the live accounts made on Dec 24 look like: no createdVia.
    await t.run(async (ctx) => {
        const u = await ctx.db.query("users").first();
        await ctx.db.patch(u!._id, { createdVia: undefined });
    });
    kontar.deleted = "ku1";
    await captureLogs(async () => { await syncAllConnections(t); await t.finishAllScheduledFunctions(vi.runAllTimers); });
    expect(await count(t, "users")).toBe(0);
});

test("an account that existed first and was linked to Kontar later is only unlinked", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const owner = await emailSignUp(t, "ada@kontar.test");
    vi.advanceTimersByTime(60_000);
    const kontar = fakeKontar({ id: "ku1", email: "ada@kontar.test" });

    const { result: pending, logs } = await captureLogs(async () => {
        const r: any = await kontarSignIn(t, true);
        await t.finishAllScheduledFunctions(vi.runAllTimers);
        return r;
    });
    expect(pending.status).toBe("verifyEmail");
    const code = logs.match(/OTP for ada@kontar.test: (\d{6})/)![1];
    const linked: any = await t.mutation(api.auth.verifyOTP, { email: "ada@kontar.test", code, kontarLinkToken: pending.linkToken });
    expect(linked.kontarLinked).toBe(true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    kontar.deleted = "ku1";
    await syncAllConnections(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const user = await t.run(async (ctx) => ctx.db.query("users").first());
    expect(user).not.toBeNull();
    expect(user!.kontarUserId).toBeUndefined();
    const conn = await t.run(async (ctx) => ctx.db.query("kontarConnections").first());
    expect(conn!.status).toBe("revoked");
    expect(conn!.lastError).toBe("Kontar account deleted.");
    expect(await count(t, "transactions")).toBe(1); // the copied records stay
    const notes = await t.run(async (ctx) => ctx.db.query("notifications").collect());
    expect(notes.some((x) => x.title === "Kontar account deleted")).toBe(true);
    expect(await t.query(api.auth.me, { sessionToken: owner })).not.toBeNull();

    // Sign in with Kontar no longer signs this account in directly: a Kontar account with the same
    // email has to prove the AMSquare account is theirs with an emailed code again.
    kontar.deleted = "";
    const again: any = await captureLogs(() => kontarSignIn(t, false));
    expect(again.result.status).toBe("verifyEmail");
});

test("a deleted Kontar account that isn't the owner's only disconnects that business", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const kontar = fakeKontar({ id: "ku1", email: "ada@kontar.test" });
    await kontarSignIn(t, true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    kontar.deleted = "someone-else";
    await syncAllConnections(t);
    expect(await count(t, "users")).toBe(1);
    const conn = await t.run(async (ctx) => ctx.db.query("kontarConnections").first());
    expect(conn!.status).toBe("revoked");
    expect((await t.run(async (ctx) => ctx.db.query("users").first()))!.kontarUserId).toBe("ku1");
});

test("a plain 401 still means disconnected in Kontar, nothing is deleted", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    fakeKontar({ id: "ku1", email: "ada@kontar.test" });
    await kontarSignIn(t, true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.stubGlobal("fetch", async () => Response.json({ error: "invalid_token" }, { status: 401 }));
    await syncAllConnections(t);
    expect(await count(t, "users")).toBe(1);
    const conn = await t.run(async (ctx) => ctx.db.query("kontarConnections").first());
    expect(conn!.lastError).toBe("Disconnected in Kontar.");
});

test("Settings: an owner's delete needs their email and removes businesses, team, chats and Kontar links", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const kontar = fakeKontar({ id: "ku1", email: "ada@kontar.test" });
    const res: any = await kontarSignIn(t, true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const s = res.sessionToken as string;
    const owner = await t.run(async (ctx) => ctx.db.query("users").first());
    await t.run(async (ctx) => ctx.db.insert("users", {
        email: "staff@x.com", firstName: "S", lastName: "T", userType: "staff", mainUserId: owner!._id,
        businessId: owner!.activeBusinessId, accessLevel: "Viewer", invitationStatus: "accepted", createdAt: Date.now(), updatedAt: Date.now(),
    }));
    await t.mutation(api.agentChats.save, { sessionToken: s, messages: [{ id: "1", role: "user", text: "Hi", timestamp: Date.now() }] });

    const summary: any = await t.query(api.auth.deletionSummary, { sessionToken: s });
    expect(summary).toMatchObject({ kind: "owner", businesses: ["Ada Bakes"], teamMembers: 1, kontarConnected: true });

    await expect(t.mutation(api.auth.deleteAccount, { sessionToken: s, confirmEmail: "wrong@x.com" })).rejects.toThrow(/doesn't match/);
    expect(await count(t, "users")).toBe(2);

    await t.mutation(api.auth.deleteAccount, { sessionToken: s, confirmEmail: " Ada@Kontar.test " });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    for (const table of ["users", "businesses", "kontarConnections", "transactions", "clients", "sessions", "agentChats"]) {
        expect(await count(t, table), table).toBe(0);
    }
    // The Kontar token is switched off in Kontar; the Kontar account itself is untouched.
    expect(kontar.revoked).toEqual(["kta_1"]);
});

test("Settings: a team member's delete removes only their own login", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const owner = await emailSignUp(t, "boss@x.com");
    const ownerUser = await t.run(async (ctx) => ctx.db.query("users").first());
    const staffId = await t.run(async (ctx) => ctx.db.insert("users", {
        email: "staff@x.com", firstName: "S", lastName: "T", userType: "staff", mainUserId: ownerUser!._id,
        businessId: ownerUser!.activeBusinessId, accessLevel: "Viewer", invitationStatus: "accepted", createdAt: Date.now(), updatedAt: Date.now(),
    }));
    const staffSession = await t.run(async (ctx) => createSession(ctx, staffId));
    const summary: any = await t.query(api.auth.deletionSummary, { sessionToken: staffSession });
    expect(summary).toEqual({ kind: "staff", businessName: "Main" });
    await t.mutation(api.auth.deleteAccount, { sessionToken: staffSession, confirmEmail: "staff@x.com" });
    expect(await t.run(async (ctx) => ctx.db.get(staffId))).toBeNull();
    expect(await count(t, "businesses")).toBe(1);
    expect(await t.query(api.auth.me, { sessionToken: owner })).not.toBeNull();
});
