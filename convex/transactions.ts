import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertOwned, businessIdOf, EDITORS, MANAGERS, requireRole, requireUser } from "./lib/session";

export const getTransactions = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const businessId = businessIdOf(user);
        return await ctx.db
            .query("transactions")
            .withIndex("by_user_and_date", (q) => q.eq("userId", businessId))
            .order("desc")
            .collect();
    },
});

export const createTransaction = mutation({
    args: {
        sessionToken: v.string(),
        date: v.string(),
        description: v.string(),
        category: v.string(),
        amount: v.number(),
        status: v.string(),
        type: v.union(v.literal("debit"), v.literal("credit")),
        isRecurring: v.optional(v.boolean()),
        merchant: v.optional(v.string()),
        paymentMethod: v.optional(v.string()),
        notes: v.optional(v.string()),
        serviceId: v.optional(v.id("services")),
        location: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const { sessionToken, ...data } = args;
        const user = await requireUser(ctx, sessionToken);
        requireRole(user, EDITORS);
        const businessId = businessIdOf(user);
        if (data.serviceId) {
            assertOwned(await ctx.db.get(data.serviceId), businessId, "Product or service");
        }
        return await ctx.db.insert("transactions", {
            ...data,
            userId: businessId,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

export const deleteTransaction = mutation({
    args: {
        sessionToken: v.string(),
        transactionId: v.id("transactions"),
    },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        requireRole(user, MANAGERS);
        assertOwned(await ctx.db.get(args.transactionId), businessIdOf(user), "Transaction");
        await ctx.db.delete(args.transactionId);
        return { success: true };
    },
});
