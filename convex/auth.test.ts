/// <reference types="vite/client" />
// Security regression tests for sign-in and data access. Run with `npm test`.
import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");
// The email actions print codes only when this is set; tests read the code from that line.
process.env.AMSQUARE_LOG_CODES = "1";

test("signup, verify, data isolation", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  const logs: string[] = [];
  const orig = console.log; console.log = (...a: any[]) => { logs.push(a.join(" ")); };
  const r = await t.mutation(api.auth.completeSignup, { email: "Owner@x.com", firstName: "A", lastName: "B", businessName: "Biz", niche: "n", location: "Lagos, Nigeria", legalStructure: "LLC", operationRange: [], size: "1" });
  expect(r.needsVerification).toBe(true);
  // no session without code; checkEmail says not taken yet
  expect((await t.query(api.auth.checkEmail, { email: "owner@x.com" })).isExistingUser).toBe(false);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  console.log = orig;
  const code = logs.join("\n").match(/OTP for owner@x.com: (\d{6})/)![1];
  // stored code is hashed, not plaintext
  const row = await t.run(async (ctx) => ctx.db.query("users").first());
  expect(row!.otpCode).not.toBe(code);
  expect((await t.mutation(api.auth.verifyOTP, { email: "owner@x.com", code: "000000" === code ? "111111" : "000000" })).ok).toBe(false);
  const v: any = await t.mutation(api.auth.verifyOTP, { email: "owner@x.com", code });
  expect(v.firstLogin).toBe(true);
  const me = await t.query(api.auth.me, { sessionToken: v.sessionToken });
  expect(me!.email).toBe("owner@x.com");
  expect((me as any).otpCode).toBeUndefined();
  // code single-use
  expect((await t.mutation(api.auth.verifyOTP, { email: "owner@x.com", code })).ok).toBe(false);
  // create data
  await t.mutation(api.transactions.createTransaction, { sessionToken: v.sessionToken, date: "2026-12-18", description: "x", category: "Revenue", amount: 10, status: "Completed", type: "credit" });
  expect((await t.query(api.transactions.getTransactions, { sessionToken: v.sessionToken })).length).toBe(1);
  // bad token
  await expect(t.query(api.transactions.getTransactions, { sessionToken: "a".repeat(64) })).rejects.toThrow();
  expect(await t.query(api.auth.me, { sessionToken: "nope" })).toBeNull();
  // updateUser can't escalate
  await t.mutation(api.auth.updateUser, { sessionToken: v.sessionToken, updates: { email: "evil@x.com", userType: "staff", theme: "dark" } });
  const me2 = await t.query(api.auth.me, { sessionToken: v.sessionToken });
  expect(me2!.email).toBe("owner@x.com"); expect(me2!.userType).toBe("main"); expect(me2!.theme).toBe("dark");
  // viewer staff: can read, cannot write
  await t.mutation(api.staff.addStaffMemberDirect, { sessionToken: v.sessionToken, email: "view@x.com", firstName: "V", lastName: "W" });
  vi.advanceTimersByTime(60000);
  const logs2: string[] = []; console.log = (...a: any[]) => { logs2.push(a.join(" ")); };
  await t.mutation(api.auth.requestOTP, { email: "view@x.com" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  console.log = orig;
  const vcode = logs2.join("\n").match(/OTP for view@x.com: (\d{6})/)![1];
  const vs: any = await t.mutation(api.auth.verifyOTP, { email: "view@x.com", code: vcode });
  expect((await t.query(api.transactions.getTransactions, { sessionToken: vs.sessionToken })).length).toBe(1);
  await expect(t.mutation(api.transactions.createTransaction, { sessionToken: vs.sessionToken, date: "d", description: "x", category: "c", amount: 1, status: "s", type: "debit" })).rejects.toThrow(/permission/);
  const staffSeen = await t.query(api.staff.getStaff, { sessionToken: vs.sessionToken });
  expect(staffSeen.length).toBe(1);
  // second business can't see first
  vi.advanceTimersByTime(60000);
  const logs3: string[] = []; console.log = (...a: any[]) => { logs3.push(a.join(" ")); };
  await t.mutation(api.auth.completeSignup, { email: "other@x.com", firstName: "O", lastName: "P", businessName: "B2", niche: "n", location: "l", legalStructure: "s", operationRange: [], size: "1" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  console.log = orig;
  const ocode = logs3.join("\n").match(/OTP for other@x.com: (\d{6})/)![1];
  const os: any = await t.mutation(api.auth.verifyOTP, { email: "other@x.com", code: ocode });
  expect((await t.query(api.transactions.getTransactions, { sessionToken: os.sessionToken })).length).toBe(0);
  const txId = (await t.query(api.transactions.getTransactions, { sessionToken: v.sessionToken }))[0]._id;
  await expect(t.mutation(api.transactions.deleteTransaction, { sessionToken: os.sessionToken, transactionId: txId })).rejects.toThrow();
  // brute force lockout
  vi.advanceTimersByTime(60000);
  await t.mutation(api.auth.requestOTP, { email: "other@x.com" });
  for (let i = 0; i < 4; i++) expect(((await t.mutation(api.auth.verifyOTP, { email: "other@x.com", code: "12345" + i })) as any).error).toMatch(/Invalid/);
  expect(((await t.mutation(api.auth.verifyOTP, { email: "other@x.com", code: "123459" })) as any).error).toMatch(/Too many/);
  expect(((await t.mutation(api.auth.verifyOTP, { email: "other@x.com", code: "123450" })) as any).ok).toBe(false);
  // sign out kills session
  await t.mutation(api.auth.signOut, { sessionToken: v.sessionToken });
  expect(await t.query(api.auth.me, { sessionToken: v.sessionToken })).toBeNull();
  // getUserByEmail is gone
  const authMod: any = await import("./auth"); expect(authMod.getUserByEmail).toBeUndefined(); expect(authMod.me).toBeDefined();
});

async function signUp(t: any, email: string, businessName: string) {
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: any[]) => { logs.push(a.join(" ")); };
  await t.mutation(api.auth.completeSignup, { email, firstName: "F", lastName: "L", businessName, niche: "n", location: "Lagos", legalStructure: "LLC", operationRange: [], size: "1" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  console.log = orig;
  const code = logs.join("\n").match(new RegExp(`OTP for ${email}: (\\d{6})`))![1];
  const r: any = await t.mutation(api.auth.verifyOTP, { email, code });
  return r.sessionToken as string;
}

test("one login holds several businesses", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  const tok = await signUp(t, "boss@x.com", "FTK");
  const me: any = await t.query(api.auth.me, { sessionToken: tok });
  expect(me.businessName).toBe("FTK");
  const ftkId = me.activeBusinessId;

  await t.mutation(api.transactions.createTransaction, { sessionToken: tok, date: "2026-12-01", description: "ftk", category: "Revenue", amount: 5, status: "Completed", type: "credit" });

  // FTK becomes a holding; a new branch under it becomes active, and starts empty
  await t.mutation(api.businesses.update, { sessionToken: tok, businessId: ftkId, kind: "Holding" });
  const { businessId: studios } = await t.mutation(api.businesses.create, { sessionToken: tok, name: "Vantar Studios", kind: "Branch", parentId: ftkId });
  expect(((await t.query(api.auth.me, { sessionToken: tok })) as any).businessName).toBe("Vantar Studios");
  expect((await t.query(api.transactions.getTransactions, { sessionToken: tok })).length).toBe(0);
  await t.mutation(api.transactions.createTransaction, { sessionToken: tok, date: "2026-12-02", description: "studios", category: "Revenue", amount: 7, status: "Completed", type: "credit" });

  // Profile edits go to the active business only
  await t.mutation(api.auth.updateUser, { sessionToken: tok, updates: { location: "Accra", businessName: "Studios" } });
  const list = await t.query(api.businesses.list, { sessionToken: tok });
  expect(list.map((b: any) => b.name).sort()).toEqual(["FTK", "Studios"]);
  expect(list.find((b: any) => b.name === "Studios")!.parentId).toBe(ftkId);

  // Switch back
  await t.mutation(api.businesses.switchTo, { sessionToken: tok, businessId: ftkId });
  const txs = await t.query(api.transactions.getTransactions, { sessionToken: tok });
  expect(txs.map((x: any) => x.description)).toEqual(["ftk"]);
  expect(((await t.query(api.auth.me, { sessionToken: tok })) as any).location).toBe("Lagos");

  // No loops in the tree
  await expect(t.mutation(api.businesses.update, { sessionToken: tok, businessId: ftkId, parentId: studios })).rejects.toThrow(/under itself/);

  // Staff belong to one business and can't switch or create
  await t.mutation(api.staff.addStaffMemberDirect, { sessionToken: tok, email: "v@x.com", firstName: "V", lastName: "W" });
  const staff = await t.query(api.staff.getStaff, { sessionToken: tok });
  expect(staff.length).toBe(1);
  await t.mutation(api.businesses.switchTo, { sessionToken: tok, businessId: studios });
  expect((await t.query(api.staff.getStaff, { sessionToken: tok })).length).toBe(0);

  // Another owner can't switch to or nest under these businesses
  vi.advanceTimersByTime(60000);
  const other = await signUp(t, "other@x.com", "Other");
  await expect(t.mutation(api.businesses.switchTo, { sessionToken: other, businessId: ftkId })).rejects.toThrow(/not found/);
  await expect(t.mutation(api.businesses.create, { sessionToken: other, name: "Sneaky", parentId: ftkId })).rejects.toThrow(/not found/);
});

test("accounts from before multi-business support are migrated on first open", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  // An old owner, with data and a staff member, and no business record
  const { ownerId } = await t.run(async (ctx: any) => {
    const ownerId = await ctx.db.insert("users", { email: "old@x.com", firstName: "O", lastName: "D", businessName: "Old Co", location: "Abuja", userType: "main", createdAt: 1, updatedAt: 1 });
    await ctx.db.insert("transactions", { userId: ownerId, date: "2026-01-01", description: "legacy", category: "Revenue", amount: 1, status: "Completed", type: "credit", createdAt: 1, updatedAt: 1 });
    await ctx.db.insert("users", { email: "oldstaff@x.com", firstName: "S", lastName: "T", userType: "staff", mainUserId: ownerId, accessLevel: "Viewer", invitationStatus: "accepted", createdAt: 1, updatedAt: 1 });
    return { ownerId };
  });
  const tok = await t.run(async (ctx: any) => {
    const { createSession } = await import("./lib/session");
    return await createSession(ctx, ownerId);
  });
  const before: any = await t.query(api.auth.me, { sessionToken: tok });
  expect(before.needsBusinessSetup).toBe(true);
  await expect(t.query(api.transactions.getTransactions, { sessionToken: tok })).rejects.toThrow(/being set up/);

  await t.mutation(api.businesses.ensureDefault, { sessionToken: tok });
  const after: any = await t.query(api.auth.me, { sessionToken: tok });
  expect(after.needsBusinessSetup).toBe(false);
  expect(after.businessName).toBe("Old Co");
  expect(after.location).toBe("Abuja");
  expect((await t.query(api.transactions.getTransactions, { sessionToken: tok })).map((x: any) => x.description)).toEqual(["legacy"]);
  expect((await t.query(api.staff.getStaff, { sessionToken: tok })).length).toBe(1);
  // Running it again changes nothing
  expect((await t.mutation(api.businesses.ensureDefault, { sessionToken: tok })).migrated).toBe(false);
});

test("an account stored with capitals in its email can still log in", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  await t.run(async (ctx: any) => {
    await ctx.db.insert("users", { email: "Mixed.Case@X.com", firstName: "M", lastName: "C", userType: "main", emailVerified: true, createdAt: 1, updatedAt: 1 });
  });
  for (const typed of ["mixed.case@x.com", "MIXED.CASE@X.COM ", "Mixed.Case@X.com"]) {
    expect((await t.query(api.auth.checkEmail, { email: typed })).isExistingUser).toBe(true);
  }
  const logs: string[] = [];
  const orig = console.log; console.log = (...a: any[]) => { logs.push(a.join(" ")); };
  const r = await t.mutation(api.auth.requestOTP, { email: "mixed.case@x.com" });
  expect(r.isExistingUser).toBe(true);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  console.log = orig;
  const code = logs.join("\n").match(/OTP for Mixed.Case@X.com: (\d{6})/)![1];
  const v: any = await t.mutation(api.auth.verifyOTP, { email: "mixed.case@x.com", code });
  expect(v.ok).toBe(true);
});

test("the agent's business data comes only from the active business's records", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  const { ownerId } = await t.run(async (ctx: any) => {
    const ownerId = await ctx.db.insert("users", { email: "ctx@x.com", firstName: "C", lastName: "X", userType: "main", emailVerified: true, createdAt: 1, updatedAt: 1 });
    return { ownerId };
  });
  const tok = await t.run(async (ctx: any) => (await import("./lib/session")).createSession(ctx, ownerId));
  await t.mutation(api.businesses.ensureDefault, { sessionToken: tok });
  const empty: any = await t.query(api.insights.agentContext, { sessionToken: tok });
  expect(empty.transactions.count).toBe(0);
  expect(empty.transactions.revenue).toBe(0);
  await t.mutation(api.transactions.createTransaction, { sessionToken: tok, date: "2026-12-01", description: "Sale", category: "Revenue", amount: 500, status: "Completed", type: "credit" });
  await t.mutation(api.transactions.createTransaction, { sessionToken: tok, date: "2026-12-02", description: "Hosting", category: "Infrastructure", amount: 120, status: "Completed", type: "debit" });
  const full: any = await t.query(api.insights.agentContext, { sessionToken: tok });
  expect(full.transactions.revenue).toBe(500);
  expect(full.transactions.expenses).toBe(120);
  expect(full.transactions.net).toBe(380);
  expect(full.transactions.topExpenseCategories[0].category).toBe("Infrastructure");
  // A second business starts empty
  await t.mutation(api.businesses.create, { sessionToken: tok, name: "Other" });
  const other: any = await t.query(api.insights.agentContext, { sessionToken: tok });
  expect(other.business.name).toBe("Other");
  expect(other.transactions.count).toBe(0);
});
