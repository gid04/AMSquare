/// <reference types="vite/client" />
// "All businesses" shows each of the owner's businesses with its own figures, and nobody else's.
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
Object.assign(process.env, { AMSQUARE_LOG_CODES: "1" });
afterEach(() => { vi.useRealTimers(); });

async function signIn(t: ReturnType<typeof convexTest>, email: string) {
    const logs: string[] = [];
    const orig = console.log; console.log = (...a: any[]) => { logs.push(a.join(" ")); };
    await t.mutation(api.auth.completeSignup, { email, firstName: "A", lastName: "B", businessName: "Main", niche: "n", location: "Lagos, Nigeria", legalStructure: "LLC", operationRange: [], size: "1" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    console.log = orig;
    const code = logs.join("\n").match(new RegExp(`OTP for ${email.toLowerCase()}: (\\d{6})`))![1];
    const v: any = await t.mutation(api.auth.verifyOTP, { email, code });
    await t.mutation(api.businesses.ensureDefault, { sessionToken: v.sessionToken }).catch(() => {});
    return v.sessionToken as string;
}

const today = new Date().toISOString().slice(0, 10);
const txn = (amount: number, type: "credit" | "debit") => ({ date: today, description: "x", category: "General", amount, status: "Completed", type });

test("every business is listed with its own totals", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const s = await signIn(t, "owner@x.com");
    await t.mutation(api.transactions.createTransaction, { sessionToken: s, ...txn(1000, "credit") });
    await t.mutation(api.transactions.createTransaction, { sessionToken: s, ...txn(300, "debit") });

    const created: any = await t.mutation(api.businesses.create, { sessionToken: s, name: "Second", kind: "Business", location: "Paris, France" });
    await t.mutation(api.transactions.createTransaction, { sessionToken: s, ...txn(50, "credit") });

    const { businesses } = await t.query(api.portfolio.overview, { sessionToken: s });
    expect(businesses.map((b) => b.name).sort()).toEqual(["Main", "Second"]);
    const main = businesses.find((b) => b.name === "Main")!;
    const second = businesses.find((b) => b.name === "Second")!;
    expect([main.revenueYtd, main.expensesYtd, main.transactions]).toEqual([1000, 300, 2]);
    expect([second.revenueYtd, second.expensesYtd, second.isActive]).toEqual([50, 0, true]);
    expect(second._id).toBe(created.businessId);
    expect(main.currency).toBe("NGN");
    expect(second.currency).toBe("EUR");

    // Another owner sees only their own.
    const other = await signIn(t, "other@x.com");
    const theirs = await t.query(api.portfolio.overview, { sessionToken: other });
    expect(theirs.businesses.map((b) => b.name)).toEqual(["Main"]);
    expect(theirs.businesses[0].revenueYtd).toBe(0);
});
