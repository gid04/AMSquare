import React, { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { ArrowRight, Building2, Check, FileText, GitBranch, Handshake, Landmark, Loader2, Users } from 'lucide-react';
import { api } from '../../convex/_generated/api';
import { formatMoney } from '../../convex/lib/currency';
import { getSessionToken } from '../../utils/session';
import { useI18n } from '../../utils/i18n';
import { KontarMark } from '../KontarMark';

interface PortfolioViewProps {
  onOpenBusiness: () => void;
}

type Biz = {
  _id: string;
  name: string;
  kind: string;
  parentId?: string;
  location?: string;
  isActive: boolean;
  kontar: 'platform' | 'shop' | null;
  currency: string;
  revenueYtd: number;
  expensesYtd: number;
  revenue30: number;
  expenses30: number;
  transactions: number;
  lastActivity: string | null;
  openInvoices: number;
  staff: number;
  platform: null | { merchants: number; active30: number; orders30: number; gmv30: Record<string, number> };
};

type Fx = { rates: Record<string, number> } | null;

const KIND_ICON: Record<string, React.FC<{ className?: string }>> = {
  Holding: Landmark, Branch: GitBranch, Client: Handshake, Business: Building2,
};
const CHOICE_KEY = 'amsquare_portfolio_currency';

// Converts with USD-based rates; null when a rate is missing.
const convert = (amount: number, from: string, to: string, fx: Fx): number | null => {
  if (from === to) return amount;
  const a = fx?.rates[from];
  const b = fx?.rates[to];
  return a && b ? (amount / a) * b : null;
};

// Parents first, each followed by the businesses under it.
const ordered = (items: Biz[]): (Biz & { depth: number; parentName?: string })[] => {
  const ids = new Map(items.map((b) => [b._id, b]));
  const kids = new Map<string, Biz[]>();
  for (const b of items) {
    const key = b.parentId && ids.has(b.parentId) ? b.parentId : 'root';
    kids.set(key, [...(kids.get(key) ?? []), b]);
  }
  const out: (Biz & { depth: number; parentName?: string })[] = [];
  const walk = (key: string, depth: number) => {
    for (const b of (kids.get(key) ?? []).sort((x, y) => x.name.localeCompare(y.name))) {
      out.push({ ...b, depth, parentName: key === 'root' ? undefined : ids.get(key)?.name });
      walk(b._id, depth + 1);
    }
  };
  walk('root', 0);
  return out;
};

const Tile: React.FC<{ label: string; children: React.ReactNode; note?: string }> = ({ label, children, note }) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 min-w-0">
    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 leading-tight">{label}</p>
    <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 truncate">{children}</div>
    {note && <p className="mt-1 text-xs text-slate-400 leading-snug">{note}</p>}
  </div>
);

