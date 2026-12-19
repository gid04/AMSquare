import { v } from "convex/values";
import { internalMutation, mutation, query, MutationCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { activeBusinessOf, requireUser } from "./lib/session";

const kind = v.optional(v.union(
    v.literal("Holding"),
    v.literal("Branch"),
    v.literal("Business"),
    v.literal("Client")
));

// Tables whose rows belong to one business.
const BUSINESS_TABLES = ["services", "discounts", "invoices", "transactions", "notifications", "automations"] as const;

// Give an owner from before multi-business support their first business record, built from the
// profile on their account, and attach their existing data and staff to it. Safe to run twice.
export async function migrateOwner(ctx: MutationCtx, owner: Doc<"users">): Promise<Id<"businesses">> {
    let business = await ctx.db
        .query("businesses")
        .withIndex("by_owner", (q) => q.eq("ownerId", owner._id))
        .first();
    const businessId = business
        ? business._id
        : await ctx.db.insert("businesses", {
            ownerId: owner._id,
            name: owner.businessName || `${owner.firstName}'s business`.trim(),
            kind: "Business",
            niche: owner.niche,
            location: owner.location,
            legalStructure: owner.legalStructure,
            operationRange: owner.operationRange,
            size: owner.size,
            funding: owner.funding,
            hasConnectedBank: owner.hasConnectedBank,
            staffResidencies: owner.staffResidencies,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });

    for (const table of BUSINESS_TABLES) {
        const rows = await ctx.db
            .query(table)
            .withIndex("by_user", (q) => q.eq("userId", owner._id))
            .collect();
        for (const row of rows) {
            if (!row.businessId) await ctx.db.patch(row._id, { businessId });
        }
    }
    const staff = await ctx.db
        .query("users")
        .withIndex("by_main_user", (q) => q.eq("mainUserId", owner._id))
        .collect();
    for (const s of staff) {
        if (!s.businessId) await ctx.db.patch(s._id, { businessId });
    }
    if (!owner.activeBusinessId) await ctx.db.patch(owner._id, { activeBusinessId: businessId });
    return businessId;
}

// Called by the app when the signed-in account has no business record yet.
export const ensureDefault = mutation({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        if (await activeBusinessOf(ctx, user)) return { migrated: false };
        const ownerId = user.userType === "main" ? user._id : user.mainUserId;
        const owner = ownerId ? await ctx.db.get(ownerId) : null;
        if (!owner) throw new Error("This account is not linked to a business.");
        await migrateOwner(ctx, owner);
        return { migrated: true };
    },
});

// Migrate every owner at once: `npx convex run businesses:migrateAll`. Optional, since
// each account is also migrated the first time its owner or staff opens the app.
export const migrateAll = internalMutation({
    args: {},
    handler: async (ctx) => {
        const owners = await ctx.db
            .query("users")
            .filter((q) => q.eq(q.field("userType"), "main"))
            .collect();
        for (const owner of owners) await migrateOwner(ctx, owner);
        return { owners: owners.length };
    },
});

// Businesses the signed-in user can open. Owners see all of theirs; staff see the one they work in.
export const list = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const active = await activeBusinessOf(ctx, user);
        const businesses = user.userType === "main"
            ? await ctx.db
                .query("businesses")
                .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
                .collect()
            : active ? [active] : [];
        return businesses.map((b) => ({
            _id: b._id,
            name: b.name,
            kind: b.kind ?? "Business",
            parentId: b.parentId,
            isActive: active?._id === b._id,
            kontar: b.kontarPlatformFeed ? ("platform" as const) : b.source === "kontar" ? ("shop" as const) : null,
        }));
    },
});

async function requireOwnedBusiness(
    ctx: MutationCtx,
    owner: Doc<"users">,
    businessId: Id<"businesses">
): Promise<Doc<"businesses">> {
    const b = await ctx.db.get(businessId);
    if (!b || b.ownerId !== owner._id) throw new Error("Business not found.");
    return b;
}

function requireOwner(user: Doc<"users">) {
    if (user.userType !== "main") throw new Error("Only the account owner can manage businesses.");
}

// Create a business, optionally under a parent, and switch to it.
export const create = mutation({
    args: {
        sessionToken: v.string(),
        name: v.string(),
        kind,
        parentId: v.optional(v.id("businesses")),
        niche: v.optional(v.string()),
        location: v.optional(v.string()),
        legalStructure: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const { sessionToken, name, ...rest } = args;
        const user = await requireUser(ctx, sessionToken);
        requireOwner(user);
        if (!name.trim()) throw new Error("Please give the business a name.");
        // Older accounts get their first business before adding another.
        if (!(await activeBusinessOf(ctx, user))) await migrateOwner(ctx, user);
        if (rest.parentId) await requireOwnedBusiness(ctx, user, rest.parentId);

        const businessId = await ctx.db.insert("businesses", {
            ...rest,
            ownerId: user._id,
            name: name.trim(),
            kind: rest.kind ?? "Business",
            operationRange: [],
            staffResidencies: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
        await ctx.db.patch(user._id, { activeBusinessId: businessId, updatedAt: Date.now() });
        return { businessId };
    },
});

// Switch which business the app shows.
export const switchTo = mutation({
    args: { sessionToken: v.string(), businessId: v.id("businesses") },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        requireOwner(user);
        await requireOwnedBusiness(ctx, user, args.businessId);
        await ctx.db.patch(user._id, { activeBusinessId: args.businessId, updatedAt: Date.now() });
        return { success: true };
    },
});

// Rename a business, change its kind, or move it under another business.
export const update = mutation({
    args: {
        sessionToken: v.string(),
        businessId: v.id("businesses"),
        name: v.optional(v.string()),
        kind,
        // null moves the business to the top level
        parentId: v.optional(v.union(v.id("businesses"), v.null())),
    },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        requireOwner(user);
        await requireOwnedBusiness(ctx, user, args.businessId);
        const patch: Partial<Doc<"businesses">> = { updatedAt: Date.now() };
        if (args.name !== undefined) {
            if (!args.name.trim()) throw new Error("Please give the business a name.");
            patch.name = args.name.trim();
        }
        if (args.kind !== undefined) patch.kind = args.kind;
        if (args.parentId === null) {
            patch.parentId = undefined;
        } else if (args.parentId !== undefined) {
            // Walk up from the new parent; reaching this business would make a loop.
            let cursor: Id<"businesses"> | undefined = args.parentId;
            while (cursor) {
                if (cursor === args.businessId) throw new Error("A business can't sit under itself.");
                cursor = (await requireOwnedBusiness(ctx, user, cursor)).parentId;
            }
            patch.parentId = args.parentId;
        }
        await ctx.db.patch(args.businessId, patch);
        return { success: true };
    },
});
