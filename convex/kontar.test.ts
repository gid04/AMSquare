/// <reference types="vite/client" />
// Connect with Kontar and the Kontar platform feed. Kontar's API is replaced by a fake fetch.
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { decryptToken, encryptToken, pkceChallenge, saleToTransaction, expenseToTransaction } from "./lib/kontar";

const modules = import.meta.glob("./**/*.ts");

Object.assign(process.env, {
    AMSQUARE_LOG_CODES: "1",
    KONTAR_APP_URL: "https://kontar.test",
    KONTAR_CLIENT_ID: "amsquare",
    KONTAR_CLIENT_SECRET: "client-secret",
    KONTAR_REDIRECT_URI: "https://amsquare.test/?kontar=callback",
    KONTAR_TOKEN_KEY: "token-key",
    KONTAR_OWNER_FEED_KEY_ID: "owner",
    KONTAR_OWNER_FEED_SECRET: "feed-secret",
    AMSQUARE_PLATFORM_OWNER_EMAIL: "Boss@x.com",
    CONVEX_SITE_URL: "https://site.convex.test",
});

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

async function signIn(t: ReturnType<typeof convexTest>, email: string) {
    const logs: string[] = [];
    const orig = console.log; console.log = (...a: any[]) => { logs.push(a.join(" ")); };
    await t.mutation(api.auth.completeSignup, { email, firstName: "A", lastName: "B", businessName: "Main", niche: "n", location: "Lagos, Nigeria", legalStructure: "LLC", operationRange: [], size: "1" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    console.log = orig;
    const code = logs.join("\n").match(new RegExp(`OTP for ${email.toLowerCase()}: (\\d{6})`))![1];
    const v: any = await t.mutation(api.auth.verifyOTP, { email, code });
    await t.mutation(api.businesses.ensureDefault, { sessionToken: v.sessionToken }).catch(() => {});
    return v.sessionToken as string;
}

const snapshot = (over: Record<string, unknown> = {}) => ({
    connection_id: "kc1",
    business: { id: "kb1", name: "Ada Bakes", niche: "Food", currency: "XOF", plan: "Enterprise" },
    items: [{ id: "i1", name: "Cake", type: "Product", price: 5000, status: "active", stock: 3 }],
    contacts: [{ id: "c1", name: "Ada", phone: "+229" }],
    sales: [{ id: "s1", date: "2026-12-17", title: "Cake", client_name: "Ada", quantity: 2, unit_price: 5000, amount: 10000, amount_paid: 4000, balance_due: 6000, status: "processing", currency: "XOF" }],
    expenses: [{ id: "e1", date: "2026-12-16", title: "Flour", category: "Supplies", amount: 2500, currency: "XOF" }],
    ids: { items: ["i1"], contacts: ["c1"], sales: ["s1"], expenses: ["e1"] },
    analytics: { month: { totalRevenue: 10000, coreHealthScore: 72 } },
    storefront: { month: { visitors: 40, buyers: 4, conversionPct: 10 } },
    full: true,
    cursor: "2026-12-18T12:00:00.000Z",
    ...over,
});

test("helpers: token encryption, PKCE, mapping", async () => {
    const box = await encryptToken("kta_secret", "k");
    expect(box).not.toContain("kta_secret");
    expect(await decryptToken(box, "k")).toBe("kta_secret");
    await expect(decryptToken(box, "other")).rejects.toThrow();
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    const tx = saleToTransaction(snapshot().sales[0] as any);
    expect(tx).toMatchObject({ type: "credit", amount: 10000, status: "Pending", category: "Sales" });
    expect(tx.notes).toContain("6000 due");
    expect(expenseToTransaction(snapshot().expenses[0] as any)).toMatchObject({ type: "debit", amount: -2500, category: "Supplies" });
});

test("connect, sync, live ping, deletions, read-only rows, disconnect", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const token = await signIn(t, "owner@x.com");

    const calls: { url: string; init?: any }[] = [];
    let data: any = snapshot();
    vi.stubGlobal("fetch", async (url: string, init?: any) => {
        calls.push({ url: String(url), init });
        const u = new URL(String(url));
        if (u.pathname === "/api/amsquare/token") {
            const b = JSON.parse(init.body);
            if (b.client_secret !== "client-secret") return new Response("{}", { status: 401 });
            return Response.json({ access_token: "kta_live", connection_id: "kc1", business: { id: "kb1", name: "Ada Bakes", currency: "XOF", plan: "Enterprise" } });
        }
        if (u.pathname === "/api/amsquare/data") {
            if (init?.headers?.Authorization !== "Bearer kta_live") return new Response("{}", { status: 401 });
            return Response.json(data);
        }
        if (u.pathname === "/api/amsquare/revoke") return Response.json({ revoked: true });
        return new Response("{}", { status: 404 });
    });

    const { url } = await t.mutation(api.kontar.startConnect, { sessionToken: token });
    const auth = new URL(url);
    expect(auth.origin + auth.pathname).toBe("https://kontar.test/connect/amsquare");
    expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
    const state = auth.searchParams.get("state")!;

    await expect(t.action(api.kontar.finishConnect, { sessionToken: token, code: "ktc_x", state: "wrong" })).rejects.toThrow(/expired/);
    const done = await t.action(api.kontar.finishConnect, { sessionToken: token, code: "ktc_x", state });
    expect(done.name).toBe("Ada Bakes");
    // the request can't be replayed
    await expect(t.action(api.kontar.finishConnect, { sessionToken: token, code: "ktc_x", state })).rejects.toThrow();

    const tokenCall = calls.find((c) => c.url.endsWith("/api/amsquare/token"))!;
    const sent = JSON.parse(tokenCall.init.body);
    expect(sent.webhook_url).toBe("https://site.convex.test/kontar/ping");
    expect(await pkceChallenge(sent.code_verifier)).toBe(auth.searchParams.get("code_challenge"));

    // the new business is active and filled in
    const me: any = await t.query(api.auth.me, { sessionToken: token });
    expect(me.businessName).toBe("Ada Bakes");
    const txs = await t.query(api.transactions.getTransactions, { sessionToken: token });
    expect(txs.map((x: any) => x.amount).sort()).toEqual([-2500, 10000]);
    const services = await t.query(api.services.getServices, { sessionToken: token });
    expect(services.length).toBe(1);
    // a Kontar product keeps its one price (it has no plans), in the shop's currency
    expect(services[0]).toMatchObject({ type: "Product", price: 5000, source: "kontar" });
    expect(services[0].plans).toBeUndefined();
    expect(me.currency).toBe("XOF");
    // a currency picked in Settings doesn't relabel Kontar's amounts
    await t.mutation(api.auth.updateUser, { sessionToken: token, updates: { currency: "USD" } });
    expect(((await t.query(api.auth.me, { sessionToken: token })) as any).currency).toBe("XOF");
    const st: any = await t.query(api.kontar.status, { sessionToken: token });
    expect(st.connection.status).toBe("active");
    expect(st.connection.plan).toBe("Enterprise");
    expect(st.connection.analytics.month.coreHealthScore).toBe(72);
    expect(st.connection.storefront.month.conversionPct).toBe(10);
    expect(st.clientCount).toBe(1);
    // token is stored encrypted
    const conn = await t.run(async (ctx) => ctx.db.query("kontarConnections").first());
    expect(conn!.tokenCiphertext).not.toContain("kta_live");

    // Kontar rows can't be edited here
    await expect(t.mutation(api.transactions.deleteTransaction, { sessionToken: token, transactionId: txs[0]._id })).rejects.toThrow(/Kontar/);

    // a change ping schedules one delayed pull; a second ping right after is ignored
    data = snapshot({
        full: false,
        items: [], contacts: [], expenses: [],
        sales: [{ ...snapshot().sales[0], status: "completed", amount_paid: 10000, balance_due: 0 }],
        ids: { items: ["i1"], contacts: ["c1"], sales: ["s1"], expenses: [] },
        cursor: "2026-12-18T13:00:00.000Z",
    });
    const ping = await t.fetch("/kontar/ping", { method: "POST", body: JSON.stringify({ connection_id: "kc1" }) });
    expect(ping.status).toBe(204);
    expect((await t.mutation(internal.kontar.schedulePingSync, { kontarConnectionId: "kc1" })).scheduled).toBe(false);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const dataCalls = calls.filter((c) => c.url.includes("/api/amsquare/data"));
    expect(dataCalls.at(-1)!.url).toContain("since=2026-12-18T12");
    const after = await t.query(api.transactions.getTransactions, { sessionToken: token });
    expect(after.length).toBe(1); // the expense was deleted in Kontar
    expect(after[0].status).toBe("Completed");

    // unknown connection ids are ignored
    expect((await t.mutation(internal.kontar.schedulePingSync, { kontarConnectionId: "nope" })).scheduled).toBe(false);

    await t.action(api.kontar.disconnect, { sessionToken: token });
    expect(calls.some((c) => c.url.endsWith("/api/amsquare/revoke"))).toBe(true);
    const st2: any = await t.query(api.kontar.status, { sessionToken: token });
    expect(st2.connection.status).toBe("revoked");
    expect((await t.query(api.transactions.getTransactions, { sessionToken: token })).length).toBe(1); // data stays
});

test("a token revoked in Kontar marks the connection disconnected", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const token = await signIn(t, "owner2@x.com");
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
    const user = await t.run(async (ctx) => ctx.db.query("users").first());
    const { connectionId } = await t.mutation(internal.kontar.createConnectedBusiness, {
        ownerId: user!._id, kontarConnectionId: "kc9", kontarBusinessId: "kb9",
        tokenCiphertext: await encryptToken("kta_old", "token-key"), name: "Old",
    });
    await t.action(internal.kontar.syncConnection, { connectionId });
    const st: any = await t.query(api.kontar.status, { sessionToken: token });
    expect(st.connection.status).toBe("revoked");
});

