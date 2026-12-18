import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertOwned, businessIdOf, EDITORS, pickAllowed, requireRole, requireUser } from "./lib/session";

const INVOICE_FIELDS = [
    "title", "description", "clientName", "clientEmail", "serviceName", "quantity",
    "unitPrice", "billingFrequency", "amount", "dueDate", "paymentLink", "status",
] as const;

// Get all invoices of the signed-in user's business
export const getInvoices = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const businessId = businessIdOf(user);
        return await ctx.db
            .query("invoices")
            .withIndex("by_user", (q) => q.eq("userId", businessId))
            .order("desc")
            .collect();
    },
});

// Create a new invoice
export const createInvoice = mutation({
    args: {
        sessionToken: v.string(),
        invoiceNumber: v.string(),
        title: v.string(),
        description: v.string(),
        clientName: v.string(),
        clientEmail: v.string(),
        serviceName: v.string(),
        serviceId: v.optional(v.id("services")),
        quantity: v.number(),
        unitPrice: v.number(),
        billingFrequency: v.string(),
        amount: v.number(),
        dueDate: v.string(),
        paymentLink: v.string(),
        status: v.union(v.literal("Draft"), v.literal("Sent"), v.literal("Paid")),
    },
    handler: async (ctx, args) => {
        const { sessionToken, ...invoiceData } = args;
        const user = await requireUser(ctx, sessionToken);
        requireRole(user, EDITORS);
        const businessId = businessIdOf(user);
        if (invoiceData.serviceId) {
            assertOwned(await ctx.db.get(invoiceData.serviceId), businessId, "Product or service");
        }
        return await ctx.db.insert("invoices", {
            ...invoiceData,
            userId: businessId,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
    },
});

// Update an invoice (e.g., mark as sent or paid)
export const updateInvoice = mutation({
    args: {
        sessionToken: v.string(),
        invoiceId: v.id("invoices"),
        updates: v.any(),
    },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        requireRole(user, EDITORS);
        assertOwned(await ctx.db.get(args.invoiceId), businessIdOf(user), "Invoice");
        await ctx.db.patch(args.invoiceId, {
            ...pickAllowed(args.updates ?? {}, INVOICE_FIELDS),
            updatedAt: Date.now(),
        });
        return { success: true };
    },
});

// Mark invoice as sent via email
export const markInvoiceSent = mutation({
    args: {
        sessionToken: v.string(),
        invoiceId: v.id("invoices"),
    },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        requireRole(user, EDITORS);
        assertOwned(await ctx.db.get(args.invoiceId), businessIdOf(user), "Invoice");
        await ctx.db.patch(args.invoiceId, {
            status: "Sent",
            sentViaEmail: true,
            sentAt: Date.now(),
            updatedAt: Date.now(),
        });
        return { success: true };
    },
});
