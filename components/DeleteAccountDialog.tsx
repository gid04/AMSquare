import React, { useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../convex/_generated/api';
import { clearSessionToken, getSessionToken } from '../utils/session';
import { useI18n } from '../utils/i18n';

interface DeleteAccountDialogProps {
    email: string;
    onClose: () => void;
}

// Settings > Delete account. Says exactly what goes, and asks the person to type their email address.
export const DeleteAccountDialog: React.FC<DeleteAccountDialogProps> = ({ email, onClose }) => {
    const { t } = useI18n();
    const summary = useQuery(api.auth.deletionSummary, { sessionToken: getSessionToken() });
    const deleteAccount = useMutation(api.auth.deleteAccount);
    const [typed, setTyped] = useState('');
    const [isDeleting, setIsDeleting] = useState(false);
    const [error, setError] = useState('');

    const matches = typed.trim().toLowerCase() === email.trim().toLowerCase() && email.length > 0;

    const handleDelete = async () => {
        if (!matches || isDeleting) return;
        setIsDeleting(true);
        setError('');
        try {
            await deleteAccount({ sessionToken: getSessionToken(), confirmEmail: typed.trim() });
            clearSessionToken();
            window.location.reload();
        } catch (err: any) {
            setError(String(err?.data || err?.message || err).replace(/[\s\S]*Uncaught Error: /, '').split('\n')[0] || t("Your account couldn't be deleted. Please try again."));
            setIsDeleting(false);
        }
    };

    const removed: string[] = [];
    if (summary?.kind === 'owner') {
        const names = summary.businesses.join(', ');
        removed.push(summary.businesses.length === 1
            ? t('Your business {names} and everything in it: transactions, invoices, products, clients and automations.', { names })
            : t('Your {count} businesses ({names}) and everything in them: transactions, invoices, products, clients and automations.', { count: String(summary.businesses.length), names }));
        if (summary.teamMembers > 0) removed.push(t('The accounts of your {count} team members.', { count: String(summary.teamMembers) }));
        removed.push(t('Your conversations with Ralph, your connected email and your login.'));
        if (summary.kontarConnected) removed.push(t('The link to Kontar. Your Kontar account and its data stay in Kontar.'));
    } else if (summary?.kind === 'staff') {
        removed.push(t('Your login and your conversations with Ralph.'));
    }

    return (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in" role="dialog" aria-modal="true" aria-labelledby="delete-account-title">
            <div className="bg-white rounded-2xl w-full max-w-md max-h-full overflow-y-auto shadow-2xl border border-slate-200">
                <div className="p-6">
                    <div className="flex justify-end -mt-2 -mr-2">
                        <button onClick={onClose} disabled={isDeleting} className="p-2 text-slate-400 hover:text-slate-700" aria-label={t('Cancel')}>
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                    <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4 text-red-500">
                        <AlertCircle className="w-6 h-6" />
                    </div>
                    <h3 id="delete-account-title" className="text-xl font-bold text-slate-900 text-center mb-2">{t('Delete your account?')}</h3>
                    <p className="text-sm text-slate-500 text-center mb-4">{t('This is permanent and cannot be undone.')}</p>

                    {summary === undefined ? (
                        <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>
                    ) : (
                        <div className="bg-red-50 border border-red-100 rounded-xl p-4 mb-4">
                            <p className="text-xs font-bold text-red-900 uppercase mb-2">{t('What will be deleted')}</p>
                            <ul className="space-y-1.5 list-disc pl-4 text-sm text-red-800">
                                {removed.map((line) => <li key={line}>{line}</li>)}
                            </ul>
                            {summary?.kind === 'staff' && summary.businessName && (
                                <p className="text-xs text-red-700 mt-3">{t('{business} and its records stay with its owner.', { business: summary.businessName })}</p>
                            )}
                        </div>
                    )}

                    <label htmlFor="delete-account-email" className="block text-xs font-bold text-slate-500 uppercase mb-2">
                        {t('Type your email address to confirm')}
                    </label>
                    <input
                        id="delete-account-email"
                        type="email"
                        autoComplete="off"
                        value={typed}
                        onChange={(e) => setTyped(e.target.value)}
                        placeholder={email}
                        className="w-full px-4 py-3 rounded-lg border border-slate-300 focus:border-red-500 focus:ring-2 focus:ring-red-200 outline-none transition-all font-medium text-sm"
                    />
                    {error && <p className="text-xs text-red-600 mt-2">{error}</p>}

                    <div className="flex gap-3 mt-6">
                        <button
                            onClick={onClose}
                            disabled={isDeleting}
                            className="flex-1 py-3 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 transition-colors"
                        >
                            {t('Cancel')}
                        </button>
                        <button
                            onClick={handleDelete}
                            disabled={!matches || isDeleting || summary === undefined}
                            className="flex-1 py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                        >
                            {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
                            {isDeleting ? t('Deleting...') : t('Delete account')}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