export const PortfolioView: React.FC<PortfolioViewProps> = ({ onOpenBusiness }) => {
  const { t, locale } = useI18n();
  const sessionToken = getSessionToken();
  const data = useQuery(api.portfolio.overview, sessionToken ? { sessionToken } : 'skip');
  const switchTo = useMutation(api.businesses.switchTo);
  const [opening, setOpening] = useState<string | null>(null);
  const [choice, setChoice] = useState<string>(() => {
    try { return localStorage.getItem(CHOICE_KEY) || ''; } catch { return ''; }
  });

  const businesses = (data?.businesses ?? []) as Biz[];
  const fx: Fx = (data?.fx as Fx) ?? null;
  const rows = useMemo(() => ordered(businesses), [businesses]);

  // Currencies in use, most used first.
  const used = useMemo(() => {
    const count = new Map<string, number>();
    for (const b of businesses) count.set(b.currency, (count.get(b.currency) ?? 0) + 1);
    return [...count.entries()].sort((a, z) => z[1] - a[1]).map(([c]) => c);
  }, [businesses]);
  const choices = fx ? [...new Set([...used, 'XOF', 'NGN', 'USD', 'EUR'])].filter((c) => fx.rates[c] > 0) : used;
  const to = choices.includes(choice) ? choice : used[0] ?? 'USD';

  // Sum one figure across businesses: in one currency when every amount converts, else per currency.
  const sum = (pick: (b: Biz) => number): { total: number | null; by: [string, number][] } => {
    const by = new Map<string, number>();
    let total: number | null = 0;
    for (const b of businesses) {
      const v = pick(b);
      by.set(b.currency, (by.get(b.currency) ?? 0) + v);
      const c = convert(v, b.currency, to, fx);
      total = total === null || c === null ? null : total + c;
    }
    return { total, by: [...by.entries()].filter(([, v]) => v !== 0) };
  };
  const show = (s: { total: number | null; by: [string, number][] }) => {
    if (s.total !== null) return (
      <>
        <span className="sm:hidden">{formatMoney(s.total, to, locale, { compact: true })}</span>
        <span className="hidden sm:inline">{formatMoney(s.total, to, locale)}</span>
      </>
    );
    return (
      <span className="flex flex-col text-lg leading-snug">
        {s.by.map(([c, v]) => <span key={c}>{formatMoney(v, c, locale)}</span>)}
      </span>
    );
  };

  const revenue = sum((b) => b.revenueYtd);
  const expenses = sum((b) => b.expensesYtd);
  const net = sum((b) => b.revenueYtd - b.expensesYtd);
  const activeCount = businesses.filter((b) => b.revenue30 + b.expenses30 > 0).length;
  const mixed = used.length > 1;

  const open = async (b: Biz) => {
    setOpening(b._id);
    try {
      if (!b.isActive) await switchTo({ sessionToken, businessId: b._id as any });
      onOpenBusiness();
    } catch (err) {
      console.error('Failed to open business:', err);
    } finally {
      setOpening(null);
    }
  };

  const pick = (c: string) => {
    setChoice(c);
    try { localStorage.setItem(CHOICE_KEY, c); } catch { /* private mode */ }
  };

  if (data === undefined) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400 text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> {t('Loading your businesses...')}
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">{t('All businesses')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('Every business you run, combined and side by side. Figures are for {year}.', { year: new Date().getFullYear() })}</p>
        </div>
        {choices.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-slate-500 shrink-0">
            {t('Show totals in')}
            <select
              value={to}
              onChange={(e) => pick(e.target.value)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:outline-none"
            >
              {choices.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Tile label={t('Combined revenue')} note={mixed && revenue.total !== null ? t('Converted at today\u2019s rates') : undefined}>{show(revenue)}</Tile>
        <Tile label={t('Combined expenses')}>{show(expenses)}</Tile>
        <Tile label={t('Combined net profit')}>{show(net)}</Tile>
        <Tile label={t('Businesses')} note={t('{n} active in the last 30 days', { n: activeCount })}>{businesses.length}</Tile>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {rows.map((b) => {
          const Icon = KIND_ICON[b.kind] ?? Building2;
          const profit = b.revenueYtd - b.expensesYtd;
          const gmv = b.platform ? Object.entries(b.platform.gmv30).reduce<number | null>((s, [c, v]) => {
            const x = convert(Number(v) || 0, c, b.currency, fx);
            return s === null || x === null ? null : s + x;
          }, 0) : null;
          return (
            <div key={b._id} className={`bg-white rounded-2xl border p-5 flex flex-col gap-4 min-w-0 ${b.isActive ? 'border-[#388849]/50' : 'border-slate-200'}`}>
              <div className="flex items-start gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${b.kontar ? 'bg-[#388849] text-white' : 'bg-slate-100 text-slate-600'}`}>
                  {b.kontar ? <KontarMark className="w-4 h-5" /> : <Icon className="w-5 h-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="font-bold text-slate-900 truncate">{b.name}</h2>
                    {b.isActive && <Check className="w-4 h-4 text-[#388849] shrink-0" aria-label={t('Open now')} />}
                  </div>
                  <p className="text-xs text-slate-500 truncate">
                    {b.kontar === 'platform' ? t('Linked to the Kontar platform') : b.kontar === 'shop' ? t('Synced from Kontar') : t(b.kind)}
                    {b.parentName ? ` \u00b7 ${t('under {name}', { name: b.parentName })}` : ''}
                    {` \u00b7 ${b.currency}`}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-sm">
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">{t('Revenue')}</p>
                  <p className="font-semibold text-slate-900 truncate">{formatMoney(b.revenueYtd, b.currency, locale, { compact: true })}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">{t('Expenses')}</p>
                  <p className="font-semibold text-slate-900 truncate">{formatMoney(b.expensesYtd, b.currency, locale, { compact: true })}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">{t('Net Profit')}</p>
                  <p className={`font-semibold truncate ${profit < 0 ? 'text-red-600' : 'text-slate-900'}`}>{formatMoney(profit, b.currency, locale, { compact: true })}</p>
                </div>
              </div>

              {b.platform && (
                <div className="rounded-xl bg-[#388849]/10 px-3 py-2.5 text-xs text-slate-700 grid grid-cols-3 gap-2">
                  <div className="min-w-0"><p className="text-slate-500 truncate">{t('Merchants')}</p><p className="font-semibold text-slate-900">{b.platform.merchants.toLocaleString(locale)}</p></div>
                  <div className="min-w-0"><p className="text-slate-500 truncate" title={t('Orders, 30 days')}>{t('Orders, 30 days')}</p><p className="font-semibold text-slate-900">{b.platform.orders30.toLocaleString(locale)}</p></div>
                  <div className="min-w-0"><p className="text-slate-500 truncate" title={t('Merchant sales, 30 days')}>{t('Merchant sales, 30 days')}</p><p className="font-semibold text-slate-900 truncate">{gmv === null ? '\u2014' : formatMoney(gmv, b.currency, locale, { compact: true })}</p></div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 mt-auto pt-1 text-xs text-slate-500">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="inline-flex items-center gap-1" title={t('Open invoices')}><FileText className="w-3.5 h-3.5" /> {b.openInvoices}</span>
                  <span className="inline-flex items-center gap-1" title={t('Staff')}><Users className="w-3.5 h-3.5" /> {b.staff}</span>
                  <span className="truncate">{b.transactions === 1 ? t('1 transaction') : t('{n} transactions', { n: b.transactions })}</span>
                </div>
                <button
                  onClick={() => open(b)}
                  disabled={opening !== null}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#388849] text-white px-3.5 py-1.5 text-xs font-semibold hover:bg-[#2f7440] disabled:opacity-60 shrink-0"
                >
                  {opening === b._id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  {t('Open')} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
