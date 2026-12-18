import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertOwned, businessIdOf, requireUser } from "./lib/session";

// Get notifications of the signed-in user's business
export const getNotifications = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const businessId = businessIdOf(user);
        return await ctx.db
            .query("notifications")
            .withIndex("by_user", (q) => q.eq("userId", businessId))
            .order("desc")
            .collect();
    },
});

// Create a new notification
export const createNotification = mutation({
    args: {
        sessionToken: v.string(),
        title: v.string(),
        description: v.string(),
        type: v.string(), // 'alert', 'info', 'agent', 'approval', 'success'
        actionLabel: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const { sessionToken, ...notifData } = args;
        const user = await requireUser(ctx, sessionToken);
        return await ctx.db.insert("notifications", {
            ...notifData,
            userId: businessIdOf(user),
            time: "Just now", // In a real app, you'd calculate this or use a timestamp
            read: false,
            createdAt: Date.now(),
        });
    },
});

// Mark notification as read
export const markAsRead = mutation({
    args: { sessionToken: v.string(), notificationId: v.id("notifications") },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        assertOwned(await ctx.db.get(args.notificationId), businessIdOf(user), "Notification");
        await ctx.db.patch(args.notificationId, { read: true });
    },
});

// Mark all as read
export const markAllAsRead = mutation({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const businessId = businessIdOf(user);
        const unread = await ctx.db
            .query("notifications")
            .withIndex("by_user_and_read", (q) => q.eq("userId", businessId).eq("read", false))
            .collect();

        for (const notif of unread) {
            await ctx.db.patch(notif._id, { read: true });
        }
    },
});
