import React, { useState } from 'react';
import { useAction, useMutation, useQuery } from 'convex/react';
import { Link2, Loader2, RefreshCw, Unlink } from 'lucide-react';
import { api } from '../convex/_generated/api';
import { getSessionToken } from '../utils/session';

export const FROM_KONTAR_KEY = 'amsquare_from_kontar';

const fmt = (n: unknown, currency?: string) => {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  return `${Math.round(v).toLocaleString()}${currency ? ` ${currency}` : ''}`;
};
const pct = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? `${Math.round(n * 10) / 10}%` : '-');
const ago = (ms?: number) => {
  if (!ms) return 'never';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};
const sumCurrencies = (by?: Record<string, number>) =>
  by && Object.keys(by).length ? Object.entries(by).map(([c, v]) => fmt(v, c)).join(' · ') : '0';

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div>
    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
    <p className="text-lg font-bold text-slate-900 tracking-tight">{value}</p>
  </div>
);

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
export const KontarPanel: React.FC = () => {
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
    try { await fn(); } catch (err: any) { setError(err?.message || 'Something went wrong.'); } finally { setBusy(false); }
  };

  const month: any = (conn?.analytics as any)?.month;
  const feed: any = status.platformFeed?.data;

  return (
    <div className="space-y-4">
      {!conn && fromKontar && status.canConnect && (
        <div className="bg-white p-5 rounded-2xl border border-[#50C913]/40 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1">
            <h3 className="text-sm font-bold text-slate-900">Bring in your Kontar business</h3>
            <p className="text-xs text-slate-500 mt-1">Connect your Kontar account and your sales, expenses, products, clients and analytics appear here, kept up to date.</p>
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
                {conn.status === 'active' ? 'Connected to Kontar' : 'Disconnected from Kontar'}
                {conn.plan && <span className="ml-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">{conn.plan}</span>}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {conn.status === 'active'
                  ? `Sales, expenses, products and clients are managed in Kontar. Last synced ${ago(conn.lastSyncedAt)}.`
                  : 'Your data stays here, but it no longer updates.'}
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
                    <button disabled={busy} onClick={() => { if (window.confirm('Stop syncing this business from Kontar? The data already here stays.')) run(() => disconnect({ sessionToken })); }} className="text-xs font-bold border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 text-slate-600">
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
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-3">Kontar analytics, last 30 days</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Stat label="Revenue" value={fmt(month.totalRevenue, conn.currency)} />
                <Stat label="Profit" value={fmt(month.profit, conn.currency)} />
                <Stat label="Gross margin" value={pct(month.grossMarginPct)} />
                <Stat label="Health score" value={month.coreHealthScore != null ? `${month.coreHealthScore}/100` : '-'} />
                <Stat label="Clients" value={String(month.totalClients ?? status.clientCount)} />
                <Stat label="Retention" value={pct(month.retentionRate)} />
                <Stat label="Growth vs last month" value={pct(month.momGrowthPct)} />
                <Stat label="Top product" value={month.topRevProduct?.name || '-'} />
              </div>
              {month.aiAllHeadline && <p className="text-xs text-slate-500 mt-3">{month.aiAllHeadline}</p>}
            </div>
          )}
        </div>
      )}

      {status.canLinkPlatformFeed && (
        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm">
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Kontar platform feed</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {status.platformFeedLinked
                  ? `Kontar's platform-wide figures, refreshed hourly. Only you can see this.${status.platformFeed?.fetchedAt ? ` Updated ${ago(status.platformFeed.fetchedAt)}.` : ''}`
                  : 'Bring Kontar\u2019s platform-wide figures into this business. Only you can see this.'}
                {status.platformFeed?.lastError && <span className="text-red-600"> {status.platformFeed.lastError}</span>}
              </p>
            </div>
            <button disabled={busy} onClick={() => run(() => linkFeed({ sessionToken, link: !status.platformFeedLinked }))} className="text-xs font-bold border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-50">
              {status.platformFeedLinked ? 'Unlink' : 'Link to this business'}
            </button>
          </div>
          {feed && (
            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 md:grid-cols-4 gap-4">
              <Stat label="Merchants" value={String(feed.merchants?.total ?? 0)} />
              <Stat label="New (7 days)" value={String(feed.merchants?.new_7d ?? 0)} />
              <Stat label="Active (30 days)" value={String(feed.merchants?.active_30d ?? 0)} />
              <Stat label="Paid plans" value={String(feed.plans?.paid ?? 0)} />
              <Stat label="Merchant sales (30 days)" value={sumCurrencies(feed.activity?.gmv_30d)} />
              <Stat label="Orders (30 days)" value={String(feed.activity?.orders_30d ?? 0)} />
              <Stat label="Kontar revenue (30 days)" value={feed.revenue ? sumCurrencies(feed.revenue.last_30d) : 'Not recorded yet'} />
              <Stat label="Open feedback" value={String(feed.support?.feedback_open ?? 0)} />
              {Array.isArray(feed.top_merchants_30d) && feed.top_merchants_30d.length > 0 && (
                <div className="col-span-2 md:col-span-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Top merchants, last 30 days</p>
                  <ol className="text-xs text-slate-700 space-y-0.5">
                    {feed.top_merchants_30d.slice(0, 5).map((m: any) => (
                      <li key={m.business_id}>{m.name}: {fmt(m.sales_30d, m.currency)} from {m.orders_30d} orders</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
};
