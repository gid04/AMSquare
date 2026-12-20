import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { Doc } from "./_generated/dataModel";
import { MutationCtx } from "./_generated/server";
import { hashPasscode, passcodeProblem } from "./lib/passcode";
import {
    ADMINS,
    createSession,
    findUserByEmail,
    MANAGERS,
    normalizeEmail,
    pickAllowed,
    publicUser,
    randomHex,
    randomInt,
    requireRole,
    requireMember,
} from "./lib/session";

const accessLevel = v.union(
    v.literal("Admin"),
    v.literal("Manager"),
    v.literal("Editor"),
    v.literal("Viewer"),
    v.literal("Investor")
);

const STAFF_EDITABLE_FIELDS = [
    "firstName",
    "lastName",
    "email",
    "accessLevel",
    "residency",
    "salary",
    "paymentFrequency",
    "paymentDate",
] as const;

// An invitation link works for 14 days. The owner can send a fresh one from the Team page.
export const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

async function sendInvite(ctx: MutationCtx, staff: Doc<"users">, inviter: Doc<"users">, token: string) {
    const business = staff.businessId ? await ctx.db.get(staff.businessId) : null;
    await ctx.scheduler.runAfter(0, internal.actions.sendInvitationEmail, {
        email: staff.email,
        inviterName: `${inviter.firstName ?? ""} ${inviter.lastName ?? ""}`.trim() || "Your team",
        token,
        businessName: business?.name ?? inviter.businessName ?? undefined,
        firstName: staff.firstName ?? undefined,
        role: staff.accessLevel ?? undefined,
    });
}

async function findPendingInvite(ctx: { db: any }, token: string): Promise<Doc<"users"> | null> {
    if (!token) return null;
    const staff: Doc<"users"> | null = await ctx.db
        .query("users")
        .withIndex("by_invitation_token", (q: any) => q.eq("invitationToken", token))
        .first();
    if (!staff || staff.invitationStatus !== "pending") return null;
    return staff;
}

function inviteExpired(staff: Doc<"users">): boolean {
    return !!staff.invitedAt && Date.now() - staff.invitedAt > INVITE_TTL_MS;
}

// Generate 8-character AMSID
function generateAMSID(): string {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let result = "";
    for (let i = 0; i < 8; i++) {
        result += chars.charAt(randomInt(chars.length));
    }
    return result;
}

// Get all staff members of the signed-in user's business.
// Pay details are only shown to Admins and Managers.
export const getStaff = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const user = m.user;
        const businessId = m.business._id;
        const seesPay = MANAGERS.includes(m.role);
        const staff = await ctx.db
            .query("users")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect();
        return staff.map((s) => {
            const safe = publicUser(s);
            if (seesPay || s._id === user._id) return safe;
            const { salary: _s, paymentFrequency: _f, paymentDate: _d, ...rest } = safe;
            return rest;
        });
    },
});

// Invite a staff member
export const inviteStaffMember = mutation({
    args: {
        sessionToken: v.string(),
        email: v.string(),
        firstName: v.string(),
        lastName: v.string(),
        accessLevel,
        residency: v.optional(v.string()),
        salary: v.optional(v.number()),
        paymentFrequency: v.optional(v.string()),
        paymentDate: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const { sessionToken, email: rawEmail, ...staffData } = args;
        const m = await requireMember(ctx, sessionToken);
        const user = m.user;
        requireRole(m, ADMINS);
        const email = normalizeEmail(rawEmail);

        if (await findUserByEmail(ctx, email)) {
            throw new Error("A user with this email already exists");
        }

        const invitationToken = randomHex(24);
        const staffId = await ctx.db.insert("users", {
            email,
            ...staffData,
            userType: "staff",
            mainUserId: m.business.ownerId,
            businessId: m.business._id,
            invitationStatus: "pending",
            invitationToken,
            invitedAt: Date.now(),
            amsid: generateAMSID(),
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });

        const staff = await ctx.db.get(staffId);
        await sendInvite(ctx, staff!, user, invitationToken);

        return { staffId };
    },
});

// Send a fresh invitation link (the old link stops working).
export const resendInvitation = mutation({
    args: { sessionToken: v.string(), staffId: v.id("users") },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        requireRole(m, ADMINS);
        const staff = await ctx.db.get(args.staffId);
        if (!staff || staff.userType !== "staff" || staff.businessId !== m.business._id) {
            throw new Error("Staff member not found");
        }
        if (staff.invitationStatus !== "pending") {
            throw new Error("This person has already joined.");
        }
        const invitationToken = randomHex(24);
        await ctx.db.patch(staff._id, { invitationToken, invitedAt: Date.now(), updatedAt: Date.now() });
        await sendInvite(ctx, staff, m.user, invitationToken);
        return { success: true };
    },
});

