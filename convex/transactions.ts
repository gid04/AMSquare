import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { EDITORS, MANAGERS, assertNotSynced, assertOwned, ownership, requireMember, requireRole } from "./lib/session";

export const getTransactions = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const businessId = m.business._id;
        return await ctx.db
            .query("transactions")
            .withIndex("by_business_and_date", (q) => q.eq("businessId", businessId))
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
        const m = await requireMember(ctx, sessionToken);
        requireRole(m, EDITORS);
        const businessId = m.business._id;
        if (data.serviceId) {
            assertOwned(await ctx.db.get(data.serviceId), m.business, "Product or service");
        }
        return await ctx.db.insert("transactions", {
            ...data,
            ...ownership(m.business),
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
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, MANAGERS);
        assertNotSynced(assertOwned(await ctx.db.get(args.transactionId), m.business, "Transaction"));
        await ctx.db.delete(args.transactionId);
        return { success: true };
    },
});
