import React, { useState } from 'react';
import { useI18n } from '../utils/i18n';

// Store link visits for a Kontar business, as Kontar counts them (api/_shared/storeAnalytics.js in
// Kontar): unique visitors per stage, conversion rate and drop-off, for the last 7, 30 or 365 days.

type Stage = { stage: string; visitors: number; ofVisitorsPct: number; dropOffPct: number | null };
type Period = { days: number; from: string; visitors: number; buyers: number; conversionPct: number; funnel: Stage[] };
export type StoreFunnel = {
  week?: Period;
  month?: Period;
  year?: Period;
  daily?: { day: string; visitors: number; buyers: number }[];
  since?: string | null;
};

const STAGE_LABELS: Record<string, string> = {
  visit: 'Opened the store',
  cart: 'Added to cart',
  checkout: 'Started checkout',
  payment: 'Chose how to pay',
  purchase: 'Bought',
};

const PERIODS: { key: 'week' | 'month' | 'year'; label: string }[] = [
  { key: 'week', label: '7 days' },
  { key: 'month', label: '30 days' },
  { key: 'year', label: '12 months' },
];

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const pctText = (v: unknown) => `${Math.round(n(v) * 10) / 10}%`;

export const StoreVisits: React.FC<{ data: StoreFunnel }> = ({ data }) => {
  const { t } = useI18n();
  const [periodKey, setPeriodKey] = useState<'week' | 'month' | 'year'>('month');
  const p = data[periodKey];
  if (!p) return null;
  const funnel = Array.isArray(p.funnel) ? p.funnel : [];
  const lost = funnel.slice(1).filter((s) => n(s.dropOffPct) > 0).sort((a, z) => n(z.dropOffPct) - n(a.dropOffPct))[0];
  const daily = Array.isArray(data.daily) ? data.daily : [];
  const dailyMax = Math.max(1, ...daily.map((d) => n(d.visitors)));

  return (
    <div className="mt-4 pt-4 border-t border-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t('Store link visits')}</p>
        <div className="flex gap-1">
          {PERIODS.map((x) => (
            <button
              key={x.key}
              onClick={() => setPeriodKey(x.key)}
              className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${periodKey === x.key ? 'bg-black text-white border-black' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}
            >
              {t(x.label)}
            </button>
          ))}
        </div>
      </div>

      {n(p.visitors) === 0 && n(p.buyers) === 0 ? (
        <p className="text-xs text-slate-500">{t('No visits to your store link in this period yet. Each time someone opens it, it is counted here.')}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t('Visitors')}</p>
              <p className="text-lg font-bold text-slate-900 tracking-tight">{n(p.visitors).toLocaleString()}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t('Buyers')}</p>
              <p className="text-lg font-bold text-slate-900 tracking-tight">{n(p.buyers).toLocaleString()}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t('Conversion rate')}</p>
              <p className="text-lg font-bold text-slate-900 tracking-tight">{pctText(p.conversionPct)}</p>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {funnel.map((s) => (
              <div key={s.stage}>
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="font-semibold text-slate-700 truncate">{t(STAGE_LABELS[s.stage] || s.stage)}</span>
                  <span className="shrink-0 text-slate-500">
                    <span className="font-bold text-slate-900">{n(s.visitors).toLocaleString()}</span>
                    {s.dropOffPct !== null && n(s.dropOffPct) > 0 && (
                      <span className="ml-2 text-slate-400">{t('{pct} stopped before this step', { pct: pctText(s.dropOffPct) })}</span>
                    )}
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full bg-[#388849]" style={{ width: `${n(s.visitors) > 0 ? Math.max(2, Math.min(100, n(s.ofVisitorsPct))) : 0}%` }} />
                </div>
              </div>
            ))}
          </div>

          {lost && (
            <p className="text-xs text-slate-500 mt-3">
              {t('Most people leave at "{stage}": {pct} of those who got to the step before did not continue.', { stage: t(STAGE_LABELS[lost.stage] || lost.stage), pct: pctText(lost.dropOffPct) })}
            </p>
          )}

          {daily.length > 0 && (
            <div className="mt-4">
              <p className="text-[11px] font-medium text-slate-500 mb-1.5">{t('Visitors per day, last 30 days')}</p>
              <div className="flex items-end gap-[2px] h-12" aria-hidden="true">
                {daily.map((d) => (
                  <div
                    key={d.day}
                    title={`${d.day}: ${n(d.visitors)}`}
                    className={`flex-1 rounded-sm ${n(d.visitors) > 0 ? 'bg-[#388849]' : 'bg-slate-100'}`}
                    style={{ height: `${n(d.visitors) > 0 ? Math.max(8, (n(d.visitors) / dailyMax) * 100) : 8}%` }}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
      <p className="text-[11px] text-slate-400 mt-3">{t('Counted by Kontar on your store link, one count per visitor per day. Your own visits are left out.')}</p>
    </div>
  );
};
