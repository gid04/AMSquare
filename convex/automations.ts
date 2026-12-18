import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { MANAGERS, assertOwned, ownership, pickAllowed, requireMember, requireRole } from "./lib/session";

const AUTOMATION_FIELDS = ["name", "description", "type", "isActive", "config"] as const;

export const getAutomations = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const businessId = m.business._id;
        return await ctx.db
            .query("automations")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect();
    },
});

export const createAutomation = mutation({
    args: {
        sessionToken: v.string(),
        name: v.string(),
        description: v.string(),
        type: v.string(),
        isActive: v.boolean(),
        config: v.any(),
    },
    handler: async (ctx, args) => {
        const { sessionToken, ...data } = args;
        const m = await requireMember(ctx, sessionToken);
        requireRole(m, MANAGERS);
        return await ctx.db.insert("automations", {
            ...data,
            ...ownership(m.business),
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

export const updateAutomation = mutation({
    args: {
        sessionToken: v.string(),
        automationId: v.id("automations"),
        updates: v.any(),
    },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, MANAGERS);
        assertOwned(await ctx.db.get(args.automationId), m.business, "Automation");
        await ctx.db.patch(args.automationId, {
            ...pickAllowed(args.updates ?? {}, AUTOMATION_FIELDS),
            updatedAt: Date.now(),
        });
        return { success: true };
    },
});

export const deleteAutomation = mutation({
    args: {
        sessionToken: v.string(),
        automationId: v.id("automations"),
    },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, MANAGERS);
        assertOwned(await ctx.db.get(args.automationId), m.business, "Automation");
        await ctx.db.delete(args.automationId);
        return { success: true };
    },
});
