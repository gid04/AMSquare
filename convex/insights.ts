import { v } from "convex/values";
import { query } from "./_generated/server";
import { EDITORS, requireMember, requireRole } from "./lib/session";
import { isPlatformOwner } from "./kontar";
import { currencyForLocation } from "./lib/currency";

const RECENT_TRANSACTIONS = 15;
const TOP_CATEGORIES = 6;

const round = (n: number) => Math.round(n * 100) / 100;

// The facts Ralph may use, read from the active business's own records.
// Built on the server so the agent never sees numbers the database doesn't hold.
export const agentContext = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, EDITORS);
        const businessId = m.business._id;

        const transactions = await ctx.db
            .query("transactions")
            .withIndex("by_business_and_date", (q) => q.eq("businessId", businessId))
            .collect();
        const completed = transactions.filter((t) => t.status === "Completed");
        const revenue = completed.filter((t) => t.type === "credit").reduce((s, t) => s + t.amount, 0);
        const expenses = completed.filter((t) => t.type === "debit").reduce((s, t) => s + Math.abs(t.amount), 0);

        const byCategory = new Map<string, number>();
        for (const t of completed) {
            if (t.type !== "debit") continue;
            byCategory.set(t.category || "Uncategorized", (byCategory.get(t.category || "Uncategorized") ?? 0) + Math.abs(t.amount));
        }
        const topExpenseCategories = [...byCategory.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, TOP_CATEGORIES)
            .map(([category, total]) => ({ category, total: round(total) }));

        const recent = [...transactions]
            .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
            .slice(0, RECENT_TRANSACTIONS)
            .map((t) => ({
                date: t.date,
                description: t.description,
                category: t.category,
                amount: t.type === "debit" ? -Math.abs(t.amount) : t.amount,
                status: t.status,
            }));

        const invoices = await ctx.db
            .query("invoices")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect();
        const unpaid = invoices.filter((i) => i.status !== "Paid");

        const services = await ctx.db
            .query("services")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect();

        const staff = await ctx.db
            .query("users")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect();

        const b = m.business;
        // Kontar's platform figures, only for the platform owner in the business linked to them.
        const feed = b.kontarPlatformFeed && isPlatformOwner(m.user)
            ? await ctx.db.query("kontarPlatformFeeds").withIndex("by_business", (q) => q.eq("businessId", businessId)).first()
            : null;
        const kontarPlatform = feed?.data
            ? (({ fx, ...rest }: any) => ({ ...rest, refreshedAt: new Date(feed.fetchedAt).toISOString() }))(feed.data)
            : null;
        return {
            business: {
                name: b.name,
                kind: b.kind ?? "Business",
                niche: b.niche ?? null,
                location: b.location ?? null,
                legalStructure: b.legalStructure ?? null,
                size: b.size ?? null,
                operationRange: b.operationRange ?? [],
                funding: b.funding ?? null,
                bankConnected: !!b.hasConnectedBank,
                currency: b.currency ?? (b.kontarPlatformFeed ? "XOF" : currencyForLocation(b.location)) ?? null,
            },
            ...(kontarPlatform ? { kontarPlatform } : {}),
            user: { firstName: m.user.firstName ?? null, role: m.role },
            transactions: {
                count: transactions.length,
                completedCount: completed.length,
                revenue: round(revenue),
                expenses: round(expenses),
                net: round(revenue - expenses),
                firstDate: transactions.length ? transactions.reduce((d, t) => (t.date < d ? t.date : d), transactions[0].date) : null,
                lastDate: transactions.length ? transactions.reduce((d, t) => (t.date > d ? t.date : d), transactions[0].date) : null,
                topExpenseCategories,
                recent,
            },
            invoices: {
                count: invoices.length,
                unpaidCount: unpaid.length,
                unpaidTotal: round(unpaid.reduce((s, i) => s + i.amount, 0)),
            },
            services: services.map((s) => ({ name: s.name, type: s.type, price: s.price ?? null })),
            team: staff.map((s) => ({
                name: `${s.firstName ?? ""} ${s.lastName ?? ""}`.trim(),
                access: s.accessLevel ?? "Viewer",
                status: s.invitationStatus ?? null,
            })),
        };
    },
});
