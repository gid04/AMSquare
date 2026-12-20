import { v } from "convex/values";
import { query } from "./_generated/server";
import { activeBusinessOf, requireUser } from "./lib/session";
import { businessCurrency } from "./auth";
import { isPlatformOwner } from "./kontar";

const DAY = 24 * 60 * 60 * 1000;


// Every business the signed-in owner runs, with its own figures, so the app can show them
// side by side and as one combined total. Staff only ever see the business they work in.
export const overview = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const active = await activeBusinessOf(ctx, user);
        const businesses = user.userType === "main"
            ? await ctx.db.query("businesses").withIndex("by_owner", (q) => q.eq("ownerId", user._id)).collect()
            : active ? [active] : [];

        const now = Date.now();
        const yearStart = `${new Date(now).getUTCFullYear()}-01-01`;
        const monthAgo = new Date(now - 30 * DAY).toISOString().slice(0, 10);
        let fx: { base: string; rates: Record<string, number>; updatedAt: number } | null = null;

        const rows = [];
        for (const b of businesses) {
            const txns = await ctx.db
                .query("transactions")
                .withIndex("by_business_and_date", (q) => q.eq("businessId", b._id))
                .collect();
            let revenue = 0, expenses = 0, revenue30 = 0, expenses30 = 0, revenueYtd = 0, expensesYtd = 0;
            let lastActivity: string | null = null;
            for (const t of txns) {
                if (t.status !== "Completed") continue;
                const amount = Math.abs(t.amount);
                const isIn = t.type === "credit";
                if (isIn) revenue += amount; else expenses += amount;
                if (t.date >= monthAgo) { if (isIn) revenue30 += amount; else expenses30 += amount; }
                if (t.date >= yearStart) { if (isIn) revenueYtd += amount; else expensesYtd += amount; }
                if (!lastActivity || t.date > lastActivity) lastActivity = t.date;
            }
            const openInvoices = (await ctx.db
                .query("invoices")
                .withIndex("by_business", (q) => q.eq("businessId", b._id))
                .collect())
                .filter((i) => i.status === "Sent").length;
            const staff = (await ctx.db
                .query("users")
                .withIndex("by_main_user", (q) => q.eq("mainUserId", b.ownerId))
                .collect())
                .filter((s) => s.businessId === b._id).length;

            // Kontar's platform figures, for the platform owner only (as on the business's own overview).
            let platform: null | { merchants: number; active30: number; orders30: number; gmv30: Record<string, number> } = null;
            if (b.kontarPlatformFeed && isPlatformOwner(user)) {
                const feed = await ctx.db
                    .query("kontarPlatformFeeds")
                    .withIndex("by_business", (q) => q.eq("businessId", b._id))
                    .first();
                const d: any = (feed as any)?.data;
                if (d) {
                    if (d.fx?.rates) fx = d.fx;
                    const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
                    platform = {
                        merchants: n(d.merchants?.total),
                        active30: n(d.merchants?.active_30d),
                        orders30: n(d.activity?.orders_30d),
                        gmv30: (d.activity?.gmv_30d ?? {}) as Record<string, number>,
                    };
                }
            }

            rows.push({
                _id: b._id,
                name: b.name,
                kind: b.kind ?? "Business",
                parentId: b.parentId,
                location: b.location,
                isActive: active?._id === b._id,
                kontar: b.kontarPlatformFeed ? ("platform" as const) : b.source === "kontar" ? ("shop" as const) : null,
                currency: await businessCurrency(ctx, b),
                revenue, expenses, revenue30, expenses30, revenueYtd, expensesYtd,
                transactions: txns.length,
                lastActivity,
                openInvoices,
                staff,
                platform,
            });
        }
        return { businesses: rows, fx };
    },
});
