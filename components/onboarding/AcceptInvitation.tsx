import React, { useEffect, useState } from 'react';
import { AlertCircle, Building2, Eye, EyeOff, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { useI18n } from '../../utils/i18n';

interface AcceptInvitationProps {
    token: string;
    // Called with a new session once the member has set their passcode.
    onAccepted: (sessionToken: string) => void;
    // Leave the invitation page, for example to sign in instead.
    onDismiss: () => void;
}

const MIN_PASSCODE = 6;

// What each access level can do, shown so the person knows what they are joining as.
const ROLE_SUMMARY: Record<string, string> = {
    Admin: 'Full access: team, business details, invoices, finances and settings.',
    Manager: 'Manage the team, create invoices, see finances and use the agent.',
    Editor: 'Create invoices, see finances and use the agent.',
    Viewer: 'See the business and its finances.',
    Investor: 'See the business and its finances.',
};

export const AcceptInvitation: React.FC<AcceptInvitationProps> = ({ token, onAccepted, onDismiss }) => {
    const { t } = useI18n();
    const invite = useQuery(api.staff.validateInvitation, { token });
    const accept = useMutation(api.staff.completeStaffSignup);

    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [passcode, setPasscode] = useState('');
    const [confirm, setConfirm] = useState('');
    const [show, setShow] = useState(false);
    const [terms, setTerms] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [prefilled, setPrefilled] = useState(false);

    // The name the admin typed when they sent the invitation.
    useEffect(() => {
        if (invite?.valid && !prefilled) {
            setFirstName(invite.firstName);
            setLastName(invite.lastName);
            setPrefilled(true);
        }
    }, [invite, prefilled]);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        const next: Record<string, string> = {};
        if (!firstName.trim()) next.firstName = t('First name is required.');
        if (!lastName.trim()) next.lastName = t('Last name is required.');
        if (passcode.length < MIN_PASSCODE) next.passcode = t('Use at least {n} characters.', { n: MIN_PASSCODE });
        if (confirm !== passcode) next.confirm = t('The passcodes do not match.');
        if (!terms) next.terms = t('Terms must be accepted.');
        setErrors(next);
        if (Object.keys(next).length) return;

        setBusy(true);
        try {
            const r = await accept({ token, firstName: firstName.trim(), lastName: lastName.trim(), passcode });
            if (!r.ok) {
                setError(t(r.error));
                setBusy(false);
                return;
            }
            onAccepted(r.sessionToken);
        } catch {
            setError(t('Something went wrong. Please try again.'));
            setBusy(false);
        }
    };

    return (
        <div className="min-h-[100dvh] w-full bg-black p-3 sm:p-5 font-sans flex">
            <div className="w-full bg-white rounded-[20px] flex flex-col items-center overflow-y-auto shadow-2xl px-5 py-8 sm:p-12">
                <div className="w-full max-w-md my-auto space-y-8 animate-fade-in">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 border-[3px] border-[#388849] rounded-xl flex items-center justify-center rotate-45">
                            <div className="w-5 h-5 bg-[#388849] rounded-sm"></div>
                        </div>
                        <span className="ml-2 font-bold text-slate-900 tracking-widest">{t('AMSQUARE')}</span>
                    </div>

                    {invite === undefined && (
                        <div className="flex items-center gap-2 text-slate-500 text-sm">
                            <Loader2 className="w-4 h-4 animate-spin" /> {t('Checking your invitation…')}
                        </div>
                    )}

                    {invite && !invite.valid && (
                        <div className="space-y-6">
                            <h1 className="text-3xl font-bold text-slate-900">
                                {invite.reason === 'expired' ? t('This invitation has expired.') : t('This invitation link is no longer valid.')}
                            </h1>
                            <p className="text-slate-500">
                                {t('It may have been used already, or a newer invitation was sent. Ask your admin to send a new one, or sign in if you already joined.')}
                            </p>
                            <button onClick={onDismiss} className="w-full py-4 rounded-xl bg-black text-white font-bold hover:bg-slate-900 transition-colors">
                                {t('Go to sign in')}
                            </button>
                        </div>
                    )}

                    {invite?.valid && (
                        <form onSubmit={submit} className="space-y-7" noValidate>
                            <div className="space-y-3">
                                <h1 className="text-3xl sm:text-4xl font-bold text-slate-900">{t('Join {business}', { business: invite.businessName || t('your team') })}</h1>
                                <p className="text-slate-500">
                                    {t('{name} invited you to AMSquare. Confirm your details and choose a passcode to finish.', { name: invite.inviterName })}
                                </p>
                            </div>

                            <div className="rounded-2xl border border-[#388849]/25 bg-[#388849]/5 p-4 flex gap-3">
                                <div className="w-10 h-10 shrink-0 rounded-xl bg-[#388849] text-white flex items-center justify-center">
                                    <Building2 className="w-5 h-5" />
                                </div>
                                <div className="min-w-0">
                                    <p className="font-bold text-slate-900 truncate">{invite.businessName}</p>
                                    <p className="text-sm text-slate-600">
                                        <ShieldCheck className="inline w-4 h-4 -mt-0.5 mr-1 text-[#388849]" />
                                        {t(invite.role)} · {t(ROLE_SUMMARY[invite.role] ?? ROLE_SUMMARY.Viewer)}
                                    </p>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                                <Field label={t('First name')} value={firstName} onChange={setFirstName} error={errors.firstName} autoComplete="given-name" />
                                <Field label={t('Last name')} value={lastName} onChange={setLastName} error={errors.lastName} autoComplete="family-name" />
                            </div>

                            <div className="relative">
                                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                                <input
                                    value={invite.email} readOnly type="email" autoComplete="username"
                                    className="w-full pl-12 pr-4 py-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-600"
                                />
                                <label className="absolute -top-2.5 left-4 bg-white px-1 text-xs font-bold text-black">{t('Email')}</label>
                            </div>

                            <div className="relative">
                                <Field
                                    label={t('Passcode')} value={passcode} onChange={setPasscode} error={errors.passcode}
                                    type={show ? 'text' : 'password'} autoComplete="new-password"
                                    placeholder={t('At least {n} characters', { n: MIN_PASSCODE })}
                                />
                                <button
                                    type="button" onClick={() => setShow(!show)}
                                    aria-label={show ? t('Hide passcode') : t('Show passcode')}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-black"
                                >
                                    {show ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                                </button>
                            </div>
                            <Field
                                label={t('Confirm passcode')} value={confirm} onChange={setConfirm} error={errors.confirm}
                                type={show ? 'text' : 'password'} autoComplete="new-password"
                            />

                            <label className={`flex items-start gap-3 text-xs font-medium leading-relaxed cursor-pointer ${errors.terms ? 'text-red-500' : 'text-slate-600'}`}>
                                <input
                                    type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)}
                                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#388849] cursor-pointer"
                                />
                                <span>{t("I've read and I agree to the")} <span className="text-[#388849]">{t('terms')}</span> {t('and')} <span className="text-[#388849]">{t('policies')}</span> {t('related to AMSquare Enterprise')}</span>
                            </label>

                            {error && (
                                <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-100 text-red-600 text-sm font-medium flex gap-2">
                                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
                                </div>
                            )}

                            <button
                                type="submit" disabled={busy}
                                className="w-full py-4 rounded-xl bg-black text-white font-bold hover:bg-slate-900 transition-colors shadow-lg shadow-black/20 disabled:opacity-60 flex items-center justify-center gap-2"
                            >
                                {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : t('Join the team')}
                            </button>
                            <p className="text-center text-xs text-slate-400">
                                {t('Next time, sign in with your email and this passcode, or with a code we email you.')}
                            </p>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};

const Field = ({ label, value, onChange, error, type = 'text', autoComplete, placeholder }: {
    label: string; value: string; onChange: (v: string) => void; error?: string;
    type?: string; autoComplete?: string; placeholder?: string;
}) => (
    <div className="relative">
        <input
            type={type} value={value} placeholder={placeholder} autoComplete={autoComplete}
            onChange={(e) => onChange(e.target.value)}
            className={`w-full px-4 py-4 rounded-xl border text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-black focus:ring-1 focus:ring-black transition-all bg-transparent ${error ? 'border-red-500 bg-red-50/30' : 'border-slate-300'}`}
        />
        <label className={`absolute -top-2.5 left-4 bg-white px-1 text-xs font-bold pointer-events-none ${error ? 'text-red-500' : 'text-black'}`}>{label}</label>
        {error && <span className="absolute -bottom-5 left-1 text-[10px] font-bold text-red-500">{error}</span>}
    </div>
);
