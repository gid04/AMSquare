/// <reference types="vite/client" />
// Team invitations: the emailed link, the accept page, passcodes. Run with `npm test`.
import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { inviteLink } from "./actions";
const modules = import.meta.glob("./**/*.ts");
process.env.AMSQUARE_LOG_CODES = "1";

async function capture<T>(fn: () => Promise<T>): Promise<{ result: T; logs: string }> {
  const logs: string[] = [];
  const orig = console.log;
  const origErr = console.error;
  console.log = (...a: any[]) => { logs.push(a.join(" ")); };
  console.error = () => {};
  try { return { result: await fn(), logs: logs.join("\n") }; } finally { console.log = orig; console.error = origErr; }
}

async function ownerSession(t: ReturnType<typeof convexTest>) {
  const { logs } = await capture(async () => {
    await t.mutation(api.auth.completeSignup, { email: "owner@x.com", firstName: "Gideon", lastName: "O", businessName: "Vantar Holdings", niche: "n", location: "Lagos, Nigeria", legalStructure: "LLC", operationRange: [], size: "1" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });
  const code = logs.match(/OTP for owner@x.com: (\d{6})/)![1];
  const v: any = await t.mutation(api.auth.verifyOTP, { email: "owner@x.com", code });
  return v.sessionToken as string;
}

async function invite(t: ReturnType<typeof convexTest>, owner: string) {
  const { logs } = await capture(async () => {
    await t.mutation(api.staff.inviteStaffMember, { sessionToken: owner, email: "John@x.com", firstName: "John", lastName: "Doe", accessLevel: "Manager" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });
  const link = logs.match(/Link: (\S+)/)![1];
  return { link, token: new URL(link).searchParams.get("inviteToken")! };
}

test("invitation links point to the AMSquare website, never localhost", () => {
  expect(inviteLink("abc", undefined)).toBe("https://entreprise.amsquare.xyz/?inviteToken=abc");
  expect(inviteLink("abc", "")).toBe("https://entreprise.amsquare.xyz/?inviteToken=abc");
  expect(inviteLink("abc", "https://staging.example.com/")).toBe("https://staging.example.com/?inviteToken=abc");
  expect(inviteLink("abc", "not a url")).toBe("https://entreprise.amsquare.xyz/?inviteToken=abc");
});

test("accept an invitation: prefilled details, passcode, signed in with the invited role", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  const owner = await ownerSession(t);
  vi.advanceTimersByTime(60000);
  const { link, token } = await invite(t, owner);
  expect(link.startsWith("https://entreprise.amsquare.xyz/")).toBe(true);

  // The page shows what the admin typed
  const info: any = await t.query(api.staff.validateInvitation, { token });
  expect(info).toMatchObject({ valid: true, email: "john@x.com", firstName: "John", lastName: "Doe", businessName: "Vantar Holdings", inviterName: "Gideon O", role: "Manager" });

  // Pending members cannot ask for a login code yet
  await expect(t.mutation(api.auth.requestOTP, { email: "john@x.com" })).rejects.toThrow(/accept your invitation/);

  // Short passcode is refused and the link still works
  expect(((await t.mutation(api.staff.completeStaffSignup, { token, firstName: "John", lastName: "Doe", passcode: "123" })) as any).error).toMatch(/at least 6/);

  const r: any = await t.mutation(api.staff.completeStaffSignup, { token, firstName: " John ", lastName: "Doe", passcode: "s3cret-pass" });
  expect(r.ok).toBe(true);
  const me: any = await t.query(api.auth.me, { sessionToken: r.sessionToken });
  expect(me.email).toBe("john@x.com");
  expect(me.firstName).toBe("John");
  expect(me.accessLevel).toBe("Manager");
  expect(me.userType).toBe("staff");
  expect(me.businessName).toBe("Vantar Holdings");
  expect(me.passcodeHash).toBeUndefined();
  expect(me.hasPasscode).toBe(true);
  const row = await t.run((ctx) => ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", "john@x.com")).first());
  expect(row!.passcodeHash).toMatch(/^pbkdf2\$/);
  expect(row!.passcodeHash).not.toContain("s3cret-pass");

  // A manager sees the team, including pay
  const team = await t.query(api.staff.getStaff, { sessionToken: r.sessionToken });
  expect(team.length).toBe(1);

  // The link works once
  expect((await t.query(api.staff.validateInvitation, { token })).valid).toBe(false);
  expect(((await t.mutation(api.staff.completeStaffSignup, { token, firstName: "X", lastName: "Y", passcode: "another-one" })) as any).ok).toBe(false);

  // Next time: email + passcode
  expect((await t.query(api.auth.checkEmail, { email: "john@x.com" })).hasPasscode).toBe(true);
  expect((await t.query(api.auth.checkEmail, { email: "owner@x.com" })).hasPasscode).toBe(false);
  const ok: any = await t.mutation(api.auth.loginWithPasscode, { email: "JOHN@x.com", passcode: "s3cret-pass" });
  expect(ok.ok).toBe(true);
  expect((await t.query(api.auth.me, { sessionToken: ok.sessionToken }))!.email).toBe("john@x.com");

  // Wrong passcodes lock the passcode for 15 minutes
  for (let i = 0; i < 4; i++) expect(((await t.mutation(api.auth.loginWithPasscode, { email: "john@x.com", passcode: "wrong" + i })) as any).error).toMatch(/Wrong/);
  expect(((await t.mutation(api.auth.loginWithPasscode, { email: "john@x.com", passcode: "wrong5" })) as any).error).toMatch(/Too many/);
  expect(((await t.mutation(api.auth.loginWithPasscode, { email: "john@x.com", passcode: "s3cret-pass" })) as any).error).toMatch(/Too many/);
  vi.advanceTimersByTime(16 * 60 * 1000);
  expect(((await t.mutation(api.auth.loginWithPasscode, { email: "john@x.com", passcode: "s3cret-pass" })) as any).ok).toBe(true);

  // Owners have no passcode, so passcode login never works for them
  expect(((await t.mutation(api.auth.loginWithPasscode, { email: "owner@x.com", passcode: "anything" })) as any).ok).toBe(false);
});

test("resend sends a fresh link and kills the old one; links expire after 14 days", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  const owner = await ownerSession(t);
  vi.advanceTimersByTime(60000);
  const { token: first } = await invite(t, owner);
  const staff = (await t.query(api.staff.getStaff, { sessionToken: owner })).find((s: any) => s.email === "john@x.com")!;

  vi.advanceTimersByTime(15 * 24 * 60 * 60 * 1000);
  expect(await t.query(api.staff.validateInvitation, { token: first })).toMatchObject({ valid: false, reason: "expired" });

  const { logs } = await capture(async () => {
    await t.mutation(api.staff.resendInvitation, { sessionToken: owner, staffId: staff._id });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });
  const second = new URL(logs.match(/Link: (\S+)/)![1]).searchParams.get("inviteToken")!;
  expect(second).not.toBe(first);
  expect((await t.query(api.staff.validateInvitation, { token: first })).valid).toBe(false);
  expect((await t.query(api.staff.validateInvitation, { token: second })).valid).toBe(true);
});