test("only the platform owner can link the Kontar platform feed", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const other = await signIn(t, "someone@x.com");
    const boss = await signIn(t, "boss@x.com");

    expect((await t.query(api.kontar.status, { sessionToken: other })).canLinkPlatformFeed).toBe(false);
    await expect(t.mutation(api.kontar.linkPlatformFeed, { sessionToken: other, link: true })).rejects.toThrow();

    const seen: any[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: any) => {
        seen.push({ url: String(url), headers: init?.headers });
        return Response.json({ merchants: { total: 16 }, plans: { Free: 15 } });
    });
    expect((await t.query(api.kontar.status, { sessionToken: boss })).canLinkPlatformFeed).toBe(true);
    await t.mutation(api.kontar.linkPlatformFeed, { sessionToken: boss, link: true });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(seen[0].url).toBe("https://kontar.test/api/owner-feed");
    expect(seen[0].headers["x-kontar-key"]).toBe("owner");
    expect(seen[0].headers["x-kontar-signature"]).toMatch(/^[0-9a-f]{64}$/);
    const st: any = await t.query(api.kontar.status, { sessionToken: boss });
    expect(st.platformFeed.data.merchants.total).toBe(16);
    expect((await t.query(api.kontar.status, { sessionToken: other })).platformFeed).toBeNull();

    // the business holding the feed is marked so AMSquare's HQ report skips it
    const biz = await t.run(async (ctx) => (await ctx.db.query("businesses").collect()).find((b) => b.kontarPlatformFeed));
    expect(biz!.reportedToHqElsewhere).toBe(true);
});

