import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { EDITORS, assertOwned, ownership, pickAllowed, requireMember, requireRole } from "./lib/session";

const INVOICE_FIELDS = [
    "title", "description", "clientName", "clientEmail", "serviceName", "quantity",
    "unitPrice", "billingFrequency", "amount", "dueDate", "paymentLink", "status",
] as const;

// Get all invoices of the signed-in user's business
export const getInvoices = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const businessId = m.business._id;
        return await ctx.db
            .query("invoices")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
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
        const m = await requireMember(ctx, sessionToken);
        requireRole(m, EDITORS);
        const businessId = m.business._id;
        if (invoiceData.serviceId) {
            assertOwned(await ctx.db.get(invoiceData.serviceId), m.business, "Product or service");
        }
        return await ctx.db.insert("invoices", {
            ...invoiceData,
            ...ownership(m.business),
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
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        assertOwned(await ctx.db.get(args.invoiceId), m.business, "Invoice");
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
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        assertOwned(await ctx.db.get(args.invoiceId), m.business, "Invoice");
        await ctx.db.patch(args.invoiceId, {
            status: "Sent",
            sentViaEmail: true,
            sentAt: Date.now(),
            updatedAt: Date.now(),
        });
        return { success: true };
    },
});
