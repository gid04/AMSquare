import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from 'convex/react';
import { Building2, Check, LayoutGrid, ChevronDown, ChevronsUpDown, GitBranch, Handshake, Landmark, Link2, Loader2, MapPin, Plus, X } from 'lucide-react';
import { useConnectKontar } from './KontarPanel';
import { api } from '../convex/_generated/api';
import { getSessionToken } from '../utils/session';
import { useI18n } from '../utils/i18n';
import { KontarMark } from './KontarMark';

type Kind = 'Holding' | 'Branch' | 'Business' | 'Client';
const KINDS: { kind: Kind; hint: string; icon: React.FC<{ className?: string }> }[] = [
  { kind: 'Business', hint: 'A company you run', icon: Building2 },
  { kind: 'Holding', hint: 'Owns other businesses', icon: Landmark },
  { kind: 'Branch', hint: 'A division of a holding', icon: GitBranch },
  { kind: 'Client', hint: 'Work you do for someone', icon: Handshake },
];

const inputClass =
  'mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 focus:ring-4 focus:ring-slate-900/5';

interface BusinessSwitcherProps {
  businessName?: string;
  canManage: boolean; // only the account owner can add or switch businesses
  allActive?: boolean; // the combined "All businesses" view is open
  onAll?: () => void;
  onSwitched?: () => void;
}

interface Row {
  _id: string;
  name: string;
  kind: string;
  parentId?: string;
  isActive: boolean;
  kontar?: 'platform' | 'shop' | null;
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

export const BusinessSwitcher: React.FC<BusinessSwitcherProps> = ({ businessName, canManage, allActive = false, onAll, onSwitched }) => {
  const { t } = useI18n();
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
    <span className={`font-bold text-white tracking-wider ${allActive ? "text-base" : "text-lg"} uppercase truncate max-w-[150px]`}>
      {allActive ? t('All businesses') : businessName || 'AMSQUARE'}
    </span>
  );

  if (!canManage) return label;