// What the invitation page shows: who invited them, to which business, as what, and the name the admin typed.
export const validateInvitation = query({
    args: { token: v.string() },
    handler: async (ctx, args) => {
        const staff = await findPendingInvite(ctx, args.token);
        if (!staff) return { valid: false as const, reason: "invalid" as const };
        if (inviteExpired(staff)) return { valid: false as const, reason: "expired" as const };

        const mainUser = staff.mainUserId ? await ctx.db.get(staff.mainUserId) : null;
        const business = staff.businessId ? await ctx.db.get(staff.businessId) : null;

        return {
            valid: true as const,
            email: staff.email,
            firstName: staff.firstName ?? "",
            lastName: staff.lastName ?? "",
            businessName: business?.name ?? mainUser?.businessName ?? "",
            inviterName: mainUser ? `${mainUser.firstName ?? ""} ${mainUser.lastName ?? ""}`.trim() : "Admin",
            role: staff.accessLevel ?? "Viewer",
        };
    },
});

// Finish joining from the emailed link: confirm the name, set a passcode, and sign in straight away.
// Opening the link proves they own the email address, so no extra code is needed.
export const completeStaffSignup = mutation({
    args: {
        token: v.string(),
        firstName: v.string(),
        lastName: v.string(),
        passcode: v.string(),
    },
    handler: async (ctx, args) => {
        const staff = await findPendingInvite(ctx, args.token);
        // Problems come back as { ok: false } so the message reaches the person (production hides thrown messages).
        if (!staff) return { ok: false as const, error: "This invitation link is no longer valid. Ask your admin to send a new one." };
        if (inviteExpired(staff)) return { ok: false as const, error: "This invitation link has expired. Ask your admin to send a new one." };

        const firstName = args.firstName.trim();
        const lastName = args.lastName.trim();
        if (!firstName || !lastName) return { ok: false as const, error: "Please enter your first and last name." };
        const problem = passcodeProblem(args.passcode);
        if (problem) return { ok: false as const, error: problem };

        await ctx.db.patch(staff._id, {
            firstName,
            lastName,
            passcodeHash: await hashPasscode(args.passcode),
            passcodeAttempts: 0,
            passcodeLockedUntil: undefined,
            invitationStatus: "accepted",
            invitationToken: undefined, // the link works once
            joinedDate: new Date().toISOString(),
            emailVerified: true,
            lastLoginAt: Date.now(),
            updatedAt: Date.now(),
            isFreshSignup: false,
        });

        const sessionToken = await createSession(ctx, staff._id);
        return { ok: true as const, email: staff.email, sessionToken };
    },
});

// Update staff member
export const updateStaffMember = mutation({
    args: {
        sessionToken: v.string(),
        staffId: v.id("users"),
        updates: v.any(),
    },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const user = m.user;
        requireRole(m, ADMINS);
        const staff = await ctx.db.get(args.staffId);

        if (!staff || staff.userType !== "staff" || staff.businessId !== m.business._id) {
            throw new Error("Staff member not found");
        }

        const updates = pickAllowed(args.updates ?? {}, STAFF_EDITABLE_FIELDS);
        if (typeof updates.email === "string") {
            const email = normalizeEmail(updates.email);
            if (email !== staff.email) {
                if (await findUserByEmail(ctx, email)) {
                    throw new Error("A user with this email already exists");
                }
                updates.email = email;
            } else {
                delete updates.email;
            }
        }

        await ctx.db.patch(args.staffId, {
            ...updates,
            updatedAt: Date.now(),
        });

        return { success: true };
    },
});

// Delete staff member (and their account)
export const deleteStaffMember = mutation({
    args: {
        sessionToken: v.string(),
        staffId: v.id("users"),
    },
    handler: async (ctx, args) => {
        const m = await requireMember(ctx, args.sessionToken);
        const user = m.user;
        requireRole(m, ADMINS);
        const staff = await ctx.db.get(args.staffId);

        if (!staff || staff.userType !== "staff" || staff.businessId !== m.business._id) {
            throw new Error("Staff member not found");
        }

        const sessions = await ctx.db
            .query("sessions")
            .withIndex("by_user", (q) => q.eq("userId", args.staffId))
            .collect();
        for (const s of sessions) await ctx.db.delete(s._id);
        const conns = await ctx.db
            .query("emailConnections")
            .withIndex("by_user", (q) => q.eq("userId", args.staffId))
            .collect();
        for (const c of conns) await ctx.db.delete(c._id);

        await ctx.db.delete(args.staffId);
        return { success: true };
    },
});

// Add a Viewer directly (no invitation needed). They sign in with an emailed code.
export const addStaffMemberDirect = mutation({
    args: {
        sessionToken: v.string(),
        email: v.string(),
        firstName: v.string(),
        lastName: v.string(),
        residency: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const { sessionToken, email: rawEmail, ...staffData } = args;
        const m = await requireMember(ctx, sessionToken);
        const user = m.user;
        requireRole(m, ADMINS);
        const email = normalizeEmail(rawEmail);

        if (await findUserByEmail(ctx, email)) {
            throw new Error("A user with this email already exists");
        }

        const staffId = await ctx.db.insert("users", {
            email,
            ...staffData,
            userType: "staff",
            mainUserId: m.business.ownerId,
            businessId: m.business._id,
            accessLevel: "Viewer",
            invitationStatus: "accepted",
            joinedDate: new Date().toISOString(),
            amsid: generateAMSID(),
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });

        return { staffId };
    },
});
