import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { Doc, Id } from "./_generated/dataModel";
import { MutationCtx } from "./_generated/server";
import {
    accessLevelOf,
    activeBusinessOf,
    BUSINESS_FIELDS,
    createSession,
    findUserByEmail,
    getSessionUser,
    normalizeEmail,
    pickAllowed,
    publicUser,
    randomInt,
    requireUser,
    selfEditableFor,
    sha256Hex,
    toBusinessPatch,
} from "./lib/session";
import { currencyForLocation } from "./lib/currency";
import { checkPasscode, PASSCODE_LOCK_MS, PASSCODE_MAX_ATTEMPTS } from "./lib/passcode";
import { applyPendingKontarLink, linkKontarBusiness, PENDING_LINK_TTL_MS, pendingLinkHash } from "./lib/kontarLink";
import { randomUrlToken } from "./lib/kontar";

// The currency the business's amounts are shown in. A business synced from a Kontar shop uses the
// shop's currency, because its prices, sales and expenses arrive in that currency and are not converted.
// Otherwise: the one set in Settings, else its location's.
export async function businessCurrency(ctx: { db: any }, business: Doc<"businesses">): Promise<string> {
    if (business.source === "kontar") {
        const conn = await ctx.db.query("kontarConnections").withIndex("by_business", (q: any) => q.eq("businessId", business._id)).first();
        const code = String(conn?.currency ?? "").trim().toUpperCase();
        if (/^[A-Z]{3}$/.test(code)) return code;
    }
    if (business.currency) return business.currency;
    if (business.kontarPlatformFeed) return "XOF";
    return currencyForLocation(business.location) ?? "USD";
}

// Settings every new owner account starts with.
function newOwnerDefaults(location: string) {
    return {
        isFreshSignup: false,
        hasConnectedBank: false,
        completedRequirements: [] as string[],
        theme: "light" as const,
        language: "English",
        agentName: "Ralph",
        agentPersonality: "Professional",
        agentModel: "Flash",
        billingAddress: location,
        primaryAddress: location,
        staffResidencies: [] as string[],
        seenGuides: [] as string[],
    };
}

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;
const OTP_MIN_INTERVAL_MS = 20 * 1000; // matches the 30s resend cooldown in the UI

function generateOTP(): string {
    return (100000 + randomInt(900000)).toString();
}

// The code is stored hashed and bound to the account, so the database never holds a usable code.
async function hashOTP(userId: Id<"users">, code: string) {
    return await sha256Hex(`${userId}:${code}`);
}

