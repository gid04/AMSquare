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
    if (normalized === email) return null;
    return await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", normalized))
        .first();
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

// The account that owns the business data: the owner themself, or the owner a staff member works for.
export function businessIdOf(user: Doc<"users">): Id<"users"> {
    if (user.userType === "staff") {
        if (!user.mainUserId) throw new Error("Staff account is not linked to a business.");
        return user.mainUserId;
    }
    return user._id;
}

export function accessLevelOf(user: Doc<"users">): AccessLevel {
    if (user.userType === "main") return "Admin";
    return user.accessLevel ?? "Viewer";
}

export function requireRole(user: Doc<"users">, allowed: AccessLevel[]) {
    if (!allowed.includes(accessLevelOf(user))) {
        throw new Error("You don't have permission to do this.");
    }
}

// Roles that may change business data (products, invoices, transactions).
export const EDITORS: AccessLevel[] = ["Admin", "Manager", "Editor"];
export const MANAGERS: AccessLevel[] = ["Admin", "Manager"];
export const ADMINS: AccessLevel[] = ["Admin"];

// Check that a record belongs to the caller's business.
export function assertOwned<T extends { userId: Id<"users"> }>(
    doc: T | null,
    businessId: Id<"users">,
    what = "Record"
): T {
    if (!doc || doc.userId !== businessId) throw new Error(`${what} not found.`);
    return doc;
}

// Fields that must never leave the server.
export function publicUser(user: Doc<"users">) {
    const {
        otpCode: _otpCode,
        otpExpiry: _otpExpiry,
        otpAttempts: _otpAttempts,
        otpRequestedAt: _otpRequestedAt,
        invitationToken: _invitationToken,
        ...safe
    } = user;
    return safe;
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
    "seenGuides",
    "isFreshSignup",
    "hasConnectedBank",
    "completedRequirements",
    "funding",
] as const;

// Business profile fields only the owner or an Admin may change.
export const BUSINESS_FIELDS = new Set<string>([
    "businessName",
    "niche",
    "location",
    "legalStructure",
    "operationRange",
    "size",
    "funding",
    "hasConnectedBank",
]);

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
    return SELF_EDITABLE_FIELDS.filter((f) => !BUSINESS_FIELDS.has(f));
}
