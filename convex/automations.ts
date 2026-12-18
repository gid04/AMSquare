import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertOwned, businessIdOf, MANAGERS, pickAllowed, requireRole, requireUser } from "./lib/session";

const AUTOMATION_FIELDS = ["name", "description", "type", "isActive", "config"] as const;

export const getAutomations = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const businessId = businessIdOf(user);
        return await ctx.db
            .query("automations")
            .withIndex("by_user", (q) => q.eq("userId", businessId))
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
        const user = await requireUser(ctx, sessionToken);
        requireRole(user, MANAGERS);
        return await ctx.db.insert("automations", {
            ...data,
            userId: businessIdOf(user),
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
        const user = await requireUser(ctx, args.sessionToken);
        requireRole(user, MANAGERS);
        assertOwned(await ctx.db.get(args.automationId), businessIdOf(user), "Automation");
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
        const user = await requireUser(ctx, args.sessionToken);
        requireRole(user, MANAGERS);
        assertOwned(await ctx.db.get(args.automationId), businessIdOf(user), "Automation");
        await ctx.db.delete(args.automationId);
        return { success: true };
    },
});
