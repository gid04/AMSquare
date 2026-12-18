import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { Check, ChevronsUpDown, Link2, Loader2, Plus, X } from 'lucide-react';
import { useConnectKontar } from './KontarPanel';
import { api } from '../convex/_generated/api';
import { getSessionToken } from '../utils/session';

type Kind = 'Holding' | 'Branch' | 'Business' | 'Client';
const KINDS: Kind[] = ['Holding', 'Branch', 'Business', 'Client'];

interface BusinessSwitcherProps {
  businessName?: string;
  canManage: boolean; // only the account owner can add or switch businesses
}

interface Row {
  _id: string;
  name: string;
  kind: string;
  parentId?: string;
  isActive: boolean;
  depth: number;
}

// Order businesses as a tree: each parent followed by the businesses under it.
const toTree = (items: Omit<Row, 'depth'>[]): Row[] => {
  const ids = new Set(items.map((b) => b._id));
  const children = new Map<string, Omit<Row, 'depth'>[]>();
  for (const b of items) {
    const key = b.parentId && ids.has(b.parentId) ? b.parentId : 'root';
    children.set(key, [...(children.get(key) ?? []), b]);
  }
  const out: Row[] = [];
  const walk = (key: string, depth: number) => {
    for (const b of (children.get(key) ?? []).sort((a, z) => a.name.localeCompare(z.name))) {
      out.push({ ...b, depth });
      walk(b._id, depth + 1);
    }
  };
  walk('root', 0);
  return out;
};

export const BusinessSwitcher: React.FC<BusinessSwitcherProps> = ({ businessName, canManage }) => {
  const sessionToken = getSessionToken();
  const businesses = useQuery(api.businesses.list, canManage && sessionToken ? { sessionToken } : 'skip');
  const switchTo = useMutation(api.businesses.switchTo);
  const create = useMutation(api.businesses.create);
  const kontar = useQuery(api.kontar.status, canManage && sessionToken ? { sessionToken } : 'skip');
  const { connect: connectKontar, busy: connectingKontar, error: kontarError } = useConnectKontar();

  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<{ name: string; kind: Kind; parentId: string; location: string }>({
    name: '', kind: 'Business', parentId: '', location: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => toTree((businesses ?? []) as Omit<Row, 'depth'>[]), [businesses]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const label = (
    <span className="font-bold text-white tracking-wider text-lg uppercase truncate max-w-[150px]">
      {businessName || 'AMSQUARE'}
    </span>
  );

  if (!canManage) return label;

  const handleSwitch = async (id: string, isActive: boolean) => {
    setOpen(false);
    if (isActive) return;
    try {
      await switchTo({ sessionToken, businessId: id as any });
    } catch (err) {
      console.error('Failed to switch business:', err);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Please give the business a name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await create({
        sessionToken,
        name: form.name.trim(),
        kind: form.kind,
        parentId: (form.parentId || undefined) as any,
        location: form.location.trim() || undefined,
      });
      setCreating(false);
      setForm({ name: '', kind: 'Business', parentId: '', location: '' });
    } catch (err: any) {
      setError(err?.message || 'Could not create the business.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 rounded-lg -mx-1 px-1 py-0.5 hover:bg-white/5 transition-colors"
        title="Switch business"
      >
        {label}
        <ChevronsUpDown className="w-4 h-4 text-slate-500 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 w-64 rounded-xl border border-slate-800 bg-[#111] shadow-2xl z-50 py-2">
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-600">Your businesses</p>
          <div className="max-h-72 overflow-y-auto">
            {businesses === undefined && (
              <div className="px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-3 h-3 animate-spin" /> Loading
              </div>
            )}
            {rows.map((b) => (
              <button
                key={b._id}
                onClick={() => handleSwitch(b._id, b.isActive)}
                className="w-full flex items-center gap-2 py-2 pr-3 text-left text-sm hover:bg-white/5"
                style={{ paddingLeft: 12 + b.depth * 14 }}
              >
                <span className={`truncate flex-1 ${b.isActive ? 'text-white font-semibold' : 'text-slate-400'}`}>{b.name}</span>
                <span className="text-[10px] uppercase tracking-wide text-slate-600">{b.kind}</span>
                {b.isActive && <Check className="w-4 h-4 text-[var(--primary-color)] shrink-0" />}
              </button>
            ))}
          </div>
          <div className="border-t border-slate-800 mt-2 pt-2">
            <button
              onClick={() => { setOpen(false); setCreating(true); setError(''); }}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-white/5"
            >
              <Plus className="w-4 h-4" /> New business
            </button>
            {kontar?.canConnect && (
              <button
                onClick={connectKontar}
                disabled={connectingKontar}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-white/5"
                title="Add a business from your Kontar account"
              >
                {connectingKontar ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} Connect Kontar business
              </button>
            )}
            {kontarError && <p className="px-3 pb-1 text-xs text-red-400">{kontarError}</p>}
          </div>
        </div>
      )}

      {creating && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => !busy && setCreating(false)}>
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white text-slate-900 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">New business</h2>
              <button type="button" onClick={() => setCreating(false)} className="p-1 rounded-lg hover:bg-slate-100" aria-label="Close">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-500">Name</span>
              <input
                autoFocus
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-black/10"
                placeholder="e.g. Vantar Studios"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-500">Type</span>
                <select
                  value={form.kind}
                  onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-500">Part of</span>
                <select
                  value={form.parentId}
                  onChange={(e) => setForm({ ...form, parentId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="">Nothing (top level)</option>
                  {rows.map((b) => (
                    <option key={b._id} value={b._id}>{'\u00a0\u00a0'.repeat(b.depth)}{b.name}</option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-500">Location (optional)</span>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-black/10"
                placeholder="e.g. Lagos, Nigeria"
              />
            </label>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-black text-white py-2.5 text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Create and open
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
