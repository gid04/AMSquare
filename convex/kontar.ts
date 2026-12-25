// Connect with Kontar: an AMSquare owner adds a business by connecting their Kontar account.
// Kontar is the place those records are edited; AMSquare keeps a live, read-only copy.
//
//   startConnect   -> browser goes to Kontar's consent screen (OAuth code + PKCE)
//   finishConnect  -> code swapped for a read-only token, business created, first sync
//   syncConnection -> pulls changes (on Kontar's change ping, every 15 minutes, or "Sync now")
//   disconnect     -> revokes the token in Kontar; the data already copied stays
//   kontarAccountDeleted -> the Kontar account was deleted: an AMSquare account made with it goes too,
//                     one that existed first is only unlinked
//
// Sign in / Sign up with Kontar uses the same Kontar approval before anyone is signed in to AMSquare:
//   startSignIn    -> browser goes to Kontar's consent screen (intent=signin)
//   finishSignIn   -> code swapped for the token and the merchant's Kontar identity, then
//                     auth.signInWithKontar signs them in, creates their account, or asks for an
//                     emailed code when an unlinked AMSquare account already uses that email.
//
// Kontar's platform owner can also link Kontar's platform-wide figures to their own Kontar
// business (linkPlatformFeed). Only the account whose email matches AMSQUARE_PLATFORM_OWNER_EMAIL can.
import { v } from "convex/values";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { Doc, Id } from "./_generated/dataModel";
import { activeBusinessOf, normalizeEmail, requireMember, requireUser, sha256Hex } from "./lib/session";
import { linkKontarBusiness } from "./lib/kontarLink";
import { deleteUserAccount, wasCreatedWithKontar } from "./lib/accountDeletion";
import {
    KontarSnapshot, authorizeUrl, connectConfigured, contactToClient, decryptToken, encryptToken, expenseToTransaction,
    feedConfigured, hmacHex, itemToService, kontarConfig, pkceChallenge, randomUrlToken, saleToTransaction,
} from "./lib/kontar";

const AUTH_REQUEST_TTL_MS = 10 * 60 * 1000;
const PING_DELAY_MS = 15 * 1000;

function requireOwner(user: Doc<"users">) {
    if (user.userType !== "main") throw new Error("Only the account owner can connect Kontar.");
}

export const isPlatformOwner = (user: Doc<"users">) => {
    const c = kontarConfig();
    return feedConfigured(c) && user.userType === "main" && normalizeEmail(user.email) === c.platformOwnerEmail;
};

// ---------------------------------------------------------------------------------------------
// What the app shows for the active business
// ---------------------------------------------------------------------------------------------

export const status = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const c = kontarConfig();
        const conn = await ctx.db
            .query("kontarConnections")
            .withIndex("by_business", (q) => q.eq("businessId", m.business._id))
            .first();
        const feed = m.business.kontarPlatformFeed
            ? await ctx.db.query("kontarPlatformFeeds").withIndex("by_business", (q) => q.eq("businessId", m.business._id)).first()
            : null;
        const owner = m.role === "Admin";
        return {
            canConnect: owner && connectConfigured(c),
            connection: conn
                ? {
                    status: conn.status,
                    plan: conn.plan,
                    currency: conn.currency,
                    lastSyncedAt: conn.lastSyncedAt,
                    lastError: conn.lastError,
                    analytics: conn.analytics ?? null,
                    storefront: conn.storefront ?? null,
                }
                : null,
            clientCount: conn
                ? (await ctx.db.query("clients").withIndex("by_business", (q) => q.eq("businessId", m.business._id)).collect()).length
                : 0,
            platformFeed: feed && isPlatformOwner(m.user)
                ? { data: feed.data, fetchedAt: feed.fetchedAt, lastError: feed.lastError }
                : null,
            canLinkPlatformFeed: isPlatformOwner(m.user),
            platformFeedLinked: Boolean(m.business.kontarPlatformFeed),
            // Where the feed lives when it isn't this business, so the dashboard doesn't offer it everywhere.
            platformFeedElsewhere: isPlatformOwner(m.user) && !m.business.kontarPlatformFeed
                ? (await ctx.db.query("businesses").withIndex("by_owner", (q) => q.eq("ownerId", m.user._id)).collect())
                    .find((b) => b.kontarPlatformFeed)?.name ?? null
                : null,
        };
    },
});

