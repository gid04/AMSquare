import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireUser } from "./lib/session";

// Get the signed-in user's own mailbox connection. OAuth tokens never leave the server.
export const getEmailConnection = query({
    args: {
        sessionToken: v.string(),
        provider: v.union(v.literal("gmail"), v.literal("outlook")),
    },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const conn = await ctx.db
            .query("emailConnections")
            .withIndex("by_user_and_provider", (q) =>
                q.eq("userId", user._id).eq("provider", args.provider)
            )
            .first();
        if (!conn) return null;
        const { accessToken: _a, refreshToken: _r, ...safe } = conn;
        return safe;
    },
});

// Save email connection (OAuth tokens)
export const saveEmailConnection = mutation({
    args: {
        sessionToken: v.string(),
        provider: v.union(v.literal("gmail"), v.literal("outlook")),
        email: v.string(),
        accessToken: v.string(),
        refreshToken: v.optional(v.string()),
        tokenExpiry: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const { sessionToken, provider, ...connectionData } = args;
        const user = await requireUser(ctx, sessionToken);
        const userId = user._id;

        const existing = await ctx.db
            .query("emailConnections")
            .withIndex("by_user_and_provider", (q) =>
                q.eq("userId", userId).eq("provider", provider)
            )
            .first();

        if (existing) {
            await ctx.db.patch(existing._id, {
                ...connectionData,
                isActive: true,
                lastSyncedAt: Date.now(),
                updatedAt: Date.now(),
            });
            return { connectionId: existing._id };
        }
        const connectionId = await ctx.db.insert("emailConnections", {
            userId,
            provider,
            ...connectionData,
            isActive: true,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
        return { connectionId };
    },
});

// Disconnect email
export const disconnectEmail = mutation({
    args: {
        sessionToken: v.string(),
        connectionId: v.id("emailConnections"),
    },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const conn = await ctx.db.get(args.connectionId);
        if (!conn || conn.userId !== user._id) throw new Error("Connection not found.");
        await ctx.db.patch(args.connectionId, {
            isActive: false,
            updatedAt: Date.now(),
        });
        return { success: true };
    },
});
