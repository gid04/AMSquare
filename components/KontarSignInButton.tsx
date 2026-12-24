import React, { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { Loader2 } from 'lucide-react';
import { api } from '../convex/_generated/api';
import { useI18n } from '../utils/i18n';
import { KontarMark } from './KontarMark';

// Set before leaving for Kontar, so the callback (App.tsx) knows to sign in rather than connect a business.
export const KONTAR_INTENT_KEY = 'amsquare_kontar_intent';

// "Sign in with Kontar" / "Sign up with Kontar". Both use the same Kontar approval: an owner linked to the
// Kontar account is signed in, and someone new gets an AMSquare account built around their Kontar business.
// canStart runs first on the signup screen, where AMSquare's terms must be accepted before an account is made.
export const KontarSignInButton: React.FC<{ mode: 'signin' | 'signup'; canStart?: () => boolean }> = ({ mode, canStart }) => {
  const { t } = useI18n();
  const available = useQuery(api.kontar.signInAvailable, {});
  const startSignIn = useMutation(api.kontar.startSignIn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!available) return null;

  const go = async () => {
    setError('');
    if (canStart && !canStart()) return;
    setBusy(true);
    try {
      const { url } = await startSignIn({ signup: mode === 'signup' });
      try { sessionStorage.setItem(KONTAR_INTENT_KEY, 'signin'); } catch { /* private mode */ }
      window.location.assign(url);
    } catch (err: any) {
      setError(err?.message || t('Could not sign in with Kontar.'));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-wider text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />
        {t('or')}
        <span className="h-px flex-1 bg-slate-200" />
      </div>
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="w-full py-3.5 rounded-full border border-slate-300 flex items-center justify-center gap-3 font-bold text-slate-700 hover:bg-slate-50 transition-colors text-sm disabled:opacity-50"
      >
        {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <KontarMark className="w-4 h-5 text-slate-900" />}
        {mode === 'signin' ? t('Sign in with Kontar') : t('Sign up with Kontar')}
      </button>
      {error && <p className="text-sm font-medium text-red-600">{error}</p>}
    </div>
  );
};
