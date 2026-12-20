import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { AlertCircle, Check, ChevronDown, CornerDownRight, Loader2, MapPin } from 'lucide-react';
import { api } from '../convex/_generated/api';
import { KIND_RULES, allowedChildren, canSitUnder, kindOf } from '../convex/lib/hierarchy';
import { UserData } from '../types';
import { getSessionToken } from '../utils/session';
import { useI18n } from '../utils/i18n';
import { KINDS, Kind, PARENT_LABEL, BusinessRow, toTree } from './businessKinds';

const SIZES = ['0-1', '0-10', '0-100', '100-500', '100-1000', '1000+'];

const PLURAL: Record<Kind, string> = { Holding: 'Holdings', Branch: 'Branches', Business: 'Businesses', Client: 'Clients' };

const inputClass =
  'w-full px-4 py-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-black transition-all disabled:bg-slate-50 disabled:text-slate-500';

interface Form {
  name: string;
  kind: Kind;
  parentId: string;
  niche: string;
  location: string;
  legalStructure: string;
  size: string;
}

interface BusinessSetupProps {
  userData: UserData;
  onUpdateUserData?: (updates: Partial<UserData>) => void | Promise<void>;
  onBack: () => void;
}

// Settings > Business setup: the open business's type, where it sits among the owner's
// businesses, and its profile. Only choices allowed by convex/lib/hierarchy.ts are offered.
export const BusinessSetup: React.FC<BusinessSetupProps> = ({ userData, onUpdateUserData, onBack }) => {
  const { t } = useI18n();
  const sessionToken = getSessionToken();
  const businesses = useQuery(api.businesses.list, sessionToken ? { sessionToken } : 'skip');
  const update = useMutation(api.businesses.update);

  const rows = useMemo(() => toTree((businesses ?? []) as Omit<BusinessRow, 'depth'>[]), [businesses]);
  const current = rows.find((b) => b._id === userData.activeBusinessId);

  const saved: Form | null = current
    ? {
        name: current.name,
        kind: kindOf(current.kind),
        parentId: current.parentId && rows.some((b) => b._id === current.parentId) ? current.parentId : '',
        niche: userData.niche || '',
        location: userData.location || '',
        legalStructure: userData.legalStructure || '',
        size: userData.size || '',
      }
    : null;

  const [form, setForm] = useState<Form | null>(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  // Fill the form once the business list arrives, and again after switching business.
  useEffect(() => {
    setForm(saved);
    setError('');
    setDone(false);
  }, [current?._id]);

  if (businesses === undefined || !form || !saved || !current) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-10 flex justify-center animate-slide-left">
        <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
      </div>
    );
  }

  // This business and everything below it can't become its parent.
  const below = new Set<string>([current._id]);
  for (const b of rows) if (b.parentId && below.has(b.parentId)) below.add(b._id);
  const children = rows.filter((b) => b.parentId === current._id);
  const childKinds = children.map((c) => kindOf(c.kind));

  const kindBlocked = (kind: Kind) => childKinds.find((c) => !canSitUnder(c, kind));
  const parent = rows.find((b) => b._id === form.parentId);
  // An arrangement saved before these rules may not fit them; keep it visible so it can be fixed.
  const parentRows = rows.filter((b) => !below.has(b._id) && (canSitUnder(form.kind, kindOf(b.kind)) || b._id === parent?._id));
  const parentOk = parent ? canSitUnder(form.kind, kindOf(parent.kind)) : KIND_RULES[form.kind].topLevel;
  const canHold = allowedChildren(form.kind);

  const set = (patch: Partial<Form>) => { setForm({ ...form, ...patch }); setDone(false); setError(''); };
  const pickKind = (kind: Kind) => {
    const keep = parent && canSitUnder(kind, kindOf(parent.kind));
    set({ kind, parentId: keep ? form.parentId : '' });
  };

  const structureChanged = form.name.trim() !== saved.name || form.kind !== saved.kind || form.parentId !== saved.parentId;
  const profileKeys = ['niche', 'location', 'legalStructure', 'size'] as const;
  const profileChanged = profileKeys.some((k) => form[k].trim() !== saved[k]);
  const dirty = structureChanged || profileChanged;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return setError(t('Please give the business a name.'));
    if (!parentOk) return setError(parent ? t('A {kind} can\u2019t sit under {name}. Pick another.', { kind: t(form.kind).toLowerCase(), name: parent.name }) : t('A branch must sit under a holding.'));
    setBusy(true);
    setError('');
    try {
      if (structureChanged) {
        await update({
          sessionToken,
          businessId: current._id as any,
          ...(form.name.trim() !== saved.name && !userData.kontarSource ? { name: form.name.trim() } : {}),
          ...(form.kind !== saved.kind ? { kind: form.kind } : {}),
          ...(form.parentId !== saved.parentId ? { parentId: (form.parentId || null) as any } : {}),
        });
      }
      if (profileChanged && onUpdateUserData) {
        const patch: Partial<UserData> = {};
        for (const k of profileKeys) if (form[k].trim() !== saved[k]) patch[k] = form[k].trim();
        await onUpdateUserData(patch);
      }
      setDone(true);
    } catch (err: any) {
      setError(err?.data || err?.message?.replace(/^.*Uncaught Error: /, '').split('\n')[0] || t('Could not save the changes.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden animate-slide-left">
      <div className="p-6 border-b border-slate-100 bg-slate-50/50">
        <h2 className="text-base font-bold text-slate-900">{t('Business setup')}</h2>
        <p className="text-xs text-slate-500 mt-1">{t('Type, structure and profile of {business}.', { business: saved.name })}</p>
      </div>

      <div className="p-6 space-y-6">
        <div className="space-y-2">
          <label htmlFor="bs-name" className="text-xs font-bold text-slate-500 uppercase">{t('Name')}</label>
          <input
            id="bs-name"
            value={form.name}
            onChange={(e) => set({ name: e.target.value })}
            disabled={userData.kontarSource}
            className={inputClass}
          />
          {userData.kontarSource && <p className="text-[11px] text-slate-400">{t('The name comes from Kontar. Change it there.')}</p>}
        </div>

        <div className="space-y-2">
          <span className="text-xs font-bold text-slate-500 uppercase">{t('Type')}</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup" aria-label={t('Type')}>
            {KINDS.map(({ kind, hint, icon: Icon }) => {
              const on = form.kind === kind;
              const blocker = kindBlocked(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!!blocker}
                  onClick={() => pickKind(kind)}
                  title={blocker ? t('Something under it can\u2019t sit under this type.') : undefined}
                  className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
                >
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${on ? 'text-[var(--primary-color)]' : 'text-slate-400'}`} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{t(kind)}</span>
                    <span className={`block text-[11px] leading-snug ${on ? 'text-slate-300' : 'text-slate-400'}`}>
                      {blocker ? t('Move what\u2019s under it first') : t(hint)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="bs-parent" className="text-xs font-bold text-slate-500 uppercase">{t(PARENT_LABEL[form.kind])}</label>
          <div className="relative">
            <select
              id="bs-parent"
              value={form.parentId}
              onChange={(e) => set({ parentId: e.target.value })}
              className={`${inputClass} appearance-none pr-10 cursor-pointer`}
            >
              {KIND_RULES[form.kind].topLevel
                ? <option value="">{t('Nothing, it stands on its own')}</option>
                : <option value="" disabled>{t('Choose a holding')}</option>}
              {parentRows.map((b) => (
                <option key={b._id} value={b._id}>{'\u00a0\u00a0\u00a0'.repeat(b.depth)}{b.name} · {t(kindOf(b.kind))}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          </div>
          {!parentOk && (
            <p className="flex items-center gap-1.5 text-[11px] text-amber-600">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {parent
                ? t('A {kind} can\u2019t sit under {name}. Pick another.', { kind: t(form.kind).toLowerCase(), name: parent.name })
                : parentRows.length ? t('A branch must sit under a holding.') : t('Create a holding first, then put this branch under it.')}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-4">
          <p className="text-xs font-bold text-slate-500 uppercase">{t('Under this business')}</p>
          {children.length ? (
            <ul className="mt-2 space-y-1.5">
              {children.map((c) => (
                <li key={c._id} className="flex items-center gap-2 text-sm text-slate-700">
                  <CornerDownRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{c.name}</span>
                  <span className="text-[10px] uppercase tracking-wide text-slate-400">{t(kindOf(c.kind))}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-sm text-slate-500">{t('Nothing yet.')}</p>
          )}
          <p className="mt-3 text-[11px] text-slate-400">
            {canHold.length
              ? t('A {kind} can hold: {kinds}.', { kind: t(form.kind).toLowerCase(), kinds: canHold.map((k) => t(PLURAL[k]).toLowerCase()).join(', ') })
              : t('Nothing can sit under a client.')}
          </p>
        </div>

        <div className="h-px bg-slate-100"></div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor="bs-niche" className="text-xs font-bold text-slate-500 uppercase">{t('Industry')}</label>
            <input id="bs-niche" value={form.niche} onChange={(e) => set({ niche: e.target.value })} className={inputClass} placeholder="e.g. Fintech" />
          </div>
          <div className="space-y-2">
            <label htmlFor="bs-location" className="text-xs font-bold text-slate-500 uppercase">{t('Location')}</label>
            <div className="relative">
              <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input id="bs-location" value={form.location} onChange={(e) => set({ location: e.target.value })} className={`${inputClass} pl-11`} placeholder="e.g. Lagos, Nigeria" />
            </div>
          </div>
          <div className="space-y-2">
            <label htmlFor="bs-legal" className="text-xs font-bold text-slate-500 uppercase">{t('Legal structure')}</label>
            <input id="bs-legal" value={form.legalStructure} onChange={(e) => set({ legalStructure: e.target.value })} className={inputClass} placeholder="e.g. LLC" />
          </div>
          <div className="space-y-2">
            <label htmlFor="bs-size" className="text-xs font-bold text-slate-500 uppercase">{t('Team size')}</label>
            <div className="relative">
              <select id="bs-size" value={form.size} onChange={(e) => set({ size: e.target.value })} className={`${inputClass} appearance-none pr-10 cursor-pointer`}>
                <option value="">{t('Not set')}</option>
                {[...new Set([...SIZES, ...(form.size && !SIZES.includes(form.size) ? [form.size] : [])])].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            </div>
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>

      <div className="p-6 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
        <button type="button" onClick={onBack} className="text-sm font-bold text-slate-600 hover:text-black">{t('Back to Settings')}</button>
        <div className="flex items-center justify-end gap-3">
          {done && !dirty && <span className="flex items-center gap-1 text-sm text-emerald-600"><Check className="w-4 h-4" /> {t('Saved')}</span>}
          <button
            type="submit"
            disabled={busy || !dirty}
            className="rounded-xl bg-black text-white px-5 py-2.5 text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {t('Save changes')}
          </button>
        </div>
      </div>
    </form>
  );
};
