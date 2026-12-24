// Linking a Kontar business (and the Kontar account behind it) to an AMSquare owner.
// Shared by Connect with Kontar (convex/kontar.ts) and Sign in with Kontar (convex/auth.ts).
import { internal } from "../_generated/api";
import { Doc, Id } from "../_generated/dataModel";
import { MutationCtx } from "../_generated/server";
import { sha256Hex } from "./session";

export const PENDING_LINK_TTL_MS = 15 * 60 * 1000;

export type KontarLinkArgs = {
    ownerId: Id<"users">;
    kontarConnectionId: string;
    kontarBusinessId: string;
    tokenCiphertext: string;
    name: string;
    plan?: string;
    currency?: string;
    kontarUserId?: string;
};

// Remembers which Kontar account this owner signs in with. Never moves a Kontar account that
// already belongs to another AMSquare owner, and never replaces the owner's existing link.
export async function recordKontarUser(ctx: MutationCtx, owner: Doc<"users">, kontarUserId: string | undefined) {
    if (!kontarUserId || owner.userType !== "main" || owner.kontarUserId) return;
    const taken = await ctx.db.query("users").withIndex("by_kontar_user", (q) => q.eq("kontarUserId", kontarUserId)).first();
    if (taken && taken._id !== owner._id) return;
    await ctx.db.patch(owner._id, { kontarUserId, updatedAt: Date.now() });
}

// Adds (or refreshes) the AMSquare business for a Kontar business, makes it active, and pulls its data.
export async function linkKontarBusiness(ctx: MutationCtx, args: KontarLinkArgs) {
    const owner = await ctx.db.get(args.ownerId);
    if (!owner) throw new Error("Account not found.");

    // Connecting the same Kontar business again reuses its AMSquare business.
    const previous = (await ctx.db.query("kontarConnections").collect())
        .find((c) => c.ownerId === args.ownerId && c.kontarBusinessId === args.kontarBusinessId);
    let businessId: Id<"businesses">;
    if (previous && (await ctx.db.get(previous.businessId))) {
        businessId = previous.businessId;
        await ctx.db.patch(previous._id, {
            kontarConnectionId: args.kontarConnectionId,
            tokenCiphertext: args.tokenCiphertext,
            status: "active",
            plan: args.plan,
            currency: args.currency,
            cursor: undefined,
            lastError: undefined,
            updatedAt: Date.now(),
        });
    } else {
        businessId = await ctx.db.insert("businesses", {
            ownerId: args.ownerId,
            name: args.name || "Kontar business",
            kind: "Business",
            source: "kontar",
            operationRange: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
        await ctx.db.insert("kontarConnections", {
            ownerId: args.ownerId,
            businessId,
            kontarConnectionId: args.kontarConnectionId,
            kontarBusinessId: args.kontarBusinessId,
            tokenCiphertext: args.tokenCiphertext,
            status: "active",
            plan: args.plan,
            currency: args.currency,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    }
    await ctx.db.patch(args.ownerId, { activeBusinessId: businessId });
    await recordKontarUser(ctx, owner, args.kontarUserId);
    const conn = await ctx.db.query("kontarConnections").withIndex("by_business", (q) => q.eq("businessId", businessId)).first();
    return { businessId, connectionId: conn!._id };
}

// Applies a pending Sign in with Kontar link once the person has proven, with an emailed code,
// that they own the AMSquare account. Returns false when there is nothing valid to apply.
export async function applyPendingKontarLink(ctx: MutationCtx, userId: Id<"users">, linkToken: string): Promise<boolean> {
    if (!linkToken || linkToken.length > 200) return false;
    const hash = await pendingLinkHash(linkToken);
    const row = await ctx.db
        .query("kontarPendingLinks")
        .withIndex("by_link_token_hash", (q) => q.eq("linkTokenHash", hash))
        .first();
    if (!row || row.userId !== userId) return false;
    await ctx.db.delete(row._id);
    if (row.expiresAt < Date.now()) return false;
    const { connectionId } = await linkKontarBusiness(ctx, {
        ownerId: userId,
        kontarConnectionId: row.kontarConnectionId,
        kontarBusinessId: row.kontarBusinessId,
        tokenCiphertext: row.tokenCiphertext,
        name: row.name,
        plan: row.plan,
        currency: row.currency,
        kontarUserId: row.kontarUserId,
    });
    await ctx.scheduler.runAfter(0, internal.kontar.syncConnection, { connectionId });
    return true;
}

export async function pendingLinkHash(linkToken: string) {
    return "pl_" + (await sha256Hex(linkToken));
}
