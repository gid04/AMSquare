/// <reference types="vite/client" />
// Security regression tests for sign-in and data access. Run with `npm test`.
import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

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
