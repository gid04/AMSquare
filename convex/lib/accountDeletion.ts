// Deleting an AMSquare account, from Settings (auth.deleteAccount) or because the Kontar account it was
// made with was deleted (kontar.kontarAccountDeleted).
//
// An owner's delete removes every business they own and everything in them, their team members'
// accounts, and their Kontar links. A team member's delete removes only their own login and their own
// rows; the business and its records stay with the owner.
import { Doc, Id } from "../_generated/dataModel";
import { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = MutationCtx | QueryCtx;

// The account was made by "Sign up with Kontar": it belongs to that Kontar account. Accounts made
// before createdVia existed are recognised by their Kontar connection: Sign up with Kontar creates the
// account and its first connection in one mutation, so both carry the same createdAt. An account
// that existed first and was linked to Kontar later never matches.
export async function wasCreatedWithKontar(ctx: Ctx, user: Doc<"users">): Promise<boolean> {
    if (user.userType !== "main" || !user.kontarUserId) return false;
    if (user.createdVia === "kontar") return true;
    if (user.createdVia) return false;
    const connections = await ctx.db.query("kontarConnections").collect();
    return connections.some((c) => c.ownerId === user._id && c.createdAt === user.createdAt);
}

// What Settings shows before the person confirms.
export async function deletionSummary(ctx: Ctx, user: Doc<"users">) {
    if (user.userType !== "main") {
        const business = user.businessId ? await ctx.db.get(user.businessId) : null;
        return { kind: "staff" as const, businessName: business?.name ?? "" };
    }
    const businesses = await ctx.db
        .query("businesses")
        .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
        .collect();
    const staff = await ctx.db
        .query("users")
        .withIndex("by_main_user", (q) => q.eq("mainUserId", user._id))
        .collect();
    let kontarConnected = false;
    for (const b of businesses) {
        const conn = await ctx.db.query("kontarConnections").withIndex("by_business", (q) => q.eq("businessId", b._id)).first();
        if (conn?.status === "active") kontarConnected = true;
    }
    return {
        kind: "owner" as const,
        businesses: businesses.map((b) => b.name),
        teamMembers: staff.length,
        kontarConnected,
    };
}

const OWNER_TABLES = ["transactions", "services", "invoices", "notifications", "automations", "discounts"] as const;
const BUSINESS_TABLES = ["services", "discounts", "invoices", "notifications", "automations", "clients", "kontarConnections", "kontarPlatformFeeds"] as const;

async function deletePersonalRows(ctx: MutationCtx, userId: Id<"users">) {
    for (const table of ["sessions", "emailConnections", "kontarPendingLinks"] as const) {
        const rows = await ctx.db.query(table).withIndex("by_user", (q) => q.eq("userId", userId)).collect();
        for (const row of rows) await ctx.db.delete(row._id);
    }
    const chats = await ctx.db
        .query("agentChats")
        .withIndex("by_user_business_updated", (q) => q.eq("userId", userId))
        .collect();
    for (const c of chats) await ctx.db.delete(c._id);
}

// Deletes the account and returns the encrypted Kontar tokens that were still active, so the caller
// can switch them off in Kontar (a mutation can't call Kontar itself).
export async function deleteUserAccount(ctx: MutationCtx, user: Doc<"users">): Promise<{ kontarTokens: string[] }> {
    const userId = user._id;
    const kontarTokens: string[] = [];

    if (user.userType === "main") {
        for (const table of OWNER_TABLES) {
            const rows = await ctx.db.query(table).withIndex("by_user", (q) => q.eq("userId", userId)).collect();
            for (const row of rows) await ctx.db.delete(row._id);
        }
        const businesses = await ctx.db
            .query("businesses")
            .withIndex("by_owner", (q) => q.eq("ownerId", userId))
            .collect();
        for (const b of businesses) {
            for (const table of BUSINESS_TABLES) {
                const rows = await ctx.db.query(table).withIndex("by_business", (q) => q.eq("businessId", b._id)).collect();
                for (const row of rows) {
                    if (table === "kontarConnections") {
                        const conn = row as Doc<"kontarConnections">;
                        if (conn.status === "active") kontarTokens.push(conn.tokenCiphertext);
                    }
                    await ctx.db.delete(row._id);
                }
            }
            const txs = await ctx.db
                .query("transactions")
                .withIndex("by_business_and_date", (q) => q.eq("businessId", b._id))
                .collect();
            for (const tx of txs) await ctx.db.delete(tx._id);
            await ctx.db.delete(b._id);
        }
        const pending = await ctx.db.query("kontarAuthRequests").collect();
        for (const r of pending) if (r.ownerId === userId) await ctx.db.delete(r._id);

        // Team members' accounts only exist inside this owner's businesses.
        const staff = await ctx.db
            .query("users")
            .withIndex("by_main_user", (q) => q.eq("mainUserId", userId))
            .collect();
        for (const s of staff) {
            await deletePersonalRows(ctx, s._id);
            await ctx.db.delete(s._id);
        }
    }

    await deletePersonalRows(ctx, userId);
    await ctx.db.delete(userId);
    return { kontarTokens };
}
