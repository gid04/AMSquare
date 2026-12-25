import React, { useState } from 'react';
import { useAction, useMutation, useQuery } from 'convex/react';
import { Activity, ChevronDown, Link2, Loader2, Lock, RefreshCw, Unlink } from 'lucide-react';
import { api } from '../convex/_generated/api';
import { getSessionToken } from '../utils/session';
import { translate, useI18n } from '../utils/i18n';
import { KontarMark } from './KontarMark';
import { StoreVisits, type StoreFunnel } from './StoreVisits';

export const FROM_KONTAR_KEY = 'amsquare_from_kontar';

const fmt = (n: unknown, currency?: string) => {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  return `${Math.round(v).toLocaleString()}${currency ? ` ${currency}` : ''}`;
};
const pct = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? `${Math.round(n * 10) / 10}%` : '-');
const ago = (ms: number | undefined, t: (k: string, v?: Record<string, string | number>) => string = (k, v) => translate('en', k, v)) => {
  if (!ms) return t('never');
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return t('just now');
  if (m < 60) return t('{n} min ago', { n: m });
  const h = Math.round(m / 60);
  return h < 24 ? t('{n} h ago', { n: h }) : t('{n} d ago', { n: Math.round(h / 24) });
};

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div>
    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
    <p className="text-lg font-bold text-slate-900 tracking-tight">{value}</p>
  </div>
);

const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%');

// One figure on the platform feed: a soft tile with a label, a value and an optional note.
const Tile: React.FC<{ label: string; value: React.ReactNode; note?: React.ReactNode; muted?: boolean }> = ({ label, value, note, muted }) => (
  <div className="rounded-xl bg-slate-50 border border-slate-100 px-4 py-3.5 min-w-0">
    <p className="text-[11px] font-medium text-slate-500 truncate">{label}</p>
    <div className={`mt-1 font-bold tracking-tight truncate ${muted ? 'text-sm text-slate-400 font-semibold py-1' : 'text-2xl text-slate-900'}`}>{value}</div>
    {note && <p className="mt-0.5 text-[11px] text-slate-400 truncate">{note}</p>}
  </div>
);

type Fx = { rates: Record<string, number>; to: string } | null;

// Converts an amount between currencies with USD-based rates; null when a rate is missing.
const convert = (amount: number, from: string, fx: Fx): number | null => {
  if (!fx) return null;
  if (from === fx.to) return amount;
  const a = fx.rates[from];
  const b = fx.rates[fx.to];
  return a > 0 && b > 0 ? (amount / a) * b : null;
};

// Sums amounts held in several currencies into the chosen one, or null if any can't be converted.
const total = (by: Record<string, number> | undefined, fx: Fx): number | null => {
  let sum = 0;
  for (const [c, v] of Object.entries(by ?? {})) {
    const x = convert(num(v), c, fx);
    if (x === null) return null;
    sum += x;
  }
  return sum;
};

const Code: React.FC<{ c: string }> = ({ c }) => <span className="text-sm font-semibold text-slate-400">{c}</span>;

// Amounts in the chosen currency, or one line per currency when rates are not available.
const Money: React.FC<{ by?: Record<string, number>; fx: Fx }> = ({ by, fx }) => {
  const sum = total(by, fx);
  if (sum !== null && fx) return <>{fmt(sum)} <Code c={fx.to} /></>;
  const entries = Object.entries(by ?? {})
    .map(([c, v]) => [c, num(v)] as const)
    .filter(([, v]) => v > 0)
    .sort((a, z) => z[1] - a[1]);
  if (!entries.length) return <>0</>;
  return (
    <span className="flex flex-col leading-tight">
      {entries.map(([c, v]) => (
        <span key={c} className="truncate">{fmt(v)} <Code c={c} /></span>
      ))}
    </span>
  );
};

const CURRENCY_KEY = 'amsquare_kontar_feed_currency';
const COMMON_CURRENCIES = ['XOF', 'XAF', 'NGN', 'GHS', 'KES', 'ZAR', 'MAD', 'USD', 'EUR', 'GBP'];

const PLAN_COLORS: Record<string, string> = { Free: '#a3b8a9', Basic: '#6b8f76', Pro: '#388849', Enterprise: '#1d4a2a' };

