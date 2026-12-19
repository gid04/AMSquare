// Currency helpers shared by the server (auth.me) and the app.

// Countries named in a business location, mapped to the currency people there pay in.
const BY_COUNTRY: Record<string, string> = {
    benin: "XOF", "bénin": "XOF", togo: "XOF", senegal: "XOF", "sénégal": "XOF", "cote d'ivoire": "XOF", "côte d'ivoire": "XOF",
    "ivory coast": "XOF", mali: "XOF", "burkina faso": "XOF", niger: "XOF", "guinea-bissau": "XOF", "guinée-bissau": "XOF",
    cameroon: "XAF", cameroun: "XAF", gabon: "XAF", chad: "XAF", tchad: "XAF", congo: "XAF", "central african republic": "XAF",
    "equatorial guinea": "XAF", nigeria: "NGN", ghana: "GHS", kenya: "KES", "south africa": "ZAR", morocco: "MAD", maroc: "MAD",
    egypt: "EGP", rwanda: "RWF", uganda: "UGX", tanzania: "TZS", ethiopia: "ETB", guinea: "GNF", "guinée": "GNF",
    france: "EUR", belgium: "EUR", belgique: "EUR", germany: "EUR", spain: "EUR", italy: "EUR", portugal: "EUR", netherlands: "EUR",
    ireland: "EUR", "united kingdom": "GBP", uk: "GBP", england: "GBP", canada: "CAD", switzerland: "CHF", suisse: "CHF",
    "united states": "USD", usa: "USD", "united arab emirates": "AED", uae: "AED", india: "INR", china: "CNY", japan: "JPY",
};

// Cities that are often written without their country.
const BY_CITY: Record<string, string> = {
    cotonou: "XOF", "porto-novo": "XOF", "porto novo": "XOF", lome: "XOF", "lomé": "XOF", dakar: "XOF", abidjan: "XOF",
    bamako: "XOF", ouagadougou: "XOF", niamey: "XOF", lagos: "NGN", abuja: "NGN", accra: "GHS", nairobi: "KES", douala: "XAF",
    yaounde: "XAF", "yaoundé": "XAF", libreville: "XAF", paris: "EUR", london: "GBP",
};

export function currencyForLocation(location?: string | null): string | null {
    if (!location) return null;
    const parts = location.split(",").map((p) => p.trim().toLowerCase()).filter(Boolean);
    for (const p of [...parts].reverse()) if (BY_COUNTRY[p]) return BY_COUNTRY[p];
    for (const p of parts) if (BY_CITY[p]) return BY_CITY[p];
    return null;
}

// The currencies offered in Settings, most used by AMSquare customers first.
export const CURRENCIES = ["XOF", "XAF", "NGN", "GHS", "KES", "ZAR", "MAD", "EUR", "USD", "GBP", "CAD", "CHF", "AED", "INR", "CNY", "JPY", "EGP", "RWF", "UGX", "TZS", "ETB", "GNF"];

// Currencies written with their symbol; the rest are written with their code after the amount.
const SYMBOL = new Set(["USD", "EUR", "GBP"]);

// Currencies without minor units in practice.
const WHOLE = new Set(["XOF", "XAF", "JPY", "RWF", "UGX", "GNF", "NGN", "KES", "TZS"]);

// "$1,250", "€1,250.50" or, for currencies shown by code, "7,750 XOF" (how Kontar writes them).
export function formatMoney(amount: number, currency = "USD", locale?: string, opts: { compact?: boolean; signed?: boolean } = {}): string {
    const code = /^[A-Z]{3}$/.test(currency) ? currency : "USD";
    const n = Number.isFinite(amount) ? amount : 0;
    const digits = WHOLE.has(code) ? 0 : 2;
    const number: Intl.NumberFormatOptions = {
        notation: opts.compact ? "compact" : "standard",
        minimumFractionDigits: opts.compact || Number.isInteger(n) ? 0 : digits,
        maximumFractionDigits: opts.compact ? 1 : digits,
        signDisplay: opts.signed ? "exceptZero" : "auto",
    };
    try {
        if (SYMBOL.has(code)) {
            return new Intl.NumberFormat(locale, { ...number, style: "currency", currency: code, currencyDisplay: "narrowSymbol" }).format(n).replace(/\u00a0|\u202f/g, " ");
        }
        return `${new Intl.NumberFormat(locale, number).format(n).replace(/\u00a0|\u202f/g, " ")} ${code}`;
    } catch {
        return `${n.toLocaleString()} ${code}`;
    }
}

// Symbol or code shown next to an amount field, e.g. "$" or "XOF".
export function currencyLabel(currency = "USD"): string {
    if (currency === "USD") return "$";
    if (currency === "EUR") return "€";
    if (currency === "GBP") return "£";
    return currency;
}