// ---------------------------------------------------------------------------------------------
// Connecting
// ---------------------------------------------------------------------------------------------

export const startConnect = mutation({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        requireOwner(user);
        const c = kontarConfig();
        if (!connectConfigured(c)) throw new Error("Connect with Kontar isn't set up yet.");
        const state = randomUrlToken(24);
        const verifier = randomUrlToken(48);
        await ctx.db.insert("kontarAuthRequests", {
            ownerId: user._id,
            stateHash: await sha256Hex(state),
            verifier,
            expiresAt: Date.now() + AUTH_REQUEST_TTL_MS,
        });
        return { url: authorizeUrl(c, state, await pkceChallenge(verifier)) };
    },
});

// The state must belong to this owner and still be fresh. Each request works once.
export const consumeAuthRequest = internalMutation({
    args: { sessionToken: v.string(), state: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        requireOwner(user);
        const stateHash = await sha256Hex(args.state);
        const row = await ctx.db
            .query("kontarAuthRequests")
            .withIndex("by_state_hash", (q) => q.eq("stateHash", stateHash))
            .first();
        if (!row || row.ownerId !== user._id) return null;
        await ctx.db.delete(row._id);
        if (row.expiresAt < Date.now()) return null;
        return { ownerId: user._id, verifier: row.verifier };
    },
});

export const createConnectedBusiness = internalMutation({
    args: {
        ownerId: v.id("users"),
        kontarConnectionId: v.string(),
        kontarBusinessId: v.string(),
        tokenCiphertext: v.string(),
        name: v.string(),
        plan: v.optional(v.string()),
        currency: v.optional(v.string()),
        kontarUserId: v.optional(v.string()),
    },
    handler: async (ctx, args) => await linkKontarBusiness(ctx, args),
});

type KontarTokenResponse = {
    access_token: string;
    connection_id: string;
    business?: { id?: string; name?: string; plan?: string; currency?: string };
    user?: { id?: string; email?: string | null; name?: string | null };
};