// Kontar's platform-wide figures, for Kontar's platform owner only.
const PlatformFeedCard: React.FC<{
  linked: boolean;
  feed: any;
  fetchedAt?: number;
  lastError?: string;
  busy: boolean;
  onToggle: () => void;
}> = ({ linked, feed, fetchedAt, lastError, busy, onToggle }) => {
  const { t } = useI18n();
  const m = feed?.merchants ?? {};
  const a = feed?.activity ?? {};
  const plans = feed?.plans ?? {};
  const support = feed?.support ?? {};
  const businesses = ['Free', 'Basic', 'Pro', 'Enterprise'].reduce((t, k) => t + num(plans[k]), 0);
  const rates: Record<string, number> | undefined = feed?.fx?.rates;
  const seen = Object.entries((feed?.activity?.gmv_30d ?? {}) as Record<string, number>).sort((a, z) => num(z[1]) - num(a[1])).map(([c]) => c);
  const choices = rates ? [...new Set([...seen, ...COMMON_CURRENCIES])].filter((c) => rates[c] > 0) : [];
  const [currency, setCurrency] = useState<string>(() => {
    try { return localStorage.getItem(CURRENCY_KEY) || ''; } catch { return ''; }
  });
  const to = choices.includes(currency) ? currency : choices[0] ?? '';
  const fx: Fx = rates && to ? { rates, to } : null;
  const pick = (c: string) => {
    setCurrency(c);
    try { localStorage.setItem(CURRENCY_KEY, c); } catch { /* private mode */ }
  };

  const top = (Array.isArray(feed?.top_merchants_30d) ? feed.top_merchants_30d : [])
    .map((t: any) => {
      const converted = convert(num(t.sales_30d), t.currency, fx);
      return { ...t, shown: converted ?? num(t.sales_30d), shownCurrency: converted === null ? t.currency : to };
    })
    .sort((a: any, z: any) => z.shown - a.shown)
    .slice(0, 5);
  const topMax = Math.max(1, ...top.map((t: any) => t.shown));

  return (
    <section className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 sm:px-5 py-4 border-b border-slate-100">
        <div className="w-10 h-10 rounded-xl bg-[#388849] text-white flex items-center justify-center shrink-0">
          <KontarMark className="w-3.5 h-5" />
        </div>
        <div className="flex-1 min-w-[12rem]">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-slate-900">{linked ? t('Kontar platform') : t('Link this business to the Kontar platform')}</h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
              <Lock className="w-3 h-3" /> {t('Only you')}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {linked
              ? `${t('Merchants, plans, sales and revenue across Kontar, refreshed hourly.')}${fetchedAt ? ` ${t('Updated {ago}.', { ago: ago(fetchedAt, t) })}` : ''}`
              : t('This business becomes Kontar in AMSquare: its overview shows Kontar\u2019s merchants, plans, sales and revenue, and Ralph can use them.')}
          </p>
        </div>
        {linked && choices.length > 0 && (
          <label className="relative" title={t('Show amounts in this currency')}>
            <span className="sr-only">{t('Currency')}</span>
            <select
              value={to}
              onChange={(e) => pick(e.target.value)}
              className="appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            >
              {choices.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
          </label>
        )}
        {linked ? (
          <button
            disabled={busy}
            onClick={onToggle}
            className="text-xs font-medium text-slate-400 hover:text-slate-700 px-2 py-1 rounded-lg hover:bg-slate-50 flex items-center gap-1.5"
            title={t('Unlink the platform feed from this business')}
          >
            <Unlink className="w-3.5 h-3.5" /> {t('Unlink')}
          </button>
        ) : (
          <button
            disabled={busy}
            onClick={onToggle}
            className="text-xs font-bold bg-black text-white px-4 py-2 rounded-lg hover:bg-slate-800 flex items-center gap-2"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />} {t('Link to this business')}
          </button>
        )}
      </header>

      {lastError && <p className="px-5 pt-3 text-xs text-red-600">{lastError}</p>}

      {linked && !feed && (
        <div className="px-5 py-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Fetching the first figures from Kontar
        </div>
      )}

      {feed && (
        <div className="p-5 space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Tile label={t('Merchants')} value={num(m.total).toLocaleString()} note={t('+{n} this week', { n: num(m.new_7d).toLocaleString() })} />
            <Tile label={t('Active this month')} value={num(m.active_30d).toLocaleString()} note={t('{share} of businesses', { share: share(num(m.active_30d), businesses) })} />
            <Tile label={t('Paid plans')} value={num(plans.paid).toLocaleString()} note={t('{share} of businesses', { share: share(num(plans.paid), businesses) })} />
            <Tile label={t('Open feedback')} value={num(support.feedback_open).toLocaleString()} note={t('{n} new this week', { n: num(support.feedback_7d) })} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Tile label={t('Merchant sales, 30 days')} value={<Money by={a.gmv_30d} fx={fx} />} note={fx && seen.some((c) => c !== to) ? t('Converted from {list} at today\u2019s rates', { list: seen.join(", ") }) : undefined} />
            <Tile label={t('Orders, 30 days')} value={num(a.orders_30d).toLocaleString()} note={num(a.orders_7d) === 1 ? t('1 order this week') : t('{n} orders this week', { n: num(a.orders_7d) })} />
            {feed.revenue ? (
              <Tile label={t('Kontar revenue, 30 days')} value={<Money by={feed.revenue.last_30d} fx={fx} />} />
            ) : (
              <Tile label={t('Kontar revenue, 30 days')} value={t('Not tracked yet')} note={t("Plan payments aren't recorded yet")} muted />
            )}
          </div>

          {businesses > 0 && (
            <div>
              <div className="flex items-baseline justify-between mb-2">
                <p className="text-xs font-semibold text-slate-700">{t('Plans')}</p>
                <p className="text-[11px] text-slate-400">{businesses === 1 ? t('1 business') : t('{n} businesses', { n: businesses })}</p>
              </div>
              <div className="flex h-2 rounded-full overflow-hidden bg-slate-100">
                {['Free', 'Basic', 'Pro', 'Enterprise'].map((k) => num(plans[k]) > 0 && (
                  <div key={k} style={{ width: `${(num(plans[k]) / businesses) * 100}%`, background: PLAN_COLORS[k] }} />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
                {['Free', 'Basic', 'Pro', 'Enterprise'].map((k) => (
                  <span key={k} className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="w-2 h-2 rounded-full" style={{ background: PLAN_COLORS[k] }} />
                    {k} <span className="font-semibold text-slate-700">{num(plans[k]).toLocaleString()}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">{t('Top merchants, last 30 days')}</p>
            {top.length === 0 ? (
              <p className="text-xs text-slate-400">{t('No sales recorded in the last 30 days.')}</p>
            ) : (
              <ol className="divide-y divide-slate-100">
                {top.map((tm: any, i: number) => (
                  <li key={tm.business_id} className="flex items-center gap-3 py-2.5">
                    <span className="w-6 h-6 rounded-lg bg-slate-100 text-[11px] font-bold text-slate-500 flex items-center justify-center shrink-0">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-semibold text-slate-800 truncate">{tm.name}</span>
                        <span className="text-sm font-bold text-slate-900 whitespace-nowrap">{fmt(tm.shown, tm.shownCurrency)}</span>
                      </div>
                      <div className="flex items-center gap-3 mt-1">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full rounded-full bg-[#388849]" style={{ width: `${Math.max(4, (tm.shown / topMax) * 100)}%` }} />
                        </div>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">{num(tm.orders_30d) === 1 ? t('1 order') : t('{n} orders', { n: num(tm.orders_30d) })}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

// Starts Connect with Kontar: the browser goes to Kontar's consent screen and comes back to App.tsx.
export function useConnectKontar() {
  const start = useMutation(api.kontar.startConnect);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const { url } = await start({ sessionToken: getSessionToken() });
      window.location.assign(url);
    } catch (err: any) {
      setError(err?.message || 'Could not reach Kontar.');
      setBusy(false);
    }
  };
  return { connect, busy, error };
}

// Shown on the dashboard: the Kontar link of the active business, Kontar's own analytics,
// and, for Kontar's platform owner only, Kontar's platform-wide figures.
export const KontarPanel: React.FC<{ businessName?: string }> = ({ businessName }) => {
  const { t } = useI18n();
  const sessionToken = getSessionToken();
  const status = useQuery(api.kontar.status, sessionToken ? { sessionToken } : 'skip');
  const syncNow = useMutation(api.kontar.syncNow);
  const disconnect = useAction(api.kontar.disconnect);
  const linkFeed = useMutation(api.kontar.linkPlatformFeed);
  const { connect, busy: connecting, error: connectError } = useConnectKontar();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!status) return null;
  const conn = status.connection;
  const fromKontar = (() => { try { return sessionStorage.getItem(FROM_KONTAR_KEY) === '1'; } catch { return false; } })();

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (err: any) { setError(err?.message || t('Something went wrong.')); } finally { setBusy(false); }
  };

  const month: any = (conn?.analytics as any)?.month;
  const feed: any = status.platformFeed?.data;

  return (
    <div className="space-y-4">
      {!conn && fromKontar && status.canConnect && (
        <div className="bg-white p-5 rounded-2xl border border-[#388849]/40 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1">
            <h3 className="text-sm font-bold text-slate-900">{t('Bring in your Kontar business')}</h3>
            <p className="text-xs text-slate-500 mt-1">{t('Connect your Kontar account and your sales, expenses, products, clients and analytics appear here, kept up to date.')}</p>
            {connectError && <p className="text-xs text-red-600 mt-2">{connectError}</p>}
          </div>
          <button onClick={connect} disabled={connecting} className="text-xs font-bold bg-black text-white px-4 py-2 rounded-lg hover:bg-slate-800 flex items-center gap-2 shrink-0">
            {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />} Connect Kontar
          </button>
        </div>
      )}

      {conn && (
        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm">
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {conn.status === 'active' ? t('Connected to Kontar') : t('Disconnected from Kontar')}
                {conn.plan && <span className="ml-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">{conn.plan}</span>}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {conn.status === 'active'
                  ? t('Sales, expenses, products and clients are managed in Kontar. Last synced {ago}.', { ago: ago(conn.lastSyncedAt, t) })
                  : t('Your data stays here, but it no longer updates.')}
                {conn.lastError && <span className="text-red-600"> {conn.lastError}</span>}
              </p>
            </div>
            <div className="flex gap-2">
              {conn.status === 'active' ? (
                <>
                  <button disabled={busy} onClick={() => run(() => syncNow({ sessionToken }))} className="text-xs font-bold border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-50 flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5" /> Sync now
                  </button>
                  {status.canConnect && (
                    <button disabled={busy} onClick={() => { if (window.confirm(t('Stop syncing this business from Kontar? The data already here stays.'))) run(() => disconnect({ sessionToken })); }} className="text-xs font-bold border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 text-slate-600">
                      <Unlink className="w-3.5 h-3.5" /> Disconnect
                    </button>
                  )}
                </>
              ) : status.canConnect && (
                <button disabled={connecting} onClick={connect} className="text-xs font-bold bg-black text-white px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" /> Reconnect
                </button>
              )}
            </div>
          </div>
          {month && (
            <div className="mt-4 pt-4 border-t border-slate-100">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-3">{t('Kontar analytics, last 30 days')}</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Stat label={t('Revenue')} value={fmt(month.totalRevenue, conn.currency)} />
                <Stat label={t('Profit')} value={fmt(month.profit, conn.currency)} />
                <Stat label={t('Gross margin')} value={pct(month.grossMarginPct)} />
                <Stat label={t('Health score')} value={month.coreHealthScore != null ? `${month.coreHealthScore}/100` : '-'} />
                <Stat label={t('Clients')} value={String(month.totalClients ?? status.clientCount)} />
                <Stat label={t('Retention')} value={pct(month.retentionRate)} />
                <Stat label={t('Growth vs last month')} value={pct(month.momGrowthPct)} />
                <Stat label={t('Top product')} value={month.topRevProduct?.name || '-'} />
              </div>
              {month.aiAllHeadline && <p className="text-xs text-slate-500 mt-3">{month.aiAllHeadline}</p>}
            </div>
          )}
          {conn.storefront && <StoreVisits data={conn.storefront as StoreFunnel} />}
        </div>
      )}

      {status.canLinkPlatformFeed && (status.platformFeedLinked || (!status.platformFeedElsewhere && /kontar|konta\b/i.test(businessName || ''))) && (
        <PlatformFeedCard
          linked={!!status.platformFeedLinked}
          feed={feed}
          fetchedAt={status.platformFeed?.fetchedAt}
          lastError={status.platformFeed?.lastError}
          busy={busy}
          onToggle={() => {
            if (status.platformFeedLinked && !window.confirm(t('Unlink the Kontar platform from this business?'))) return;
            run(() => linkFeed({ sessionToken, link: !status.platformFeedLinked }));
          }}
        />
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
};
