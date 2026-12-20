// Which business can sit under which. Shared by the Convex functions (which enforce it)
// and the app (which only offers choices that pass).
//
//   Holding   owns other businesses. Top level, or under another holding.
//   Branch    a division of a holding. Always under a holding.
//   Business  a company you run. Top level, or under a holding or a branch.
//   Client    work you do for someone. Top level, or under the holding, branch or business doing the work.

export type BusinessKind = "Holding" | "Branch" | "Business" | "Client";

export const BUSINESS_KINDS: BusinessKind[] = ["Business", "Holding", "Branch", "Client"];

export const KIND_RULES: Record<BusinessKind, { parents: BusinessKind[]; topLevel: boolean }> = {
    Holding: { parents: ["Holding"], topLevel: true },
    Branch: { parents: ["Holding"], topLevel: false },
    Business: { parents: ["Holding", "Branch"], topLevel: true },
    Client: { parents: ["Holding", "Branch", "Business"], topLevel: true },
};

// Records from before kinds existed, or with an unknown kind, count as a plain business.
export function kindOf(kind: string | null | undefined): BusinessKind {
    return kind && kind in KIND_RULES ? (kind as BusinessKind) : "Business";
}

export function canSitUnder(child: BusinessKind, parent: BusinessKind | null): boolean {
    const rule = KIND_RULES[child];
    return parent === null ? rule.topLevel : rule.parents.includes(parent);
}

// The kinds that may sit under a business of this kind.
export function allowedChildren(kind: BusinessKind): BusinessKind[] {
    return BUSINESS_KINDS.filter((k) => KIND_RULES[k].parents.includes(kind));
}

// Why this arrangement is not allowed, or null when it is.
export function hierarchyProblem(
    kind: BusinessKind,
    parentKind: BusinessKind | null,
    childKinds: BusinessKind[] = []
): string | null {
    if (!canSitUnder(kind, parentKind)) {
        if (parentKind === null) return `A ${kind.toLowerCase()} must sit under a holding.`;
        return `A ${kind.toLowerCase()} can't sit under a ${parentKind.toLowerCase()}.`;
    }
    const misfit = childKinds.find((c) => !canSitUnder(c, kind));
    if (misfit) {
        return `This business has a ${misfit.toLowerCase()} under it, which can't sit under a ${kind.toLowerCase()}. Move it first.`;
    }
    return null;
}