async function issueOTP(ctx: MutationCtx, user: Doc<"users">) {
    if (user.otpRequestedAt && Date.now() - user.otpRequestedAt < OTP_MIN_INTERVAL_MS) {
        throw new Error("Please wait a few seconds before asking for another code.");
    }
    const code = generateOTP();
    await ctx.db.patch(user._id, {
        otpCode: await hashOTP(user._id, code),
        otpExpiry: Date.now() + OTP_TTL_MS,
        otpAttempts: 0,
        otpRequestedAt: Date.now(),
        updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.actions.sendOTPEmail, {
        email: user.email,
        code,
    });
}

// Request a login code by email
export const requestOTP = mutation({
    args: {
        email: v.string(),
    },
    handler: async (ctx, args) => {
        const existingUser = await findUserByEmail(ctx, args.email);

        // No account for this email: do not create a placeholder user and do not
        // send a code. Creating one here left a nameless row behind that made
        // checkEmail report the address as taken, which locked the person out of
        // signup while login still refused to advance.
        if (!existingUser) {
            return { success: false, isExistingUser: false };
        }
        if (existingUser.userType === "staff" && existingUser.invitationStatus === "pending") {
            throw new Error("Please accept your invitation from the email we sent you first.");
        }

        await issueOTP(ctx, existingUser);
        return { success: true, isExistingUser: true };
    },
});

// Check the code and start a session. Returns a session token the browser keeps.
export const verifyOTP = mutation({
    args: {
        email: v.string(),
        code: v.string(),
        // Sign in with Kontar found this account by its email: the code proves it's theirs, so the link applies.
        kontarLinkToken: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        // Wrong or expired codes return { ok: false } instead of throwing: a thrown error
        // rolls back the mutation, which would also roll back the attempt counter.
        const user = await findUserByEmail(ctx, args.email);
        const invalid = "Invalid or expired verification code.";
        if (!user || !user.otpCode || !user.otpExpiry) {
            return { ok: false as const, error: invalid };
        }

        if (user.otpExpiry < Date.now()) {
            await ctx.db.patch(user._id, { otpCode: undefined, otpExpiry: undefined, otpAttempts: 0 });
            return { ok: false as const, error: "This code has expired. Please ask for a new one." };
        }

        const matches = (await hashOTP(user._id, args.code.trim())) === user.otpCode;
        if (!matches) {
            const attempts = (user.otpAttempts ?? 0) + 1;
            if (attempts >= OTP_MAX_ATTEMPTS) {
                // Too many guesses: kill the code so it cannot be brute-forced.
                await ctx.db.patch(user._id, { otpCode: undefined, otpExpiry: undefined, otpAttempts: 0 });
                return { ok: false as const, error: "Too many wrong codes. Please ask for a new one." };
            }
            await ctx.db.patch(user._id, { otpAttempts: attempts });
            return { ok: false as const, error: invalid };
        }

        const firstLogin = user.emailVerified === false;
        await ctx.db.patch(user._id, {
            otpCode: undefined,
            otpExpiry: undefined,
            otpAttempts: 0,
            emailVerified: true,
            lastLoginAt: Date.now(),
            updatedAt: Date.now(),
        });

        if (firstLogin) {
            await ctx.scheduler.runAfter(0, internal.actions.sendWelcomeEmail, {
                email: user.email,
                name: user.firstName,
            });
        }

        const kontarLinked = args.kontarLinkToken && user.userType === "main"
            ? await applyPendingKontarLink(ctx, user._id, args.kontarLinkToken)
            : false;

        const sessionToken = await createSession(ctx, user._id);
        return {
            ok: true as const,
            sessionToken,
            email: user.email,
            firstLogin,
            kontarLinked,
        };
    },
});

// Sign in with the passcode a team member chose when they accepted their invitation.
// Like verifyOTP, a wrong passcode returns { ok: false } so the attempt counter is kept.
export const loginWithPasscode = mutation({
    args: { email: v.string(), passcode: v.string() },
    handler: async (ctx, args) => {
        const user = await findUserByEmail(ctx, args.email);
        const invalid = "Wrong email or passcode.";
        if (!user || !user.passcodeHash) return { ok: false as const, error: invalid };
        if (user.passcodeLockedUntil && user.passcodeLockedUntil > Date.now()) {
            return { ok: false as const, error: "Too many wrong passcodes. Try again in 15 minutes, or sign in with an email code." };
        }
        if (!(await checkPasscode(args.passcode, user.passcodeHash))) {
            const attempts = (user.passcodeAttempts ?? 0) + 1;
            if (attempts >= PASSCODE_MAX_ATTEMPTS) {
                await ctx.db.patch(user._id, { passcodeAttempts: 0, passcodeLockedUntil: Date.now() + PASSCODE_LOCK_MS });
                return { ok: false as const, error: "Too many wrong passcodes. Try again in 15 minutes, or sign in with an email code." };
            }
            await ctx.db.patch(user._id, { passcodeAttempts: attempts });
            return { ok: false as const, error: invalid };
        }
        await ctx.db.patch(user._id, {
            passcodeAttempts: 0,
            passcodeLockedUntil: undefined,
            lastLoginAt: Date.now(),
            updatedAt: Date.now(),
        });
        const sessionToken = await createSession(ctx, user._id);
        return { ok: true as const, sessionToken, email: user.email, firstLogin: false };
    },
});

// Sign out: end this session on the server.
export const signOut = mutation({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        if (args.sessionToken.length !== 64) return { success: true };
        const tokenHash = await sha256Hex(args.sessionToken);
        const session = await ctx.db
            .query("sessions")
            .withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash))
            .first();
        if (session) await ctx.db.delete(session._id);
        return { success: true };
    },
});

