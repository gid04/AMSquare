import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertOwned, ownership, requireMember } from "./lib/session";

// Get notifications of the signed-in user's business
export const getNotifications = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const businessId = m.business._id;
        return await ctx.db
            .query("notifications")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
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
        const m = await requireMember(ctx, sessionToken);
        return await ctx.db.insert("notifications", {
            ...notifData,
            ...ownership(m.business),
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
        const m = await requireMember(ctx, args.sessionToken);
        assertOwned(await ctx.db.get(args.notificationId), m.business, "Notification");
        await ctx.db.patch(args.notificationId, { read: true });
    },
});

// Mark all as read
export const markAllAsRead = mutation({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const businessId = m.business._id;
        const unread = await ctx.db
            .query("notifications")
            .withIndex("by_business_and_read", (q) => q.eq("businessId", businessId).eq("read", false))
            .collect();

        for (const notif of unread) {
            await ctx.db.patch(notif._id, { read: true });
        }
    },
});
