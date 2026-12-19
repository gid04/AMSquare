import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { EDITORS, requireMember, requireRole } from "./lib/session";

// Ralph's conversations, saved on the server per person and per business.
// Only roles that can use the agent can read or write them, and only their own.

const MAX_CHATS = 100;
const MAX_MESSAGES = 300;
const MAX_TEXT = 40_000;

const message = v.object({
    id: v.string(),
    role: v.union(v.literal("user"), v.literal("model")),
    text: v.string(),
    timestamp: v.number(),
    senderName: v.optional(v.string()),
    senderRole: v.optional(v.string()),
    attachmentCount: v.optional(v.number()),
});

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

export const list = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        const rows = await ctx.db
            .query("agentChats")
            .withIndex("by_user_business_updated", (q) => q.eq("userId", m.user._id).eq("businessId", m.business._id))
            .order("desc")
            .take(MAX_CHATS);
        return rows.map((c) => ({ _id: c._id, title: c.title, preview: c.preview, updatedAt: c.updatedAt, messageCount: c.messages.length }));
    },
});

export const get = query({
    args: { sessionToken: v.string(), chatId: v.id("agentChats") },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        const chat = await ctx.db.get(args.chatId);
        if (!chat || chat.userId !== m.user._id || chat.businessId !== m.business._id) return null;
        return chat;
    },
});

// Creates the conversation when chatId is missing, otherwise replaces its messages.
export const save = mutation({
    args: { sessionToken: v.string(), chatId: v.optional(v.id("agentChats")), title: v.optional(v.string()), messages: v.array(message) },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        const messages = args.messages.slice(-MAX_MESSAGES).map((msg) => ({ ...msg, text: clip(msg.text, MAX_TEXT) }));
        const firstUser = messages.find((msg) => msg.role === "user");
        const last = messages[messages.length - 1];
        const now = Date.now();
        const preview = last ? clip(last.text.replace(/\s+/g, " ").trim(), 80) : "";
        if (args.chatId) {
            const chat = await ctx.db.get(args.chatId);
            if (!chat || chat.userId !== m.user._id || chat.businessId !== m.business._id) throw new Error("Conversation not found.");
            const title = args.title?.trim() || (chat.title === "New conversation" && firstUser ? clip(firstUser.text.trim(), 60) : chat.title);
            await ctx.db.patch(chat._id, { messages, preview, title, updatedAt: now });
            return chat._id;
        }
        const title = args.title?.trim() || (firstUser ? clip(firstUser.text.trim(), 60) : "New conversation");
        const id = await ctx.db.insert("agentChats", {
            userId: m.user._id,
            businessId: m.business._id,
            title: title || "New conversation",
            preview,
            messages,
            createdAt: now,
            updatedAt: now,
        });
        // Keep the newest conversations only.
        const all = await ctx.db
            .query("agentChats")
            .withIndex("by_user_business_updated", (q) => q.eq("userId", m.user._id).eq("businessId", m.business._id))
            .order("desc")
            .collect();
        for (const old of all.slice(MAX_CHATS)) await ctx.db.delete(old._id);
        return id;
    },
});

export const remove = mutation({
    args: { sessionToken: v.string(), chatId: v.id("agentChats") },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        const chat = await ctx.db.get(args.chatId);
        if (!chat || chat.userId !== m.user._id || chat.businessId !== m.business._id) return null;
        await ctx.db.delete(chat._id);
        return null;
    },
});
