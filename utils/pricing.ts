// What one unit of a product or service costs.
// Products made in AMSquare are sold through plans. Products synced from Kontar have a single
// price and no plans, so they fall back to the product's own price.

export type OfferingPlan = { id: string; name: string; price: number; billingPeriod: string };
export type Offering = {
    type?: string;
    price?: number | null;
    frequency?: string | null;
    plans?: OfferingPlan[] | null;
};

export type UnitPrice = { price: number; period: string; plan?: OfferingPlan };

const amount = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n) : 0);

// The chosen plan's price, else the first plan's, else the offering's own price.
export function unitPrice(o: Offering | null | undefined, planId?: string): UnitPrice {
    if (!o) return { price: 0, period: "One-time" };
    if (o.type === "Product" && o.plans && o.plans.length > 0) {
        const plan = o.plans.find((p) => p.id === planId) ?? o.plans[0];
        return { price: amount(plan.price), period: plan.billingPeriod || "One-time", plan };
    }
    return { price: amount(o.price), period: o.frequency || "One-time" };
}

// True when a product is priced by plans rather than one price.
export function hasPlans(o: Offering | null | undefined): boolean {
    return o?.type === "Product" && !!o.plans && o.plans.length > 0;
}

// The short suffix after a price: "unit", "hr", "day", "mo" or "yr".
export function periodSuffix(period?: string | null): string {
    switch (period) {
        case "Hourly": return "hr";
        case "Daily": return "day";
        case "Monthly": return "mo";
        case "Yearly": return "yr";
        case "Weekly": return "wk";
        default: return "unit";
    }
}