// Swaps Kontar's single-use code for a read-only token (Konta api/_shared/amsquareConnect.js).
async function exchangeCode(c: ReturnType<typeof kontarConfig>, code: string, verifier: string): Promise<KontarTokenResponse> {
    const siteUrl = process.env.CONVEX_SITE_URL;
    const res = await fetch(`${c.appUrl}/api/amsquare/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            client_id: c.clientId,
            client_secret: c.clientSecret,
            code,
            code_verifier: verifier,
            redirect_uri: c.redirectUri,
            webhook_url: siteUrl ? `${siteUrl}/kontar/ping` : undefined,
        }),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) {
        console.error("[kontar] token exchange failed", res.status, body?.error);
        throw new Error("Kontar didn't accept the connection. Please try again.");
    }
    return body as KontarTokenResponse;
}

// Hands a token we won't use back to Kontar so it stops working there too.
async function revokeToken(c: ReturnType<typeof kontarConfig>, token: string) {
    try {
        await fetch(`${c.appUrl}/api/amsquare/revoke`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    } catch (err) {
        console.warn("[kontar] revoke call failed", err);
    }
}

export const finishConnect = action({
    args: { sessionToken: v.string(), code: v.string(), state: v.string() },
    handler: async (ctx, args): Promise<{ businessId: Id<"businesses">; name: string }> => {
        const c = kontarConfig();
        if (!connectConfigured(c)) throw new Error("Connect with Kontar isn't set up yet.");
        const req = await ctx.runMutation(internal.kontar.consumeAuthRequest, { sessionToken: args.sessionToken, state: args.state });
        if (!req) throw new Error("This Kontar request has expired. Please connect again.");

        const body = await exchangeCode(c, args.code, req.verifier);
        const { businessId, connectionId } = await ctx.runMutation(internal.kontar.createConnectedBusiness, {
            ownerId: req.ownerId,
            kontarConnectionId: String(body.connection_id),
            kontarBusinessId: String(body.business?.id ?? ""),
            tokenCiphertext: await encryptToken(body.access_token, c.tokenKey),
            name: String(body.business?.name ?? "Kontar business"),
            plan: body.business?.plan,
            currency: body.business?.currency,
            // Lets this owner use Sign in with Kontar from now on: they are signed in, so it's their account.
            kontarUserId: body.user?.id ? String(body.user.id) : undefined,
        });
        await ctx.runAction(internal.kontar.syncConnection, { connectionId });
        return { businessId, name: String(body.business?.name ?? "") };
    },
});

// ---------------------------------------------------------------------------------------------
// Sign in / Sign up with Kontar
// ---------------------------------------------------------------------------------------------

// Whether the login and signup screens show the Kontar button.
export const signInAvailable = query({
    args: {},
    handler: async () => connectConfigured(kontarConfig()),
});

export const startSignIn = mutation({
    // signup: started from the signup screen, where the person accepted AMSquare's terms.
    args: { signup: v.optional(v.boolean()) },
    handler: async (ctx, args) => {
        const c = kontarConfig();
        if (!connectConfigured(c)) throw new Error("Sign in with Kontar isn't set up yet.");
        // Requests nobody finished are cleared as new ones come in.
        const stale = await ctx.db.query("kontarAuthRequests").withIndex("by_expires", (q) => q.lt("expiresAt", Date.now())).take(25);
        for (const r of stale) await ctx.db.delete(r._id);
        const state = randomUrlToken(24);
        const verifier = randomUrlToken(48);
        await ctx.db.insert("kontarAuthRequests", {
            purpose: "signin",
            allowSignup: args.signup === true,
            stateHash: await sha256Hex(state),
            verifier,
            expiresAt: Date.now() + AUTH_REQUEST_TTL_MS,
        });
        return { url: authorizeUrl(c, state, await pkceChallenge(verifier), "signin") };
    },
});

export const consumeSignInRequest = internalMutation({
    args: { state: v.string() },
    handler: async (ctx, args) => {
        const stateHash = await sha256Hex(args.state);
        const row = await ctx.db
            .query("kontarAuthRequests")
            .withIndex("by_state_hash", (q) => q.eq("stateHash", stateHash))
            .first();
        if (!row || row.purpose !== "signin") return null;
        await ctx.db.delete(row._id);
        if (row.expiresAt < Date.now()) return null;
        return { verifier: row.verifier, allowSignup: row.allowSignup === true };
    },
});

type SignInResult =
    | { status: "signedIn"; sessionToken: string; firstLogin: boolean; email: string }
    | { status: "verifyEmail"; email: string; linkToken: string };

export const finishSignIn = action({
    args: { code: v.string(), state: v.string() },
    handler: async (ctx, args): Promise<SignInResult> => {
        const c = kontarConfig();
        if (!connectConfigured(c)) throw new Error("Sign in with Kontar isn't set up yet.");
        const req = await ctx.runMutation(internal.kontar.consumeSignInRequest, { state: args.state });
        if (!req) throw new Error("This Kontar sign-in has expired. Please try again.");

        const body = await exchangeCode(c, args.code, req.verifier);
        const kontarUserId = body.user?.id ? String(body.user.id) : "";
        const email = normalizeEmail(String(body.user?.email ?? ""));
        if (!kontarUserId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            await revokeToken(c, body.access_token);
            throw new Error("Your Kontar account has no email address. Add one in Kontar, then try again.");
        }

        const result: SignInResult | { status: "refused"; error: string } = await ctx.runMutation(internal.auth.signInWithKontar, {
            kontarUserId,
            email,
            name: String(body.user?.name ?? ""),
            kontarConnectionId: String(body.connection_id),
            kontarBusinessId: String(body.business?.id ?? ""),
            tokenCiphertext: await encryptToken(body.access_token, c.tokenKey),
            businessName: String(body.business?.name ?? "Kontar business"),
            plan: body.business?.plan,
            currency: body.business?.currency,
            allowSignup: req.allowSignup,
        });
        if (result.status === "refused") {
            await revokeToken(c, body.access_token);
            throw new Error(result.error);
        }
        return result;
    },
});

export const expiredPendingLinks = internalQuery({
    args: {},
    handler: async (ctx) =>
        await ctx.db.query("kontarPendingLinks").withIndex("by_expires", (q) => q.lt("expiresAt", Date.now())).take(50),
});

export const deletePendingLink = internalMutation({
    args: { id: v.id("kontarPendingLinks") },
    handler: async (ctx, args) => {
        if (await ctx.db.get(args.id)) await ctx.db.delete(args.id);
    },
});

// A pending link nobody confirmed: its Kontar token is revoked in Kontar and the row removed (convex/crons.ts).
export const cleanupPendingLinks = internalAction({
    args: {},
    handler: async (ctx): Promise<{ removed: number }> => {
        const c = kontarConfig();
        const rows: Doc<"kontarPendingLinks">[] = await ctx.runQuery(internal.kontar.expiredPendingLinks, {});
        for (const row of rows) {
            if (c.tokenKey) {
                try { await revokeToken(c, await decryptToken(row.tokenCiphertext, c.tokenKey)); } catch { /* unreadable: nothing to revoke */ }
            }
            await ctx.runMutation(internal.kontar.deletePendingLink, { id: row._id });
        }
        return { removed: rows.length };
    },
});

// ---------------------------------------------------------------------------------------------
// Syncing
// ---------------------------------------------------------------------------------------------

export const getConnection = internalQuery({
    args: { connectionId: v.id("kontarConnections") },
    handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const markConnection = internalMutation({
    args: {
        connectionId: v.id("kontarConnections"),
        status: v.optional(v.union(v.literal("active"), v.literal("revoked"))),
        lastError: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        await ctx.db.patch(args.connectionId, {
            ...(args.status ? { status: args.status } : {}),
            lastError: args.lastError,
            syncScheduledAt: undefined,
            updatedAt: Date.now(),
        });
    },
});

export const syncConnection = internalAction({
    args: { connectionId: v.id("kontarConnections") },
    handler: async (ctx, args): Promise<{ synced: boolean }> => {
        const c = kontarConfig();
        const conn: Doc<"kontarConnections"> | null = await ctx.runQuery(internal.kontar.getConnection, { connectionId: args.connectionId });
        if (!conn || conn.status !== "active" || !c.tokenKey) return { synced: false };
        let token: string;
        try {
            token = await decryptToken(conn.tokenCiphertext, c.tokenKey);
        } catch {
            await ctx.runMutation(internal.kontar.markConnection, { connectionId: conn._id, lastError: "Token unreadable. Connect Kontar again." });
            return { synced: false };
        }
        const url = new URL(`${c.appUrl}/api/amsquare/data`);
        if (conn.cursor) url.searchParams.set("since", conn.cursor);
        try {
            const res = await fetch(url.toString(), { headers: { Authorization: `Bearer ${token}` } });
            if (res.status === 401) {
                const body: any = await res.json().catch(() => ({}));
                if (body?.error === "account_deleted" && body.kontar_user_id) {
                    // Only this token's holder gets this answer from Kontar, so it can be trusted.
                    await ctx.runMutation(internal.kontar.kontarAccountDeleted, { connectionId: conn._id, kontarUserId: String(body.kontar_user_id) });
                    return { synced: false };
                }
                await ctx.runMutation(internal.kontar.markConnection, { connectionId: conn._id, status: "revoked", lastError: "Disconnected in Kontar." });
                return { synced: false };
            }
            if (!res.ok) throw new Error(`Kontar answered ${res.status}`);
            const snapshot = (await res.json()) as KontarSnapshot;
            await ctx.runMutation(internal.kontar.applySnapshot, { connectionId: conn._id, snapshot });
            return { synced: true };
        } catch (err: any) {
            await ctx.runMutation(internal.kontar.markConnection, { connectionId: conn._id, lastError: String(err?.message || err).slice(0, 200) });
            return { synced: false };
        }
    },
});

// Kontar says the Kontar account behind this connection was deleted.
//  - The AMSquare account was made by Sign up with Kontar with that Kontar account: it is deleted too,
//    with everything in it, and the owner gets an email saying so.
//  - The AMSquare account existed first and was linked to Kontar later: it stays. The link is removed,
//    so Sign in with Kontar stops working, and the owner keeps signing in with their email code.
//  - Otherwise (a business from someone else's Kontar account): only this connection is disconnected.
// In every case the records already copied from Kontar stay until the account itself is deleted.
export const kontarAccountDeleted = internalMutation({
    args: { connectionId: v.id("kontarConnections"), kontarUserId: v.string() },
    handler: async (ctx, args): Promise<{ outcome: "deleted" | "unlinked" | "disconnected" | "none" }> => {
        const conn = await ctx.db.get(args.connectionId);
        if (!conn) return { outcome: "none" };
        await ctx.db.patch(conn._id, { status: "revoked", lastError: "Kontar account deleted.", syncScheduledAt: undefined, updatedAt: Date.now() });
        const owner = await ctx.db.get(conn.ownerId);
        if (!owner || owner.kontarUserId !== args.kontarUserId) return { outcome: "disconnected" };

        if (await wasCreatedWithKontar(ctx, owner)) {
            const { kontarTokens } = await deleteUserAccount(ctx, owner);
            // Links to other people's Kontar businesses are switched off in Kontar too.
            if (kontarTokens.length) await ctx.scheduler.runAfter(0, internal.kontar.revokeKontarTokens, { tokenCiphertexts: kontarTokens });
            await ctx.scheduler.runAfter(0, internal.actions.sendKontarDeletionEmail, { email: owner.email, name: owner.firstName });
            return { outcome: "deleted" };
        }

        await ctx.db.patch(owner._id, { kontarUserId: undefined, updatedAt: Date.now() });
        await ctx.db.insert("notifications", {
            userId: owner._id,
            businessId: conn.businessId,
            title: "Kontar account deleted",
            description: "The Kontar account linked to AMSquare was deleted. Your AMSquare account stays: sign in with your email code. Records already copied from Kontar are kept.",
            type: "info",
            time: "Just now",
            read: false,
            createdAt: Date.now(),
        });
        return { outcome: "unlinked" };
    },
});

// Switches off Kontar tokens of an AMSquare account that was deleted. Kontar answers 401 for a token
// it already removed, which is fine.
export const revokeKontarTokens = internalAction({
    args: { tokenCiphertexts: v.array(v.string()) },
    handler: async (_ctx, args): Promise<{ revoked: number }> => {
        const c = kontarConfig();
        if (!c.tokenKey) return { revoked: 0 };
        let revoked = 0;
        for (const box of args.tokenCiphertexts) {
            try {
                await revokeToken(c, await decryptToken(box, c.tokenKey));
                revoked++;
            } catch { /* unreadable: nothing to revoke */ }
        }
        return { revoked };
    },
});

// Upserts Kontar's rows by Kontar id and removes rows Kontar no longer has.
export const applySnapshot = internalMutation({
    args: { connectionId: v.id("kontarConnections"), snapshot: v.any() },
    handler: async (ctx, args) => {
        const conn = await ctx.db.get(args.connectionId);
        if (!conn || conn.status !== "active") return;
        const business = await ctx.db.get(conn.businessId);
        if (!business) return;
        const snap = args.snapshot as KontarSnapshot;
        const businessId = business._id;
        const now = Date.now();
        const own = { userId: business.ownerId, businessId, source: "kontar" as const };

        await ctx.db.patch(businessId, {
            name: snap.business?.name || business.name,
            niche: snap.business?.niche ?? business.niche,
            source: "kontar",
            updatedAt: now,
        });

        const existing = async <T extends "services" | "transactions" | "clients">(table: T) => {
            const rows = await ctx.db.query(table).withIndex("by_business_and_external", (q: any) => q.eq("businessId", businessId)).collect();
            const map = new Map<string, any>();
            for (const r of rows as any[]) if (r.source === "kontar" && r.externalId) map.set(r.externalId, r);
            return map;
        };

        const sync = async <T extends "services" | "transactions" | "clients">(
            table: T,
            incoming: { externalId: string; fields: Record<string, unknown> }[],
            keepIds: string[] | undefined,
            have: Map<string, any>,
        ) => {
            for (const { externalId, fields } of incoming) {
                const row = have.get(externalId);
                if (row) await ctx.db.patch(row._id, { ...fields, updatedAt: now } as any);
                else await ctx.db.insert(table, { ...own, ...fields, externalId, createdAt: now, updatedAt: now } as any);
            }
            if (keepIds) {
                const keep = new Set(keepIds);
                for (const [externalId, row] of have) if (!keep.has(externalId)) await ctx.db.delete(row._id);
            }
        };

        const services = await existing("services");
        await sync("services", (snap.items ?? []).map((i) => ({ externalId: i.id, fields: itemToService(i) })), snap.ids?.items, services);

        const transactions = await existing("transactions");
        const salesAndExpenses = [
            ...(snap.sales ?? []).map((s) => ({ externalId: s.id, fields: saleToTransaction(s) })),
            ...(snap.expenses ?? []).map((e) => ({ externalId: e.id, fields: expenseToTransaction(e) })),
        ];
        const txIds = snap.ids ? [...(snap.ids.sales ?? []), ...(snap.ids.expenses ?? [])] : undefined;
        await sync("transactions", salesAndExpenses, txIds, transactions);

        const clients = await existing("clients");
        await sync("clients", (snap.contacts ?? []).map((c) => ({ externalId: c.id, fields: contactToClient(c) })), snap.ids?.contacts, clients);

        await ctx.db.patch(conn._id, {
            cursor: snap.cursor,
            plan: snap.business?.plan ?? conn.plan,
            currency: snap.business?.currency ?? conn.currency,
            analytics: snap.analytics ?? conn.analytics,
            storefront: snap.storefront ?? conn.storefront,
            lastSyncedAt: now,
            lastError: undefined,
            syncScheduledAt: undefined,
            updatedAt: now,
        });
    },
});

// Kontar's change ping (convex/http.ts). It only says "something changed", so it is safe to
// accept unsigned: the sync that follows still has to authenticate with the stored token.
export const schedulePingSync = internalMutation({
    args: { kontarConnectionId: v.string() },
    handler: async (ctx, args) => {
        const conn = await ctx.db
            .query("kontarConnections")
            .withIndex("by_kontar_connection", (q) => q.eq("kontarConnectionId", args.kontarConnectionId))
            .first();
        if (!conn || conn.status !== "active") return { scheduled: false };
        if (conn.syncScheduledAt && conn.syncScheduledAt > Date.now() - 60_000) return { scheduled: false };
        await ctx.db.patch(conn._id, { syncScheduledAt: Date.now() });
        await ctx.scheduler.runAfter(PING_DELAY_MS, internal.kontar.syncConnection, { connectionId: conn._id });
        return { scheduled: true };
    },
});

export const syncNow = mutation({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const conn = await ctx.db.query("kontarConnections").withIndex("by_business", (q) => q.eq("businessId", m.business._id)).first();
        if (!conn || conn.status !== "active") throw new Error("This business isn't connected to Kontar.");
        await ctx.scheduler.runAfter(0, internal.kontar.syncConnection, { connectionId: conn._id });
        return { scheduled: true };
    },
});

export const activeConnectionIds = internalQuery({
    args: {},
    handler: async (ctx) =>
        (await ctx.db.query("kontarConnections").withIndex("by_status", (q) => q.eq("status", "active")).collect()).map((c) => c._id),
});

// Safety net for missed pings (convex/crons.ts).
export const syncAll = internalAction({
    args: {},
    handler: async (ctx): Promise<{ connections: number }> => {
        const ids: Id<"kontarConnections">[] = await ctx.runQuery(internal.kontar.activeConnectionIds, {});
        for (const id of ids) await ctx.runAction(internal.kontar.syncConnection, { connectionId: id });
        return { connections: ids.length };
    },
});

// ---------------------------------------------------------------------------------------------
// Disconnecting
// ---------------------------------------------------------------------------------------------

export const connectionForOwner = internalQuery({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        requireOwner(user);
        const business = await activeBusinessOf(ctx, user);
        if (!business) return null;
        return await ctx.db.query("kontarConnections").withIndex("by_business", (q) => q.eq("businessId", business._id)).first();
    },
});

export const disconnect = action({
    args: { sessionToken: v.string() },
    handler: async (ctx, args): Promise<{ disconnected: boolean }> => {
        const c = kontarConfig();
        const conn: Doc<"kontarConnections"> | null = await ctx.runQuery(internal.kontar.connectionForOwner, { sessionToken: args.sessionToken });
        if (!conn) throw new Error("This business isn't connected to Kontar.");
        if (conn.status === "active" && c.tokenKey) {
            try {
                const token = await decryptToken(conn.tokenCiphertext, c.tokenKey);
                await fetch(`${c.appUrl}/api/amsquare/revoke`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
            } catch (err) {
                console.warn("[kontar] revoke call failed; marking disconnected anyway", err);
            }
        }
        await ctx.runMutation(internal.kontar.markConnection, { connectionId: conn._id, status: "revoked", lastError: undefined });
        return { disconnected: true };
    },
});

// ---------------------------------------------------------------------------------------------
// Kontar platform feed (platform owner only)
// ---------------------------------------------------------------------------------------------

export const linkPlatformFeed = mutation({
    args: { sessionToken: v.string(), link: v.boolean() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        if (!isPlatformOwner(user)) throw new Error("Not available.");
        const business = await activeBusinessOf(ctx, user);
        if (!business || business.ownerId !== user._id) throw new Error("Business not found.");
        if (args.link) {
            // One business holds the feed.
            const mine = await ctx.db.query("businesses").withIndex("by_owner", (q) => q.eq("ownerId", user._id)).collect();
            for (const b of mine) if (b.kontarPlatformFeed && b._id !== business._id) await ctx.db.patch(b._id, { kontarPlatformFeed: undefined });
            await ctx.db.patch(business._id, { kontarPlatformFeed: true, reportedToHqElsewhere: true, updatedAt: Date.now() });
            await ctx.scheduler.runAfter(0, internal.kontar.refreshPlatformFeed, {});
        } else {
            await ctx.db.patch(business._id, { kontarPlatformFeed: undefined, updatedAt: Date.now() });
            const feed = await ctx.db.query("kontarPlatformFeeds").withIndex("by_business", (q) => q.eq("businessId", business._id)).first();
            if (feed) await ctx.db.delete(feed._id);
        }
        return { linked: args.link };
    },
});

export const platformFeedTargets = internalQuery({
    args: {},
    handler: async (ctx) => {
        const c = kontarConfig();
        const out: Id<"businesses">[] = [];
        for await (const b of ctx.db.query("businesses")) {
            if (!b.kontarPlatformFeed) continue;
            const owner = await ctx.db.get(b.ownerId);
            // Checked again on every refresh, so changing the owner email cuts the feed off.
            if (owner && feedConfigured(c) && normalizeEmail(owner.email) === c.platformOwnerEmail) out.push(b._id);
        }
        return out;
    },
});

export const storePlatformFeed = internalMutation({
    args: { businessId: v.id("businesses"), data: v.optional(v.any()), lastError: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const row = await ctx.db.query("kontarPlatformFeeds").withIndex("by_business", (q) => q.eq("businessId", args.businessId)).first();
        if (args.data === undefined) {
            if (row) await ctx.db.patch(row._id, { lastError: args.lastError });
            else await ctx.db.insert("kontarPlatformFeeds", { businessId: args.businessId, data: null, fetchedAt: 0, lastError: args.lastError });
            return;
        }
        if (row) await ctx.db.patch(row._id, { data: args.data, fetchedAt: Date.now(), lastError: undefined });
        else await ctx.db.insert("kontarPlatformFeeds", { businessId: args.businessId, data: args.data, fetchedAt: Date.now() });
    },
});

// Rates against USD from a free public source; null when it can't be reached (amounts then stay per currency).
async function fetchRates(): Promise<{ base: string; rates: Record<string, number>; updatedAt: number } | null> {
    try {
        const res = await fetch("https://open.er-api.com/v6/latest/USD");
        if (!res.ok) return null;
        const body: any = await res.json();
        if (body?.result !== "success" || typeof body.rates !== "object") return null;
        return { base: "USD", rates: body.rates, updatedAt: (Number(body.time_last_update_unix) || 0) * 1000 || Date.now() };
    } catch {
        return null;
    }
}

export const refreshPlatformFeed = internalAction({
    args: {},
    handler: async (ctx): Promise<{ refreshed: number }> => {
        const c = kontarConfig();
        if (!feedConfigured(c)) return { refreshed: 0 };
        const targets: Id<"businesses">[] = await ctx.runQuery(internal.kontar.platformFeedTargets, {});
        if (!targets.length) return { refreshed: 0 };
        const ts = Math.floor(Date.now() / 1000).toString();
        let data: unknown = undefined;
        let lastError: string | undefined;
        try {
            const res = await fetch(`${c.appUrl}/api/owner-feed`, {
                headers: {
                    "x-kontar-key": c.feedKeyId,
                    "x-kontar-timestamp": ts,
                    "x-kontar-signature": await hmacHex(c.feedSecret, `${ts}.owner-feed`),
                },
            });
            if (!res.ok) throw new Error(`Kontar answered ${res.status}`);
            data = await res.json();
            // Exchange rates, so the owner can see every amount in one currency of their choice.
            const fx = await fetchRates();
            if (fx && data && typeof data === "object") (data as any).fx = fx;
        } catch (err: any) {
            lastError = String(err?.message || err).slice(0, 200);
        }
        for (const businessId of targets) await ctx.runMutation(internal.kontar.storePlatformFeed, { businessId, data, lastError });
        return { refreshed: targets.length };
    },
});
