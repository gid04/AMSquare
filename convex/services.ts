import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { EDITORS, assertOwned, ownership, pickAllowed, requireMember, requireRole, assertNotSynced } from "./lib/session";

const SERVICE_FIELDS = ["type", "name", "description", "price", "frequency", "status", "plans"] as const;

// Get all products and services of the signed-in user's business
export const getServices = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const businessId = m.business._id;
        return await ctx.db
            .query("services")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect();
    },
});

// Create a new service/product
export const createService = mutation({
    args: {
        sessionToken: v.string(),
        type: v.union(v.literal("Service"), v.literal("Product")),
        name: v.string(),
        description: v.string(),
        price: v.optional(v.number()),
        frequency: v.optional(v.string()),
        status: v.union(v.literal("Active"), v.literal("Archived"), v.literal("Draft")),
        plans: v.optional(v.any()),
    },
    handler: async (ctx, args) => {
        const { sessionToken, ...serviceData } = args;
        const m = await requireMember(ctx, sessionToken);
        requireRole(m, EDITORS);
        return await ctx.db.insert("services", {
            ...serviceData,
            ...ownership(m.business),
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

// Update a service/product
export const updateService = mutation({
    args: {
        sessionToken: v.string(),
        serviceId: v.id("services"),
        updates: v.any(),
    },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        const service = assertOwned(await ctx.db.get(args.serviceId), m.business, "Product or service");
        assertNotSynced(service);
        await ctx.db.patch(args.serviceId, {
            ...pickAllowed(args.updates ?? {}, SERVICE_FIELDS),
            updatedAt: Date.now(),
        });
        return { success: true };
    },
});

// Delete a service/product
export const deleteService = mutation({
    args: { sessionToken: v.string(), serviceId: v.id("services") },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        assertNotSynced(assertOwned(await ctx.db.get(args.serviceId), m.business, "Product or service"));
        await ctx.db.delete(args.serviceId);
        return { success: true };
    },
});

// Get all discounts of the signed-in user's business
export const getDiscounts = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const businessId = m.business._id;
        return await ctx.db
            .query("discounts")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect();
    },
});

// Create a discount code
export const createDiscount = mutation({
    args: {
        sessionToken: v.string(),
        serviceId: v.optional(v.id("services")),
        name: v.string(),
        code: v.string(),
        value: v.number(),
        type: v.union(v.literal("Percentage"), v.literal("Fixed")),
        status: v.union(v.literal("Active"), v.literal("Expired")),
    },
    handler: async (ctx, args) => {
        const { sessionToken, ...discountData } = args;
        const m = await requireMember(ctx, sessionToken);
        requireRole(m, EDITORS);
        const businessId = m.business._id;
        if (discountData.serviceId) {
            assertOwned(await ctx.db.get(discountData.serviceId), m.business, "Product or service");
        }
        return await ctx.db.insert("discounts", {
            ...discountData,
            ...ownership(m.business),
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

// Delete a discount
export const deleteDiscount = mutation({
    args: { sessionToken: v.string(), discountId: v.id("discounts") },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        assertOwned(await ctx.db.get(args.discountId), m.business, "Discount");
        await ctx.db.delete(args.discountId);
        return { success: true };
    },
});