  const handleSwitch = async (id: string, isActive: boolean) => {
    setOpen(false);
    onSwitched?.();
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
        title={t('Switch business')}
      >
        {label}
        <ChevronsUpDown className="w-4 h-4 text-slate-500 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 w-64 rounded-xl border border-slate-800 bg-[#111] shadow-2xl z-50 py-2">
          {onAll && (
            <div className="px-1.5 pb-2 mb-2 border-b border-slate-800">
              <button
                onClick={() => { setOpen(false); onAll(); }}
                className={`w-full flex items-center gap-2.5 rounded-lg px-1.5 py-2 text-left text-sm hover:bg-white/5 ${allActive ? 'text-white font-semibold' : 'text-slate-300'}`}
              >
                <span className="w-6 h-6 rounded-md bg-white/10 flex items-center justify-center shrink-0"><LayoutGrid className="w-3.5 h-3.5" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{t('All businesses')}</span>
                  <span className="block text-[11px] font-normal text-slate-500 truncate">{t('Everything combined')}</span>
                </span>
                {allActive && <Check className="w-4 h-4 text-[var(--primary-color)] shrink-0" />}
              </button>
            </div>
          )}
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-600">{t('Your businesses')}</p>
          <div className="max-h-72 overflow-y-auto">
            {businesses === undefined && (
              <div className="px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-3 h-3 animate-spin" /> {t('Loading')}
              </div>
            )}
            {rows.map((b) => (
              <button
                key={b._id}
                onClick={() => handleSwitch(b._id, b.isActive)}
                className="w-full flex items-center gap-2 py-2 pr-3 text-left text-sm hover:bg-white/5"
                style={{ paddingLeft: 12 + b.depth * 14 }}
              >
                <span className={`truncate flex-1 ${b.isActive && !allActive ? 'text-white font-semibold' : 'text-slate-400'}`}>{b.name}</span>
                {b.kontar && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#388849]/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#6fcf86]" title={b.kontar === 'platform' ? t('Linked to the Kontar platform') : t('Synced from Kontar')}>
                    <KontarMark className="w-2 h-2.5" /> Kontar
                  </span>
                )}
                {!b.kontar && <span className="text-[10px] uppercase tracking-wide text-slate-600">{t(b.kind)}</span>}
                {b.isActive && !allActive && <Check className="w-4 h-4 text-[var(--primary-color)] shrink-0" />}
              </button>
            ))}
          </div>
          <div className="border-t border-slate-800 mt-2 pt-2">
            <button
              onClick={() => { setOpen(false); setCreating(true); setError(''); }}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-white/5"
            >
              <Plus className="w-4 h-4" /> {t('New business')}
            </button>
            {kontar?.canConnect && (
              <button
                onClick={connectKontar}
                disabled={connectingKontar}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-white/5"
                title={t('Add a business from your Kontar account')}
              >
                {connectingKontar ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} {t('Connect Kontar business')}
              </button>
            )}
            {kontarError && <p className="px-3 pb-1 text-xs text-red-400">{kontarError}</p>}
          </div>
        </div>
      )}

      {creating && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4 whitespace-normal"
          onClick={() => !busy && setCreating(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[100dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white text-slate-900 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-business-title"
          >
            <div className="flex items-start justify-between gap-4 px-6 pt-6">
              <div>
                <h2 id="new-business-title" className="text-lg font-bold tracking-tight">{t('New business')}</h2>
                <p className="text-sm text-slate-500 mt-0.5">{t('It gets its own transactions, team and reports.')}</p>
              </div>
              <button type="button" onClick={() => setCreating(false)} className="p-1.5 -mr-1.5 rounded-lg hover:bg-slate-100" aria-label={t('Close')}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-5">
              <div>
                <label htmlFor="nb-name" className="block text-sm font-medium text-slate-700">{t('Name')}</label>
                <input
                  id="nb-name"
                  autoFocus
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputClass}
                  placeholder="e.g. Vantar Studios"
                />
              </div>

              <div>
                <span className="block text-sm font-medium text-slate-700">{t('Type')}</span>
                <div className="mt-1.5 grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('Type')}>
                  {KINDS.map(({ kind, hint, icon: Icon }) => {
                    const on = form.kind === kind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setForm({ ...form, kind })}
                        className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
                      >
                        <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${on ? 'text-[var(--primary-color)]' : 'text-slate-400'}`} />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">{t(kind)}</span>
                          <span className={`block text-[11px] leading-snug ${on ? 'text-slate-300' : 'text-slate-400'}`}>{t(hint)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="nb-parent" className="block text-sm font-medium text-slate-700">{t('Part of')}</label>
                <div className="relative">
                  <select
                    id="nb-parent"
                    value={form.parentId}
                    onChange={(e) => setForm({ ...form, parentId: e.target.value })}
                    className={`${inputClass} appearance-none pr-9 bg-white`}
                  >
                    <option value="">{t('Nothing, it stands on its own')}</option>
                    {rows.map((b) => (
                      <option key={b._id} value={b._id}>{'\u00a0\u00a0\u00a0'.repeat(b.depth)}{b.name}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 mt-0.5 -translate-y-1/2 w-4 h-4 text-slate-400" />
                </div>
              </div>

              <div>
                <label htmlFor="nb-location" className="block text-sm font-medium text-slate-700">
                  {t('Location')} <span className="font-normal text-slate-400">({t('optional')})</span>
                </label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-1/2 mt-0.5 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    id="nb-location"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    className={`${inputClass} pl-9`}
                    placeholder="e.g. Lagos, Nigeria"
                  />
                </div>
              </div>

              {error && <p className="text-sm text-red-600">{error}</p>}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-6 py-4 border-t border-slate-100 bg-slate-50/60 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setCreating(false)}
                disabled={busy}
                className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-black text-white px-5 py-2.5 text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {t('Create and open')}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </div>
  );
};
