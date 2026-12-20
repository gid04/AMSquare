/// <reference types="vite/client" />
// Settings > Business setup: a business's type decides where it may sit, and the server enforces it.
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { allowedChildren, hierarchyProblem } from "./lib/hierarchy";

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
    return v.sessionToken as string;
}

test("the rules", () => {
    expect(hierarchyProblem("Holding", null)).toBeNull();
    expect(hierarchyProblem("Holding", "Holding")).toBeNull();
    expect(hierarchyProblem("Branch", null)).toMatch(/must sit under a holding/);
    expect(hierarchyProblem("Branch", "Business")).toMatch(/can't sit under a business/);
    expect(hierarchyProblem("Business", "Branch")).toBeNull();
    expect(hierarchyProblem("Client", "Business")).toBeNull();
    expect(hierarchyProblem("Business", "Client")).not.toBeNull();
    expect(hierarchyProblem("Business", null, ["Branch"])).toMatch(/Move it first/);
    expect(allowedChildren("Client")).toEqual([]);
    expect(allowedChildren("Branch").sort()).toEqual(["Business", "Client"]);
});

test("changing type and parent follows the rules", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const s = await signIn(t, "owner@x.com");
    const list = async () => Object.fromEntries((await t.query(api.businesses.list, { sessionToken: s })).map((b) => [b.name, b]));

    const { businessId: holding } = await t.mutation(api.businesses.create, { sessionToken: s, name: "Holdco", kind: "Holding" });
    const { businessId: branch } = await t.mutation(api.businesses.create, { sessionToken: s, name: "Studios", kind: "Branch", parentId: holding });
    await expect(t.mutation(api.businesses.create, { sessionToken: s, name: "Loose", kind: "Branch" })).rejects.toThrow(/under a holding/);

    // "Main" becomes a business under the branch, then a client of it.
    const main = (await list())["Main"]._id;
    await t.mutation(api.businesses.update, { sessionToken: s, businessId: main, parentId: branch });
    await t.mutation(api.businesses.update, { sessionToken: s, businessId: main, kind: "Client", name: "Mabat" });
    let all = await list();
    expect([all["Mabat"].kind, all["Mabat"].parentId]).toEqual(["Client", branch]);

    // A branch can't leave its holding, and a holding with a branch under it can't become a business.
    await expect(t.mutation(api.businesses.update, { sessionToken: s, businessId: branch, parentId: null })).rejects.toThrow(/under a holding/);
    await expect(t.mutation(api.businesses.update, { sessionToken: s, businessId: holding, kind: "Business" })).rejects.toThrow(/Move it first/);
    // Nothing goes under a client, and no business goes under itself.
    await expect(t.mutation(api.businesses.update, { sessionToken: s, businessId: holding, parentId: main })).rejects.toThrow();
    await expect(t.mutation(api.businesses.update, { sessionToken: s, businessId: holding, parentId: branch })).rejects.toThrow(/under itself/);

    // Moving to the top level clears the parent.
    await t.mutation(api.businesses.update, { sessionToken: s, businessId: main, parentId: null });
    all = await list();
    expect(all["Mabat"].parentId).toBeUndefined();

    // Another owner can't touch these.
    const other = await signIn(t, "other@x.com");
    await expect(t.mutation(api.businesses.update, { sessionToken: other, businessId: main, kind: "Holding" })).rejects.toThrow(/not found/);
});