// Create an owner account. The account stays unverified, with no session, until
// the emailed code is entered through verifyOTP.
export const completeSignup = mutation({
    args: {
        email: v.string(),
        firstName: v.string(),
        lastName: v.string(),
        businessName: v.string(),
        niche: v.string(),
        location: v.string(),
        legalStructure: v.string(),
        operationRange: v.array(v.string()),
        size: v.string(),
    },
    handler: async (ctx, args) => {
        const email = normalizeEmail(args.email);
        const { email: _email, ...userData } = args;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            throw new Error("Please enter a valid email address.");
        }

        const defaults = newOwnerDefaults(userData.location);

        const existingUser = await findUserByEmail(ctx, email);
        let userId: Id<"users">;
        if (existingUser) {
            // Only an account nobody has verified yet may be filled in again,
            // so a typo or an abandoned signup doesn't lock the address.
            if (existingUser.emailVerified !== false || existingUser.userType !== "main") {
                throw new Error("An account already exists with this email. Please log in.");
            }
            await ctx.db.patch(existingUser._id, {
                ...userData,
                ...defaults,
                updatedAt: Date.now(),
            });
            userId = existingUser._id;
        } else {
            userId = await ctx.db.insert("users", {
                email,
                ...userData,
                ...defaults,
                userType: "main",
                emailVerified: false,
                createdAt: Date.now(),
                updatedAt: Date.now(),
            });
        }

        // The business profile lives on its own record so one login can hold several businesses.
        const profile = {
            name: userData.businessName.trim() || `${userData.firstName}'s business`,
            kind: "Business",
            niche: userData.niche,
            location: userData.location,
            legalStructure: userData.legalStructure,
            operationRange: userData.operationRange,
            size: userData.size,
            hasConnectedBank: false,
            staffResidencies: [],
            updatedAt: Date.now(),
        };
        const existingBusiness = await ctx.db
            .query("businesses")
            .withIndex("by_owner", (q) => q.eq("ownerId", userId))
            .first();
        const businessId = existingBusiness
            ? (await ctx.db.patch(existingBusiness._id, profile), existingBusiness._id)
            : await ctx.db.insert("businesses", { ...profile, ownerId: userId, createdAt: Date.now() });
        await ctx.db.patch(userId, { activeBusinessId: businessId });

        const user = (await ctx.db.get(userId))!;
        await issueOTP(ctx, user);
        return { needsVerification: true, email };
    },
});

