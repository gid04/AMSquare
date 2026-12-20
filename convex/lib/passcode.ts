// Passcodes for team members who joined from an invitation.
// Stored as PBKDF2-SHA256 with a random salt, never in plain text: "pbkdf2$<iterations>$<salt>$<hash>".
import { randomHex } from "./session";

export const PASSCODE_MIN_LENGTH = 6;
export const PASSCODE_MAX_ATTEMPTS = 5;
export const PASSCODE_LOCK_MS = 15 * 60 * 1000;
const ITERATIONS = 100_000;

function hex(buf: ArrayBuffer): string {
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function derive(passcode: string, salt: string, iterations: number): Promise<string> {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(passcode), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations },
        key,
        256
    );
    return hex(bits);
}

// Returns an error message, or null when the passcode is acceptable.
export function passcodeProblem(passcode: string): string | null {
    if (passcode.length < PASSCODE_MIN_LENGTH) return `Your passcode needs at least ${PASSCODE_MIN_LENGTH} characters.`;
    if (passcode.length > 128) return "Your passcode is too long.";
    return null;
}

export async function hashPasscode(passcode: string): Promise<string> {
    const salt = randomHex(16);
    return `pbkdf2$${ITERATIONS}$${salt}$${await derive(passcode, salt, ITERATIONS)}`;
}

export async function checkPasscode(passcode: string, stored: string): Promise<boolean> {
    const [scheme, iter, salt, hash] = stored.split("$");
    if (scheme !== "pbkdf2" || !salt || !hash) return false;
    const got = await derive(passcode, salt, Number(iter));
    // Constant-time compare
    if (got.length !== hash.length) return false;
    let diff = 0;
    for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ hash.charCodeAt(i);
    return diff === 0;
}