// A fake Kontar for Sign in with Kontar: every approval yields a new token for Ada's business.
function fakeKontar(user: { id: string; email: string | null; name?: string }) {
    const calls: { url: string; init?: any }[] = [];
    let n = 0;
    vi.stubGlobal("fetch", async (url: string, init?: any) => {
        calls.push({ url: String(url), init });
        const u = new URL(String(url));
        if (u.pathname === "/api/amsquare/token") {
            n++;
            return Response.json({ access_token: `kta_${n}`, connection_id: `kc${n}`, business: { id: "kb1", name: "Ada Bakes", currency: "XOF", plan: "Pro" }, user });
        }
        if (u.pathname === "/api/amsquare/data") return Response.json(snapshot({ connection_id: `kc${n}` }));
        if (u.pathname === "/api/amsquare/revoke") return Response.json({ revoked: true });
        return new Response("{}", { status: 404 });
    });
    return calls;
}

async function kontarSignIn(t: ReturnType<typeof convexTest>, signup: boolean) {
    const { url } = await t.mutation(api.kontar.startSignIn, { signup });
    const auth = new URL(url);
    expect(auth.searchParams.get("intent")).toBe("signin");
    return await t.action(api.kontar.finishSignIn, { code: "ktc_x", state: auth.searchParams.get("state")! });
}