// Sign in / Sign up with Kontar (called by kontar.finishSignIn once Kontar has vouched for the person).
//   - An owner already linked to this Kontar account is signed in.
//   - No AMSquare account with this email: from "Sign up with Kontar", a new owner account is created
//     around the Kontar business; from "Sign in with Kontar", the person is sent to sign up instead.
//   - An unlinked owner account already uses this email: Kontar's word isn't proof that the person owns
//     it (Kontar doesn't verify emails), so a code is emailed to that account and the link waits for it.
//   - Team member accounts belong to someone else's business and can't sign in with Kontar.
export const signInWithKontar = internalMutation({
    args: {
        kontarUserId: v.string(),
        email: v.string(),
        name: v.string(),
        kontarConnectionId: v.string(),
        kontarBusinessId: v.string(),
        tokenCiphertext: v.string(),
        businessName: v.string(),
        plan: v.optional(v.string()),
        currency: v.optional(v.string()),
        allowSignup: v.boolean(),
    },
    handler: async (ctx, args) => {
        const email = normalizeEmail(args.email);
        const link = {
            kontarConnectionId: args.kontarConnectionId,
            kontarBusinessId: args.kontarBusinessId,
            tokenCiphertext: args.tokenCiphertext,
            name: args.businessName,
            plan: args.plan,
            currency: args.currency,
            kontarUserId: args.kontarUserId,
        };
        const teamMember = "This email belongs to a team member account. Sign in with your email code or passcode instead.";

        let user: Doc<"users"> | null = await ctx.db
            .query("users")
            .withIndex("by_kontar_user", (q) => q.eq("kontarUserId", args.kontarUserId))
            .first();
        if (user && user.userType !== "main") return { status: "refused" as const, error: teamMember };

        let created = false;
        if (!user) {
            const byEmail = await findUserByEmail(ctx, email);
            if (byEmail) {
                if (byEmail.userType !== "main") return { status: "refused" as const, error: teamMember };
                if (byEmail.kontarUserId && byEmail.kontarUserId !== args.kontarUserId) {
                    return { status: "refused" as const, error: "This AMSquare account is linked to a different Kontar account. Sign in with your email code instead." };
                }
                // Prove the AMSquare account is theirs first: the link waits for the emailed code.
                const old = await ctx.db.query("kontarPendingLinks").withIndex("by_user", (q) => q.eq("userId", byEmail._id)).collect();
                for (const r of old) await ctx.db.delete(r._id);
                const linkToken = randomUrlToken(32);
                await ctx.db.insert("kontarPendingLinks", {
                    userId: byEmail._id,
                    linkTokenHash: await pendingLinkHash(linkToken),
                    kontarUserId: args.kontarUserId,
                    kontarConnectionId: link.kontarConnectionId,
                    kontarBusinessId: link.kontarBusinessId,
                    tokenCiphertext: link.tokenCiphertext,
                    name: link.name,
                    plan: link.plan,
                    currency: link.currency,
                    expiresAt: Date.now() + PENDING_LINK_TTL_MS,
                });
                // A code sent seconds ago is still good, so a quick retry doesn't fail here.
                try { await issueOTP(ctx, byEmail); } catch { /* the earlier code still works */ }
                return { status: "verifyEmail" as const, email: byEmail.email, linkToken };
            }

            // Sign up: a new owner account built around the Kontar business. Only from the signup
            // screen, where the person accepted AMSquare's terms.
            if (!args.allowSignup) {
                return { status: "refused" as const, error: "No AMSquare account uses this Kontar account yet. Choose Sign up with Kontar to create one." };
            }
            const [firstName, ...rest] = (args.name.trim() || email.split("@")[0]).split(/\s+/);
            const userId = await ctx.db.insert("users", {
                email,
                firstName: firstName || "Owner",
                lastName: rest.join(" "),
                ...newOwnerDefaults(""),
                userType: "main",
                kontarUserId: args.kontarUserId,
                createdAt: Date.now(),
                updatedAt: Date.now(),
            });
            user = (await ctx.db.get(userId))!;
            created = true;
            await ctx.scheduler.runAfter(0, internal.actions.sendWelcomeEmail, { email, name: user.firstName });
        }

        const { connectionId } = await linkKontarBusiness(ctx, { ownerId: user._id, ...link });
        await ctx.scheduler.runAfter(0, internal.kontar.syncConnection, { connectionId });
        await ctx.db.patch(user._id, { lastLoginAt: Date.now(), updatedAt: Date.now() });
        const sessionToken = await createSession(ctx, user._id);
        return { status: "signedIn" as const, sessionToken, firstLogin: created, email: user.email };
    },
});

// The signed-in user's profile. Staff also see their business's profile.
export const me = query({
    args: { sessionToken: v.string() },
    handler: async (ctx, args) => {
        const user = await getSessionUser(ctx, args.sessionToken);
        if (!user) return null;
        const safe = publicUser(user);
        const business = await activeBusinessOf(ctx, user);
        // Accounts from before multi-business support: the app calls businesses.ensureDefault.
        if (!business) return { ...safe, needsBusinessSetup: true as const };
        // The UI reads the active business's profile from the user object.
        return {
            ...safe,
            needsBusinessSetup: false as const,
            activeBusinessId: business._id,
            businessName: business.name,
            businessKind: business.kind ?? "Business",
            niche: business.niche,
            location: business.location,
            legalStructure: business.legalStructure,
            operationRange: business.operationRange,
            size: business.size,
            funding: business.funding,
            hasConnectedBank: business.hasConnectedBank,
            staffResidencies: business.staffResidencies,
            currency: await businessCurrency(ctx, business),
            kontarPlatformFeed: Boolean(business.kontarPlatformFeed),
            kontarSource: business.source === "kontar",
        };
    },
});

