import { QueryCtx, MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";

// Sessions last 30 days. The browser holds the raw token; the database only
// stores its SHA-256 hash, so a leaked table cannot be replayed as a login.
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type AccessLevel = "Admin" | "Manager" | "Editor" | "Viewer" | "Investor";

export async function sha256Hex(input: string): Promise<string> {
    const bytes = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

export function randomHex(byteLength: number): string {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

// Uniform random integer in [0, max) without modulo bias.
export function randomInt(max: number): number {
    const limit = Math.floor(0x100000000 / max) * max;
    const buf = new Uint32Array(1);
    do {
        crypto.getRandomValues(buf);
    } while (buf[0] >= limit);
    return buf[0] % max;
}

export function normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
}

export async function findUserByEmail(ctx: QueryCtx, email: string) {
    const exact = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", email))
        .first();
    if (exact) return exact;
    const normalized = normalizeEmail(email);
    if (normalized !== email) {
        const lower = await ctx.db
            .query("users")
            .withIndex("by_email", (q) => q.eq("email", normalized))
            .first();
        if (lower) return lower;
    }
    // Accounts created before emails were lowercased can be stored with capitals
    // ("Name@Gmail.com"), so an exact lookup misses them when typed differently.
    for await (const user of ctx.db.query("users")) {
        if (normalizeEmail(user.email) === normalized) return user;
    }
    return null;
}

export async function createSession(ctx: MutationCtx, userId: Id<"users">): Promise<string> {
    const token = randomHex(32);
    await ctx.db.insert("sessions", {
        tokenHash: await sha256Hex(token),
        userId,
        expiresAt: Date.now() + SESSION_TTL_MS,
        createdAt: Date.now(),
    });
    return token;
}

export async function getSessionUser(
    ctx: QueryCtx,
    sessionToken: string | undefined
): Promise<Doc<"users"> | null> {
    if (!sessionToken || sessionToken.length !== 64) return null;
    const tokenHash = await sha256Hex(sessionToken);
    const session = await ctx.db
        .query("sessions")
        .withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash))
        .first();
    if (!session || session.expiresAt < Date.now()) return null;
    const user = await ctx.db.get(session.userId);
    if (!user) return null;
    // A staff member whose invitation was never accepted, or who was removed, has no access.
    if (user.userType === "staff" && user.invitationStatus === "pending") return null;
    return user;
}

export async function requireUser(ctx: QueryCtx, sessionToken: string): Promise<Doc<"users">> {
    const user = await getSessionUser(ctx, sessionToken);
    if (!user) throw new Error("Your session has expired. Please sign in again.");
    return user;
}

export type Member = {
    user: Doc<"users">;
    business: Doc<"businesses">;
    role: AccessLevel;
};

// The business the user is working in: an owner's active business (or their first one),
// or the business a staff member belongs to. Null until the account has a business record.
export async function activeBusinessOf(
    ctx: QueryCtx,
    user: Doc<"users">
): Promise<Doc<"businesses"> | null> {
    if (user.userType === "main") {
        if (user.activeBusinessId) {
            const b = await ctx.db.get(user.activeBusinessId);
            if (b && b.ownerId === user._id) return b;
        }
        return await ctx.db
            .query("businesses")
            .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
            .first();
    }
    if (user.businessId) return await ctx.db.get(user.businessId);
    return null;
}

export async function requireMember(ctx: QueryCtx, sessionToken: string): Promise<Member> {
    const user = await requireUser(ctx, sessionToken);
    const business = await activeBusinessOf(ctx, user);
    if (!business) throw new Error("Your business is still being set up. Please reload the page.");
    return { user, business, role: accessLevelOf(user) };
}

export function accessLevelOf(user: Doc<"users">): AccessLevel {
    if (user.userType === "main") return "Admin";
    return user.accessLevel ?? "Viewer";
}

export function requireRole(member: Member, allowed: AccessLevel[]) {
    if (!allowed.includes(member.role)) {
        throw new Error("You don't have permission to do this.");
    }
}

// Roles that may change business data (products, invoices, transactions).
export const EDITORS: AccessLevel[] = ["Admin", "Manager", "Editor"];
export const MANAGERS: AccessLevel[] = ["Admin", "Manager"];
export const ADMINS: AccessLevel[] = ["Admin"];

// Check that a record belongs to the caller's active business.
export function assertOwned<T extends { businessId?: Id<"businesses"> }>(
    doc: T | null,
    business: Doc<"businesses">,
    what = "Record"
): T {
    if (!doc || doc.businessId !== business._id) throw new Error(`${what} not found.`);
    return doc;
}

// Records synced from Kontar are edited in Kontar; changing them here would be undone by the next sync.
export function assertNotSynced<T extends { source?: string }>(doc: T): T {
    if (doc.source === "kontar") throw new Error("This record is managed in Kontar. Edit it in the Kontar app.");
    return doc;
}

// Fields every business record gets on insert. userId stays the owner for older code paths.
export function ownership(business: Doc<"businesses">) {
    return { userId: business.ownerId, businessId: business._id };
}

// Fields that must never leave the server.
export function publicUser(user: Doc<"users">) {
    const {
        otpCode: _otpCode,
        otpExpiry: _otpExpiry,
        otpAttempts: _otpAttempts,
        otpRequestedAt: _otpRequestedAt,
        invitationToken: _invitationToken,
        passcodeHash,
        passcodeAttempts: _passcodeAttempts,
        passcodeLockedUntil: _passcodeLockedUntil,
        ...safe
    } = user;
    return { ...safe, hasPasscode: !!passcodeHash };
}

// Only these fields may be changed by a user on their own profile.
export const SELF_EDITABLE_FIELDS = [
    "firstName",
    "lastName",
    "businessName",
    "niche",
    "location",
    "legalStructure",
    "operationRange",
    "size",
    "theme",
    "language",
    "agentName",
    "agentPersonality",
    "agentModel",
    "billingAddress",
    "primaryAddress",
    "staffResidencies",
    "currency",
    "seenGuides",
    "isFreshSignup",
    "hasConnectedBank",
    "completedRequirements",
    "funding",
] as const;

// Profile fields that live on the business, not the person. The UI calls the name "businessName".
export const BUSINESS_FIELDS = new Set<string>([
    "businessName",
    "niche",
    "location",
    "legalStructure",
    "operationRange",
    "size",
    "funding",
    "hasConnectedBank",
    "staffResidencies",
    "currency",
]);

export function toBusinessPatch(fields: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
        if (!BUSINESS_FIELDS.has(key)) continue;
        if (key === "businessName") {
            if (typeof value === "string" && value.trim()) out.name = value.trim();
        } else if (key === "currency") {
            if (typeof value === "string" && /^[A-Z]{3}$/.test(value)) out.currency = value;
        } else {
            out[key] = value;
        }
    }
    return out;
}

export function pickAllowed(
    updates: Record<string, unknown>,
    allowed: readonly string[]
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(updates, key)) out[key] = updates[key];
    }
    return out;
}

export function selfEditableFor(user: Doc<"users">): readonly string[] {
    if (accessLevelOf(user) === "Admin") return SELF_EDITABLE_FIELDS;
    // Anyone may record their own residency for the Regulations view; other business fields need Admin.
    return SELF_EDITABLE_FIELDS.filter((f) => !BUSINESS_FIELDS.has(f) || f === "staffResidencies");
}
