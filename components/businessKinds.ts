import { Building2, GitBranch, Handshake, Landmark } from 'lucide-react';
import type React from 'react';
import { BusinessKind } from '../convex/lib/hierarchy';

export type Kind = BusinessKind;

export const KINDS: { kind: Kind; hint: string; icon: React.FC<{ className?: string }> }[] = [
  { kind: 'Business', hint: 'A company you run', icon: Building2 },
  { kind: 'Holding', hint: 'Owns other businesses', icon: Landmark },
  { kind: 'Branch', hint: 'A division of a holding', icon: GitBranch },
  { kind: 'Client', hint: 'Work you do for someone', icon: Handshake },
];

export interface BusinessRow {
  _id: string;
  name: string;
  kind: string;
  parentId?: string;
  isActive: boolean;
  kontar?: 'platform' | 'shop' | null;
  depth: number;
}

// Order businesses as a tree: each parent followed by the businesses under it.
export const toTree = (items: Omit<BusinessRow, 'depth'>[]): BusinessRow[] => {
  const ids = new Set(items.map((b) => b._id));
  const children = new Map<string, Omit<BusinessRow, 'depth'>[]>();
  for (const b of items) {
    const key = b.parentId && ids.has(b.parentId) ? b.parentId : 'root';
    children.set(key, [...(children.get(key) ?? []), b]);
  }
  const out: BusinessRow[] = [];
  const walk = (key: string, depth: number) => {
    for (const b of (children.get(key) ?? []).sort((a, z) => a.name.localeCompare(z.name))) {
      out.push({ ...b, depth });
      walk(b._id, depth + 1);
    }
  };
  walk('root', 0);
  return out;
};

// What the parent of each kind is called in forms.
export const PARENT_LABEL: Record<Kind, string> = {
  Holding: 'Owned by',
  Branch: 'Holding it belongs to',
  Business: 'Part of',
  Client: 'Work done by',
};