// Update the signed-in user's own profile. Only safe fields are applied.
export const updateUser = mutation({
    args: {
        sessionToken: v.string(),
        updates: v.any(),
    },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        if (typeof args.updates !== "object" || args.updates === null) {
            throw new Error("Invalid update.");
        }
        const allowed = pickAllowed(args.updates, selfEditableFor(user));

        // Business profile fields go to the active business; the rest to the person.
        const own: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(allowed)) {
            if (!BUSINESS_FIELDS.has(key)) own[key] = value;
        }
        const businessPatch = toBusinessPatch(allowed);

        if (Object.keys(own).length) {
            await ctx.db.patch(user._id, { ...own, updatedAt: Date.now() });
        }
        if (Object.keys(businessPatch).length) {
            const business = await activeBusinessOf(ctx, user);
            if (!business) throw new Error("Your business is still being set up. Please reload the page.");
            await ctx.db.patch(business._id, { ...businessPatch, updatedAt: Date.now() });
        }
        return { success: true };
    },
});

// Delete the signed-in user's account. An owner's delete removes the whole business.
export const deleteAccount = mutation({
    args: {
        sessionToken: v.string(),
    },
    handler: async (ctx, args) => {
        const user = await requireUser(ctx, args.sessionToken);
        const userId = user._id;

        const deleteSessions = async (id: Id<"users">) => {
            const sessions = await ctx.db
                .query("sessions")
                .withIndex("by_user", (q) => q.eq("userId", id))
                .collect();
            for (const s of sessions) await ctx.db.delete(s._id);
        };

        const pendingLinks = await ctx.db
            .query("kontarPendingLinks")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect();
        for (const p of pendingLinks) await ctx.db.delete(p._id);

        // Email connections belong to each person.
        const ownConnections = await ctx.db
            .query("emailConnections")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect();
        for (const e of ownConnections) await ctx.db.delete(e._id);

        if (user.userType === "main") {
            const tables = ["transactions", "services", "invoices", "notifications", "automations", "discounts"] as const;
            for (const table of tables) {
                const rows = await ctx.db
                    .query(table)
                    .withIndex("by_user", (q) => q.eq("userId", userId))
                    .collect();
                for (const row of rows) await ctx.db.delete(row._id);
            }
            const businesses = await ctx.db
                .query("businesses")
                .withIndex("by_owner", (q) => q.eq("ownerId", userId))
                .collect();
            for (const b of businesses) {
                for (const table of ["clients", "kontarConnections", "kontarPlatformFeeds"] as const) {
                    const rows = await ctx.db
                        .query(table)
                        .withIndex("by_business", (q) => q.eq("businessId", b._id))
                        .collect();
                    for (const row of rows) await ctx.db.delete(row._id);
                }
                await ctx.db.delete(b._id);
            }
            const pending = await ctx.db.query("kontarAuthRequests").collect();
            for (const r of pending) if (r.ownerId === userId) await ctx.db.delete(r._id);
            // Staff accounts only exist inside this business.
            const staff = await ctx.db
                .query("users")
                .withIndex("by_main_user", (q) => q.eq("mainUserId", userId))
                .collect();
            for (const s of staff) {
                await deleteSessions(s._id);
                const conns = await ctx.db
                    .query("emailConnections")
                    .withIndex("by_user", (q) => q.eq("userId", s._id))
                    .collect();
                for (const c of conns) await ctx.db.delete(c._id);
                await ctx.db.delete(s._id);
            }
        }

        await deleteSessions(userId);
        await ctx.db.delete(userId);
        return { success: true };
    },
});

// Check if an email has an account (used for real-time validation on the login and signup forms)
export const checkEmail = query({
    args: { email: v.string() },
    handler: async (ctx, args) => {
        const user = await findUserByEmail(ctx, args.email);
        // An unverified signup does not block signing up again with the same address.
        return { isExistingUser: !!user && user.emailVerified !== false, hasPasscode: !!user?.passcodeHash };
    },
});