test("sign up with Kontar creates the account; sign in with Kontar signs it in again", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const calls = fakeKontar({ id: "ku1", email: "Ada@Kontar.test", name: "Ada Lovelace" });
    expect(await t.query(api.kontar.signInAvailable, {})).toBe(true);

    // "Sign in" doesn't create accounts: the Kontar token is handed back.
    await expect(kontarSignIn(t, false)).rejects.toThrow(/Sign up with Kontar/);
    expect(calls.filter((c) => c.url.endsWith("/api/amsquare/revoke")).length).toBe(1);

    const first: any = await kontarSignIn(t, true);
    expect(first.status).toBe("signedIn");
    expect(first.firstLogin).toBe(true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const me: any = await t.query(api.auth.me, { sessionToken: first.sessionToken });
    expect(me.email).toBe("ada@kontar.test");
    expect(me.firstName).toBe("Ada");
    expect(me.lastName).toBe("Lovelace");
    expect(me.businessName).toBe("Ada Bakes");
    expect(me.kontarSource).toBe(true);
    const txs = await t.query(api.transactions.getTransactions, { sessionToken: first.sessionToken });
    expect(txs.map((x: any) => x.amount).sort()).toEqual([-2500, 10000]);

    const again: any = await kontarSignIn(t, false);
    expect(again.status).toBe("signedIn");
    expect(again.firstLogin).toBe(false);
    const users = await t.run(async (ctx) => ctx.db.query("users").collect());
    expect(users.length).toBe(1);
    expect(users[0].kontarUserId).toBe("ku1");
    const businesses = await t.run(async (ctx) => ctx.db.query("businesses").collect());
    expect(businesses.length).toBe(1); // the same Kontar business is reused
    const conn = await t.run(async (ctx) => ctx.db.query("kontarConnections").first());
    expect(conn!.kontarConnectionId).toBe("kc3"); // and carries the newest token

    // a request works once
    const { url } = await t.mutation(api.kontar.startSignIn, { signup: false });
    const state = new URL(url).searchParams.get("state")!;
    await t.action(api.kontar.finishSignIn, { code: "ktc_x", state });
    await expect(t.action(api.kontar.finishSignIn, { code: "ktc_x", state })).rejects.toThrow(/expired/);
});

