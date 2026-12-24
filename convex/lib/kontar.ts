// Helpers for Connect with Kontar. Pure apart from Web Crypto, so they are unit tested directly.

export type KontarConfig = {
    appUrl: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    tokenKey: string;
    feedKeyId: string;
    feedSecret: string;
    platformOwnerEmail: string;
};

export function kontarConfig(env: Record<string, string | undefined> = process.env): KontarConfig {
    return {
        appUrl: (env.KONTAR_APP_URL || "https://kontar-app.vantar-holdings.org").replace(/\/+$/, ""),
        clientId: env.KONTAR_CLIENT_ID || "",
        clientSecret: env.KONTAR_CLIENT_SECRET || "",
        redirectUri: env.KONTAR_REDIRECT_URI || "",
        tokenKey: env.KONTAR_TOKEN_KEY || "",
        feedKeyId: env.KONTAR_OWNER_FEED_KEY_ID || "",
        feedSecret: env.KONTAR_OWNER_FEED_SECRET || "",
        platformOwnerEmail: (env.AMSQUARE_PLATFORM_OWNER_EMAIL || "").trim().toLowerCase(),
    };
}

export const connectConfigured = (c: KontarConfig) => Boolean(c.clientId && c.clientSecret && c.redirectUri && c.tokenKey);
export const feedConfigured = (c: KontarConfig) => Boolean(c.feedKeyId && c.feedSecret && c.platformOwnerEmail);

export function base64url(bytes: Uint8Array): string {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(s: string): Uint8Array {
    const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export function randomUrlToken(byteLength = 32): string {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return base64url(bytes);
}

export async function pkceChallenge(verifier: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return base64url(new Uint8Array(digest));
}

async function aesKey(secret: string): Promise<CryptoKey> {
    const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// AES-256-GCM, "v1.<iv>.<ciphertext>" in base64url.
export async function encryptToken(plain: string, secret: string): Promise<string> {
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), new TextEncoder().encode(plain));
    return `v1.${base64url(iv)}.${base64url(new Uint8Array(ct))}`;
}

export async function decryptToken(box: string, secret: string): Promise<string> {
    const [version, iv, ct] = box.split(".");
    if (version !== "v1" || !iv || !ct) throw new Error("Unreadable Kontar token.");
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64url(iv) }, await aesKey(secret), fromBase64url(ct));
    return new TextDecoder().decode(plain);
}

export async function hmacHex(secret: string, message: string): Promise<string> {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
    return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// intent "signin" only changes the wording of Kontar's consent screen ("Sign in to AMSquare with Kontar").
export function authorizeUrl(c: KontarConfig, state: string, challenge: string, intent?: "signin"): string {
    const u = new URL(`${c.appUrl}/connect/amsquare`);
    u.searchParams.set("client_id", c.clientId);
    u.searchParams.set("redirect_uri", c.redirectUri);
    u.searchParams.set("state", state);
    u.searchParams.set("code_challenge", challenge);
    u.searchParams.set("code_challenge_method", "S256");
    if (intent) u.searchParams.set("intent", intent);
    return u.toString();
}

// ---- Mapping Kontar's snapshot (Konta api/_shared/amsquareConnect.js) to AMSquare rows ----

export type KontarSale = {
    id: string; date: string; title: string; client_name?: string; quantity: number; unit_price: number;
    amount: number; amount_paid: number; balance_due: number; status: string; currency: string;
    payment_method?: string | null;
};
export type KontarExpense = {
    id: string; date: string; title: string; category?: string; amount: number; currency: string;
    payment_method?: string | null; notes?: string | null;
};
export type KontarItem = {
    id: string; name: string; type: "Product" | "Service"; price: number; status: string;
    pricing_method?: string | null; stock?: number | null;
};
export type KontarContact = { id: string; name: string; phone?: string; email?: string; platform?: string };

export type KontarSnapshot = {
    connection_id: string;
    business: { id: string; name: string; niche?: string | null; description?: string | null; currency: string; plan: string; logo_url?: string | null };
    items: KontarItem[];
    contacts: KontarContact[];
    sales: KontarSale[];
    expenses: KontarExpense[];
    ids: { items: string[]; contacts: string[]; sales: string[]; expenses: string[] };
    analytics: unknown;
    // Store link visitors and conversion; null until Kontar records them, absent from older Kontar versions.
    storefront?: unknown;
    full: boolean;
    cursor: string;
};

const SALE_STATUS: Record<string, string> = {
    completed: "Completed",
    processing: "Pending",
    upcoming: "Pending",
    cancelled: "Cancelled",
};

export function saleToTransaction(s: KontarSale) {
    const partial = s.status === "processing" && s.amount_paid > 0;
    return {
        date: s.date,
        description: s.client_name ? `${s.title} - ${s.client_name}` : s.title,
        category: "Sales",
        amount: Math.abs(s.amount),
        status: SALE_STATUS[s.status] ?? "Pending",
        type: "credit" as const,
        merchant: s.client_name || undefined,
        paymentMethod: s.payment_method || undefined,
        notes: [
            s.quantity > 1 ? `${s.quantity} x ${s.unit_price} ${s.currency}` : undefined,
            partial ? `Paid ${s.amount_paid} of ${s.amount} ${s.currency}, ${s.balance_due} due` : undefined,
        ].filter(Boolean).join(". ") || undefined,
    };
}

export function expenseToTransaction(e: KontarExpense) {
    return {
        date: e.date,
        description: e.title,
        category: e.category || "Other",
        amount: -Math.abs(e.amount),
        status: "Completed",
        type: "debit" as const,
        paymentMethod: e.payment_method || undefined,
        notes: e.notes || undefined,
    };
}

export function itemToService(i: KontarItem) {
    return {
        type: i.type === "Service" ? ("Service" as const) : ("Product" as const),
        name: i.name,
        description: [i.pricing_method, i.stock != null ? `Stock: ${i.stock}` : undefined].filter(Boolean).join(" · "),
        price: i.price,
        status: i.status === "active" ? ("Active" as const) : ("Archived" as const),
    };
}

export function contactToClient(c: KontarContact) {
    return {
        name: c.name || "Client",
        phone: c.phone || undefined,
        email: c.email || undefined,
        platform: c.platform || undefined,
    };
}
