import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import {
    ADMINS,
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

        await ctx.scheduler.runAfter(0, internal.actions.sendInvitationEmail, {
            email,
            inviterName: `${user.firstName} ${user.lastName}`,
            token: invitationToken,
        });

        return { staffId };
    },
});

// Validate invitation token
export const validateInvitation = query({
    args: { token: v.string() },
    handler: async (ctx, args) => {
        const staff = await ctx.db
            .query("users")
            .withIndex("by_invitation_token", (q) => q.eq("invitationToken", args.token))
            .first();

        if (!staff || staff.invitationStatus !== "pending") {
            return { valid: false };
        }

        const mainUser = staff.mainUserId ? await ctx.db.get(staff.mainUserId) : null;
        const business = staff.businessId ? await ctx.db.get(staff.businessId) : null;

        return {
            valid: true,
            email: staff.email,
            businessName: business?.name ?? mainUser?.businessName,
            inviterName: mainUser ? `${mainUser.firstName} ${mainUser.lastName}` : "Admin",
            role: staff.accessLevel,
        };
    },
});

// Complete staff signup from the emailed invitation link
export const completeStaffSignup = mutation({
    args: {
        token: v.string(),
        firstName: v.string(),
        lastName: v.string(),
    },
    handler: async (ctx, args) => {
        const staff = await ctx.db
            .query("users")
            .withIndex("by_invitation_token", (q) => q.eq("invitationToken", args.token))
            .first();

        if (!staff || staff.invitationStatus !== "pending") {
            throw new Error("Invalid or expired invitation");
        }

        await ctx.db.patch(staff._id, {
            firstName: args.firstName,
            lastName: args.lastName,
            invitationStatus: "accepted",
            invitationToken: undefined, // Clear token so it can't be used again
            joinedDate: new Date().toISOString(),
            // The link reached their inbox, which proves they own the address.
            emailVerified: true,
            updatedAt: Date.now(),
            isFreshSignup: false,
        });

        return { email: staff.email };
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