test("an existing account with the same email is linked only after its emailed code", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const owner = await signIn(t, "ada@kontar.test");
    vi.advanceTimersByTime(60_000);
    fakeKontar({ id: "ku1", email: "ada@kontar.test", name: "Ada" });

    const logs: string[] = [];
    const orig = console.log; console.log = (...a: any[]) => { logs.push(a.join(" ")); };
    const res: any = await kontarSignIn(t, true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    console.log = orig;
    expect(res.status).toBe("verifyEmail");
    expect(res.email).toBe("ada@kontar.test");
    expect(res.sessionToken).toBeUndefined();
    const code = logs.join("\n").match(/OTP for ada@kontar.test: (\d{6})/)![1];

    // nothing is linked yet
    expect((await t.run(async (ctx) => ctx.db.query("users").first()))!.kontarUserId).toBeUndefined();
    expect((await t.run(async (ctx) => ctx.db.query("kontarConnections").collect())).length).toBe(0);

    // a wrong link token links nothing
    const wrong: any = await t.mutation(api.auth.verifyOTP, { email: "ada@kontar.test", code, kontarLinkToken: "nope" });
    expect(wrong.ok).toBe(true);
    expect(wrong.kontarLinked).toBe(false);
    vi.advanceTimersByTime(60_000);
    const res2: any = await kontarSignIn(t, true);
    expect(res2.status).toBe("verifyEmail");
    logs.length = 0; console.log = (...a: any[]) => { logs.push(a.join(" ")); };
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    console.log = orig;
    const code2 = logs.join("\n").match(/OTP for ada@kontar.test: (\d{6})/)![1];

    const ok: any = await t.mutation(api.auth.verifyOTP, { email: "ada@kontar.test", code: code2, kontarLinkToken: res2.linkToken });
    expect(ok.kontarLinked).toBe(true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const user = await t.run(async (ctx) => ctx.db.query("users").first());
    expect(user!.kontarUserId).toBe("ku1");
    const me: any = await t.query(api.auth.me, { sessionToken: ok.sessionToken });
    expect(me.businessName).toBe("Ada Bakes");
    expect((await t.run(async (ctx) => ctx.db.query("kontarPendingLinks").collect())).length).toBe(0);

    // from now on Kontar signs this account in directly
    const direct: any = await kontarSignIn(t, false);
    expect(direct.status).toBe("signedIn");
    expect((await t.query(api.auth.me, { sessionToken: direct.sessionToken }))!.email).toBe("ada@kontar.test");
    expect(owner).toBeTruthy();
});

test("sign in with Kontar refuses accounts without an email and team members", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const calls = fakeKontar({ id: "ku9", email: null });
    await expect(kontarSignIn(t, true)).rejects.toThrow(/no email/);
    expect(calls.some((c) => c.url.endsWith("/api/amsquare/revoke"))).toBe(true);

    const owner = await signIn(t, "boss2@x.com");
    const bossUser = await t.run(async (ctx) => ctx.db.query("users").first());
    await t.run(async (ctx) => ctx.db.insert("users", {
        email: "staff@x.com", firstName: "S", lastName: "T", userType: "staff", mainUserId: bossUser!._id,
        businessId: bossUser!.activeBusinessId, accessLevel: "Viewer", invitationStatus: "accepted", createdAt: Date.now(), updatedAt: Date.now(),
    }));
    fakeKontar({ id: "ku8", email: "staff@x.com" });
    await expect(kontarSignIn(t, true)).rejects.toThrow(/team member/);
    expect(owner).toBeTruthy();
});

test("connecting Kontar while signed in lets that owner sign in with Kontar", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const token = await signIn(t, "owner3@x.com");
    fakeKontar({ id: "ku3", email: "different@kontar.test" });
    const { url } = await t.mutation(api.kontar.startConnect, { sessionToken: token });
    await t.action(api.kontar.finishConnect, { sessionToken: token, code: "ktc_x", state: new URL(url).searchParams.get("state")! });
    expect((await t.run(async (ctx) => ctx.db.query("users").first()))!.kontarUserId).toBe("ku3");

    const res: any = await kontarSignIn(t, false);
    expect(res.status).toBe("signedIn");
    expect((await t.query(api.auth.me, { sessionToken: res.sessionToken }))!.email).toBe("owner3@x.com");
});
