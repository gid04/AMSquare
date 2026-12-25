
import React, { useState, useEffect } from 'react';
import { UserData } from '../../types';
import { Settings, Image, Globe, Lock, Bell, ChevronRight, Check, Shield, Smartphone, Mail, CreditCard, ArrowLeft, DollarSign, Clock, ChevronDown, Link2, Code, Webhook, Key, Copy, Plus, Trash2, RefreshCw, CheckCircle2, XCircle, AlertCircle, Eye, EyeOff, X, Palette, User, Zap, Briefcase, MapPin, FileText, Building2, Wallet, Share2, ArrowRight } from 'lucide-react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { getSessionToken } from '../../utils/session';
import { LANGUAGES, langOf, rememberLang, useI18n } from '../../utils/i18n';
import { applyTheme } from '../../utils/theme';
import { CURRENCIES } from '../../convex/lib/currency';
import { BusinessSetup } from '../BusinessSetup';

interface SettingsViewProps {
    userData?: UserData;
    onUpdateUserData?: (updates: Partial<UserData>) => void;
    initialTab?: 'main' | 'business' | 'branding' | 'agent' | 'admin' | 'security' | 'connectors' | 'api';
    onCompleteRequirement?: (reqId: string) => void;
    onReturnToBusiness?: () => void;
    isInRequirementMode?: boolean;
    onAskAgent?: (query: string) => void;
    onBankDisconnect?: () => void;
}

const COLOR_SWATCHES = [
    '#388849', // Green (Default)
    '#3B82F6', // Blue
    '#F97316', // Orange
    '#8B5CF6', // Purple
    '#EC4899', // Pink
    '#EAB308', // Yellow
    '#14B8A6', // Teal
];



const PERSONALITIES = [
    'Professional', 'Relaxed', 'Cool', 'Strict', 'Friendly', 'Ghetto', 'Illiterate', 'Pirate', 'Shakespearean'
];

const CONTINENTS_AND_COUNTRIES = [
    '--- Continents ---', 'Africa', 'Antarctica', 'Asia', 'Europe', 'North America', 'Oceania', 'South America',
    '--- Countries ---',
    'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Argentina', 'Australia', 'Austria',
    'Belgium', 'Brazil', 'Canada', 'China', 'Egypt', 'France', 'Germany', 'India', 'Indonesia',
    'Italy', 'Japan', 'Mexico', 'Netherlands', 'Nigeria', 'Russia', 'Saudi Arabia', 'South Africa',
    'South Korea', 'Spain', 'Sweden', 'Switzerland', 'Turkey', 'United Arab Emirates', 'United Kingdom', 'United States'
];

// Mock database of legal ID requirements with FORMAT hints & Regex
const ID_SUGGESTIONS: Record<string, { label: string, value: string, format?: string, regex?: RegExp }[]> = {
    'United States': [
        { label: 'EIN', value: '', format: 'XX-XXXXXXX', regex: /^\d{2}-\d{7}$/ },
        { label: 'State Tax ID', value: '', format: '8-12 Digits', regex: /^\d{8,12}$/ },
        { label: 'NAICS Code', value: '', format: '6 Digits', regex: /^\d{6}$/ }
    ],
    'United Kingdom': [
        { label: 'CRN', value: '', format: '8 Characters', regex: /^[A-Z0-9]{8}$/i },
        { label: 'UTR', value: '', format: '10 Digits', regex: /^\d{5} ?\d{5}$/ },
        { label: 'VAT Number', value: '', format: 'GB 123 4567 89', regex: /^GB ?\d{3} ?\d{4} ?\d{2}$/i }
    ],
    'Canada': [
        { label: 'Business Number (BN)', value: '', format: '9 Digits', regex: /^\d{9}$/ },
        { label: 'GST/HST Account Number', value: '', format: '9 Digits RT 0001', regex: /^\d{9} ?RT ?\d{4}$/i }
    ],
    'Default': [
        { label: 'Tax Identification Number', value: '', regex: /^.{5,}$/ }, // Generic length check
        { label: 'Company Registration ID', value: '', regex: /^.{5,}$/ }
    ]
};

export const SettingsView: React.FC<SettingsViewProps> = ({
    userData,
    onUpdateUserData,
    initialTab = 'main',
    onCompleteRequirement,
    onReturnToBusiness,
    isInRequirementMode,
    onAskAgent,
    onBankDisconnect
}) => {
    const [activeTab, setActiveTab] = useState<'main' | 'business' | 'branding' | 'agent' | 'admin' | 'security' | 'connectors' | 'api'>(initialTab);
    const { t } = useI18n();
    const canEditBusiness = userData?.userType === 'main' || userData?.accessLevel === 'Admin';
    // Type and structure link businesses to each other, so only the account owner changes them.
    const canSetUpBusiness = userData?.userType === 'main' && !!userData?.activeBusinessId;

    // Local State
    const [primaryColor, setPrimaryColor] = useState('#388849');
    const [agentName, setAgentName] = useState(userData?.agentName || 'Ralph');
    const [agentPersonality, setAgentPersonality] = useState(userData?.agentPersonality || 'Professional');
    const [agentModel, setAgentModel] = useState(userData?.agentModel || 'Flash');
    const [billingAddress, setBillingAddress] = useState(userData?.billingAddress || '');
    const [primaryAddress, setPrimaryAddress] = useState(userData?.primaryAddress || '');
    const [opsRange, setOpsRange] = useState<string[]>(userData?.operationRange || []);
    const [newOpLocation, setNewOpLocation] = useState('');
    const [deleteConfirmation, setDeleteConfirmation] = useState<string | null>(null);

    // Legal Details
    const [legalDetails, setLegalDetails] = useState<{ label: string, value: string, format?: string, verified?: boolean }[]>([]);
    const [showSuccessNav, setShowSuccessNav] = useState(false);

    // Security State
    const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);

    // Integrations State
    const [bankConnected, setBankConnected] = useState(userData?.hasConnectedBank || false);
    const [isConnectingBank, setIsConnectingBank] = useState(false);

    // Auth & Delete
    const deleteAccount = useMutation(api.auth.deleteAccount);
    const [isDeleting, setIsDeleting] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

    const handleDeleteAccount = async () => {
        if (!userData?._id) return;
        setIsDeleting(true);
        try {
            await deleteAccount({ sessionToken: getSessionToken() });
            window.location.reload();
        } catch (error) {
            console.error("Failed to delete account:", error);
            setIsDeleting(false);
        }
    };

    // Effect to handle external navigation props
    useEffect(() => {
        if (initialTab && initialTab !== activeTab) {
            setActiveTab(initialTab);
        }
    }, [initialTab]);

    // Sync state on load
    useEffect(() => {
        if (userData) {
            setAgentName(userData.agentName || 'Ralph');
            setAgentPersonality(userData.agentPersonality || 'Professional');
            setAgentModel(userData.agentModel || 'Flash');
            setBillingAddress(userData.billingAddress || userData.location);
            setPrimaryAddress(userData.primaryAddress || userData.location);
            setOpsRange(userData.operationRange || []);
            setBankConnected(userData.hasConnectedBank || false);

            // Auto-populate legal details if empty
            if (!userData.legalDetails || userData.legalDetails.length === 0) {
                const country = userData.location.split(',')[0].trim();
                const suggestions = ID_SUGGESTIONS[country] || ID_SUGGESTIONS['Default'];
                setLegalDetails(suggestions);
            } else {
                // Merge with format hints if possible
                const country = userData.location.split(',')[0].trim();
                const defaults = ID_SUGGESTIONS[country] || ID_SUGGESTIONS['Default'];

                const merged = userData.legalDetails.map(d => {
                    const found = defaults.find(def => def.label === d.label);
                    return { ...d, format: found?.format };
                });
                setLegalDetails(merged);
            }

        }
    }, [userData]);

    const handleUpdate = (updates: Partial<UserData>) => {
        if (onUpdateUserData) {
            onUpdateUserData(updates);
        }
    };

    const handleThemeChange = (theme: 'light' | 'dark') => {
        applyTheme(theme);
        handleUpdate({ theme });
    };

    const handleColorChange = (color: string) => {
        setPrimaryColor(color);
        document.documentElement.style.setProperty('--primary-color', color);
        const hex = color.replace('#', '');
        const r = parseInt(hex.substring(0, 2), 16);
        const g = parseInt(hex.substring(2, 4), 16);
        const b = parseInt(hex.substring(4, 6), 16);
        document.documentElement.style.setProperty('--primary-rgb', `${r}, ${g}, ${b}`);
    };

    const handleAddOperation = () => {
        if (newOpLocation && !opsRange.includes(newOpLocation)) {
            const updated = [...opsRange, newOpLocation];
            setOpsRange(updated);
            handleUpdate({ operationRange: updated });
            setNewOpLocation('');
        }
    };

    const handleDeleteOperation = () => {
        if (deleteConfirmation) {
            const updated = opsRange.filter(loc => loc !== deleteConfirmation);
            setOpsRange(updated);
            handleUpdate({ operationRange: updated });
            setDeleteConfirmation(null);
        }
    };

    const handleLegalDetailChange = (index: number, field: 'label' | 'value', val: string) => {
        const updated = [...legalDetails];
        updated[index][field] = val;

        // Auto-Verify format
        if (field === 'value') {
            const country = userData?.location.split(',')[0].trim() || 'Default';
            const suggestions = ID_SUGGESTIONS[country] || ID_SUGGESTIONS['Default'];
            // Find regex
            const definition = suggestions.find(s => s.label === updated[index].label);

            if (definition?.regex) {
                updated[index].verified = definition.regex.test(val);
            } else {
                // Default verification if manual entry (just length check)
                updated[index].verified = val.length > 3;
            }
        }

        setLegalDetails(updated);
        handleUpdate({ legalDetails: updated });

        // Auto-complete requirement check
        const allVerified = updated.every(d => d.verified);
        if (allVerified && updated.length > 0 && onCompleteRequirement) {
            onCompleteRequirement('legal_ids');
            if (isInRequirementMode) {
                setShowSuccessNav(true);
            }
        }
    };

    const addLegalRow = () => {
        const updated = [...legalDetails, { label: '', value: '' }];
        setLegalDetails(updated);
        handleUpdate({ legalDetails: updated });
    };

    const removeLegalRow = (index: number) => {
        const updated = legalDetails.filter((_, i) => i !== index);
        setLegalDetails(updated);
        handleUpdate({ legalDetails: updated });
    };

    const handleBankConnect = () => {
        setIsConnectingBank(true);
        setTimeout(() => {
            setIsConnectingBank(false);
            setBankConnected(true);
            handleUpdate({ hasConnectedBank: true });
            if (isInRequirementMode && onCompleteRequirement) {
                onCompleteRequirement('bank_connect');
                if (isInRequirementMode) setShowSuccessNav(true);
            }
        }, 2000);
    };

    const handleDisconnect = () => {
        setBankConnected(false);
        // Call the parent handler to reset global transactions
        if (onBankDisconnect) {
            onBankDisconnect();
        } else {
            handleUpdate({ hasConnectedBank: false });
        }
    };

    // Save handler for Admin tab to trigger requirement completion manually if auto fails
    const handleSaveAdmin = () => {
        // Check if all fields are filled
        const allFilled = legalDetails.every(d => d.value.length > 0);
        if (allFilled && onCompleteRequirement) {
            onCompleteRequirement('legal_ids');
            if (isInRequirementMode) setShowSuccessNav(true);
        }
    };

    // Render methods
    const renderBrandingSettings = () => (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden animate-slide-left">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                <h2 className="text-base font-bold text-slate-900">{t('Branding & Appearance')}</h2>
                <p className="text-xs text-slate-500 mt-1">{t('Customize look, feel, and localization.')}</p>
            </div>
            <div className="p-6 space-y-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div>
                        <label className="block text-xs font-bold text-slate-700 mb-3 uppercase">{t('Theme')}</label>
                        <div className="flex gap-3 bg-slate-50 p-1.5 rounded-xl border border-slate-200 inline-flex">
                            <button
                                onClick={() => handleThemeChange('light')}
                                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${userData?.theme !== 'dark' ? 'bg-white shadow-sm text-black' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                {t('Bright Mode')}
                            </button>
                            <button
                                onClick={() => handleThemeChange('dark')}
                                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${userData?.theme === 'dark' ? 'bg-black shadow-sm text-white' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                {t('Dark Mode')}
                            </button>
                        </div>
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-700 mb-3 uppercase">{t('Language')}</label>
                        <div className="relative group">
                            <Globe className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <select
                                value={langOf(userData?.language) === 'fr' ? 'French' : 'English'}
                                onChange={(e) => { rememberLang(langOf(e.target.value)); handleUpdate({ language: e.target.value }); }}
                                className="w-full pl-11 pr-10 py-3 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-black appearance-none cursor-pointer shadow-sm transition-all"
                            >
                                {LANGUAGES.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
                            </select>
                            <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                    </div>
                    {canEditBusiness && (
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-3 uppercase">{t('Currency')}</label>
                            <div className="relative group">
                                <Wallet className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <select
                                    value={userData?.currency || 'USD'}
                                    onChange={(e) => handleUpdate({ currency: e.target.value })}
                                    disabled={!!userData?.kontarSource}
                                    className="w-full pl-11 pr-10 py-3 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-black appearance-none cursor-pointer shadow-sm transition-all disabled:cursor-not-allowed disabled:opacity-70"
                                >
                                    {(CURRENCIES.includes(userData?.currency || 'USD') ? CURRENCIES : [userData?.currency || 'USD', ...CURRENCIES]).map(c => <option key={c} value={c}>{c}</option>)}
                                </select>
                                <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                            </div>
                            <p className="text-[11px] text-slate-400 mt-2">
                                {userData?.kontarSource
                                    ? t('{business} uses the currency of its Kontar shop, so amounts match Kontar.', { business: userData?.businessName || '' })
                                    : t('Amounts for {business} are shown in this currency.', { business: userData?.businessName || '' })}
                            </p>
                        </div>
                    )}
                </div>
                <div className="h-px bg-slate-100"></div>
                <div>
                    <h3 className="flex items-center gap-2 font-bold text-slate-900 text-sm mb-4">
                        <Bell className="w-4 h-4 text-slate-500" /> Notification Preferences
                    </h3>
                    <div className="space-y-4">
                        {["Weekly Financial Digest", "New Invoice Generated", "Security Alerts"].map((item, i) => (
                            <div key={i} className="flex items-center justify-between">
                                <span className="text-sm text-slate-600 font-medium">{item}</span>
                                <label className="relative inline-flex items-center cursor-pointer">
                                    <input type="checkbox" className="sr-only peer" defaultChecked={true} />
                                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--primary-color)]"></div>
                                </label>
                            </div>
                        ))}
                    </div>
                </div>
                <div className="h-px bg-slate-100"></div>
                <div>
                    <label className="block text-xs font-bold text-slate-700 mb-3 uppercase">{t('Brand Accent Color')}</label>
                    <div className="flex gap-2 flex-wrap">
                        {COLOR_SWATCHES.map(color => (
                            <button
                                key={color}
                                onClick={() => handleColorChange(color)}
                                className={`w-8 h-8 rounded-full border-2 transition-all ${primaryColor === color ? 'border-black scale-110' : 'border-transparent hover:scale-105'}`}
                                style={{ backgroundColor: color }}
                            >
                                {primaryColor === color && <Check className="w-4 h-4 text-white mx-auto" />}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
            <div className="p-6 bg-slate-50 border-t border-slate-200 flex justify-end">
                <button onClick={() => setActiveTab('main')} className="text-sm font-bold text-slate-600 hover:text-black">{t('Back to Settings')}</button>
            </div>
        </div>
    );

    const renderAgentSettings = () => (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden animate-slide-left">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                <h2 className="text-base font-bold text-slate-900">{t('Agent Personalisation')}</h2>
                <p className="text-xs text-slate-500 mt-1">{t('Configure your AI CFO\'s identity and behavior.')}</p>
            </div>
            <div className="p-6 space-y-6">
                <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-500 uppercase">{t('Agent Name')}</label>
                    <input
                        type="text"
                        value={agentName}
                        onChange={(e) => { setAgentName(e.target.value); handleUpdate({ agentName: e.target.value }); }}
                        className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:border-black transition-all"
                    />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase">{t('Personality')}</label>
                        <div className="relative group">
                            <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <select
                                value={agentPersonality}
                                onChange={(e) => { setAgentPersonality(e.target.value); handleUpdate({ agentPersonality: e.target.value }); }}
                                className="w-full pl-11 pr-10 py-3 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-black appearance-none cursor-pointer"
                            >
                                {PERSONALITIES.map(p => <option key={p} value={p}>{p}</option>)}
                            </select>
                            <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase">{t('Model Intelligence')}</label>
                        <div className="relative group">
                            <Zap className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <select
                                value={agentModel}
                                onChange={(e) => { setAgentModel(e.target.value); handleUpdate({ agentModel: e.target.value }); }}
                                className="w-full pl-11 pr-10 py-3 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:border-black appearance-none cursor-pointer"
                            >
                                <option value="Flash">{t('Gemini Flash (Fastest)')}</option>
                                <option value="Pro">{t('Gemini Pro (Reasoning)')}</option>
                            </select>
                            <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                    </div>
                </div>
            </div>
            <div className="p-6 bg-slate-50 border-t border-slate-200 flex justify-end">
                <button onClick={() => setActiveTab('main')} className="text-sm font-bold text-slate-600 hover:text-black">{t('Back to Settings')}</button>
            </div>
        </div>
    );

    const renderAdminSettings = () => (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden animate-slide-left relative">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                <h2 className="text-base font-bold text-slate-900">{t('Administration')}</h2>
                <p className="text-xs text-slate-500 mt-1">{t('Billing details, legal identity, and operational jurisdictions.')}</p>
            </div>

            {/* Validation Banner if IDs are empty */}
            {legalDetails.some(d => !d.verified) && (
                <div className="bg-amber-50 p-4 border-b border-amber-100 flex items-center gap-3">
                    <AlertCircle className="w-5 h-5 text-amber-600" />
                    <p className="text-sm font-bold text-amber-700">{t('Please complete and verify your legal identities to unlock full features.')}</p>
                </div>
            )}

            <div className="p-6 space-y-8">
                <div className="grid grid-cols-1 gap-6">
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase">{t('Primary HQ Address')}</label>
                        <div className="relative">
                            <MapPin className="absolute left-4 top-3.5 w-4 h-4 text-slate-400" />
                            <input
                                type="text"
                                value={primaryAddress}
                                onChange={(e) => { setPrimaryAddress(e.target.value); handleUpdate({ primaryAddress: e.target.value }); }}
                                placeholder="123 Business St, City, Country"
                                className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:border-black transition-all"
                            />
                        </div>
                        <p className="text-[10px] text-slate-400 pl-1">{t('Appears on invoices and official reports.')}</p>
                    </div>
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase">{t('Billing Address')}</label>
                        <div className="relative">
                            <CreditCard className="absolute left-4 top-3.5 w-4 h-4 text-slate-400" />
                            <input
                                type="text"
                                value={billingAddress}
                                onChange={(e) => { setBillingAddress(e.target.value); handleUpdate({ billingAddress: e.target.value }); }}
                                placeholder={t('Same as HQ')}
                                className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:border-black transition-all"
                            />
                        </div>
                    </div>
                </div>

                <div className="h-px bg-slate-100"></div>

                {/* Legal Identity Section */}
                <div className="space-y-4">
                    <div className="flex justify-between items-center">
                        <label className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2">
                            Legal Identity & Compliance IDs <span className="text-red-500">*</span>
                        </label>
                        <button onClick={addLegalRow} className="text-xs text-[#388849] font-bold hover:underline flex items-center gap-1">
                            <Plus className="w-3 h-3" /> Add Field
                        </button>
                    </div>

                    {/* Auto-suggestion Info */}
                    {userData?.isFreshSignup && (
                        <div className="bg-blue-50 p-3 rounded-lg border border-blue-100 flex items-start gap-2 mb-2">
                            <Shield className="w-4 h-4 text-blue-600 mt-0.5" />
                            <p className="text-[11px] text-blue-700 leading-tight">
                                Based on your location ({userData.location.split(',')[0]}) and structure, we've pre-filled the required IDs. Please verify.
                            </p>
                        </div>
                    )}

                    <div className="space-y-4">
                        {legalDetails.map((detail, idx) => (
                            <div key={idx} className="flex gap-3">
                                <div className="w-1/3">
                                    <input
                                        type="text"
                                        placeholder={t('Label (e.g. VAT ID)')}
                                        value={detail.label}
                                        onChange={(e) => handleLegalDetailChange(idx, 'label', e.target.value)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:border-black disabled:opacity-50"
                                        disabled={detail.verified}
                                    />
                                </div>
                                <div className="flex-1 flex gap-2">
                                    <div className="relative flex-1 group">
                                        <input
                                            type="text"
                                            placeholder={detail.format || "Value (Required)"}
                                            value={detail.value}
                                            onChange={(e) => handleLegalDetailChange(idx, 'value', e.target.value)}
                                            className={`w-full pl-3 pr-10 py-2 rounded-lg border bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-black transition-all ${detail.verified ? 'border-[#388849] ring-1 ring-[#388849]/20 bg-green-50/10' :
                                                !detail.value ? 'border-slate-200' : 'border-slate-300'
                                                } disabled:opacity-70 disabled:cursor-not-allowed`}
                                            disabled={detail.verified}
                                        />
                                        {/* Verified Badge */}
                                        {detail.verified && (
                                            <div className="absolute right-9 top-1/2 -translate-y-1/2 text-[#388849]" title={t('Format Verified')}>
                                                <CheckCircle2 className="w-4 h-4" />
                                            </div>
                                        )}

                                        {/* Agent Trigger Icon */}
                                        <button
                                            onClick={() => onAskAgent && onAskAgent(`What is ${detail.label} in ${userData?.location?.split(',')[0]} and where can I find it?`)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-[#388849] hover:bg-[#388849]/10 rounded-md transition-all"
                                            title={t('Ask Agent about this ID')}
                                        >
                                            <Share2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                    {!detail.verified && (
                                        <button
                                            onClick={() => removeLegalRow(idx)}
                                            className="p-2 text-slate-400 hover:text-red-500"
                                        >
                                            <X className="w-4 h-4" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                    <p className="text-[10px] text-slate-400">{t('Required by local regulations for your business niche. Formats are auto-verified.')}</p>
                </div>

                <div className="h-px bg-slate-100"></div>

                <div className="space-y-4">
                    <div className="flex justify-between items-center">
                        <label className="text-xs font-bold text-slate-500 uppercase">{t('Operation Range')}</label>
                    </div>
                    <div className="flex gap-2">
                        <div className="relative flex-1">
                            <Globe className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <select
                                value={newOpLocation}
                                onChange={(e) => setNewOpLocation(e.target.value)}
                                className="w-full pl-11 pr-10 py-3 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:border-black appearance-none cursor-pointer"
                            >
                                <option value="">{t('Select a region...')}</option>
                                {CONTINENTS_AND_COUNTRIES.map((loc, i) => <option key={i} value={loc} disabled={loc.startsWith('---')}>{loc}</option>)}
                            </select>
                            <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                        <button
                            onClick={handleAddOperation}
                            disabled={!newOpLocation}
                            className="bg-black text-white px-4 rounded-xl font-bold text-sm hover:bg-slate-800 disabled:opacity-50"
                        >
                            {t('Add')}
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {opsRange.map((loc, i) => (
                            <div key={i} className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg">
                                <span className="text-sm font-medium text-slate-700">{loc}</span>
                                <button onClick={() => setDeleteConfirmation(loc)} className="text-slate-400 hover:text-red-500">
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className="h-px bg-slate-100"></div>

            {/* Danger Zone */}
            <div className="space-y-4 pt-2">
                <h3 className="text-xs font-bold text-red-500 uppercase flex items-center gap-2">
                    <AlertCircle className="w-3.5 h-3.5" /> Danger Zone
                </h3>
                <div className="bg-red-50 border border-red-100 rounded-xl p-4 flex items-center justify-between">
                    <div>
                        <h4 className="text-sm font-bold text-red-900">{t('Delete Account')}</h4>
                        <p className="text-xs text-red-700 mt-1">{t('Permanently delete your account and all associated data.')}</p>
                    </div>
                    <button
                        onClick={() => setShowDeleteConfirm(true)}
                        className="px-4 py-2 bg-white border border-red-200 text-red-600 font-bold text-xs rounded-lg hover:bg-red-600 hover:text-white transition-colors"
                    >
                        {t('Delete Account')}
                    </button>
                </div>
            </div>

            {/* Conditional footer buttons for Requirement Flow */}
            <div className="p-6 bg-slate-50 border-t border-slate-200 flex justify-end gap-3">
                {isInRequirementMode && onReturnToBusiness ? (
                    <>
                        <button
                            onClick={onReturnToBusiness}
                            className="px-5 py-2.5 bg-white border border-slate-300 text-slate-700 font-bold text-sm rounded-xl hover:bg-slate-50 transition-colors"
                        >
                            {t('Back to Dashboard')}
                        </button>
                        {!showSuccessNav && (
                            <button
                                onClick={handleSaveAdmin}
                                className="px-5 py-2.5 bg-[#388849] hover:bg-[#2f7440] text-white font-bold text-sm rounded-xl transition-all shadow-md active:scale-95"
                            >
                                {t('Save & Complete')}
                            </button>
                        )}
                    </>
                ) : (
                    <button onClick={() => setActiveTab('main')} className="text-sm font-bold text-slate-600 hover:text-black">{t('Back to Settings')}</button>
                )}
            </div>
            {
                deleteConfirmation && (
                    <div className="absolute inset-0 z-50 bg-white/90 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
                        <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl border border-slate-200 overflow-hidden text-center p-6">
                            <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4 text-red-500">
                                <AlertCircle className="w-6 h-6" />
                            </div>
                            <h3 className="text-lg font-bold text-slate-900 mb-2">{t('Remove Location?')}</h3>
                            <p className="text-sm text-slate-500 mb-6">
                                {t('Remove {place} from your operation range? This may affect tax compliance tracking.', { place: deleteConfirmation || '' })}
                            </p>
                            <div className="flex gap-3">
                                <button onClick={() => setDeleteConfirmation(null)} className="flex-1 py-2.5 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50">{t('Cancel')}</button>
                                <button onClick={handleDeleteOperation} className="flex-1 py-2.5 bg-red-500 text-white rounded-xl font-bold hover:bg-red-600">{t('Remove')}</button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Floating Return Button */}
            {
                showSuccessNav && isInRequirementMode && onReturnToBusiness && (
                    <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 animate-slide-up">
                        <button
                            onClick={onReturnToBusiness}
                            className="bg-black text-white px-6 py-3 rounded-full font-bold text-sm shadow-2xl shadow-black/30 hover:scale-105 transition-all flex items-center gap-2 group"
                        >
                            <CheckCircle2 className="w-4 h-4 text-[#388849]" />
                            {t('Identities Verified - Return to Business')}
                            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                        </button>
                    </div>
                )
            }

            {/* Delete Account Modal */}
            {showDeleteConfirm && (
                <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
                    <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden transform transition-all h-auto">
                        <div className="p-6">
                            <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4 text-red-500">
                                <AlertCircle className="w-6 h-6" />
                            </div>
                            <h3 className="text-xl font-bold text-slate-900 text-center mb-2">{t('Delete Account?')}</h3>
                            <p className="text-sm text-slate-500 text-center mb-6">
                                {t('This action is permanent and cannot be undone. All your data, including transactions, services, and team members, will be permanently erased.')}
                            </p>

                            <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 mb-6">
                                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">
                                    Type "{userData?.businessName} - {userData?.firstName}" to confirm
                                </label>
                                <input
                                    type="text"
                                    className="w-full px-4 py-3 rounded-lg border border-slate-300 focus:border-red-500 focus:ring-2 focus:ring-red-200 outline-none transition-all font-medium"
                                    placeholder={`${userData?.businessName} - ${userData?.firstName}`}
                                    id="delete-confirmation-input"
                                />
                            </div>

                            <div className="flex gap-3">
                                <button
                                    onClick={() => setShowDeleteConfirm(false)}
                                    className="flex-1 py-3 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 transition-colors"
                                >
                                    {t('Cancel')}
                                </button>
                                <button
                                    onClick={() => {
                                        const input = document.getElementById('delete-confirmation-input') as HTMLInputElement;
                                        if (input.value === `${userData?.businessName} - ${userData?.firstName}`) {
                                            handleDeleteAccount();
                                        } else {
                                            alert("Confirmation does not match.");
                                        }
                                    }}
                                    className="flex-1 py-3 bg-red-500 text-white rounded-xl font-bold hover:bg-red-600 transition-colors shadow-lg shadow-red-500/30"
                                >
                                    {isDeleting ? 'Deleting...' : 'Delete Permanently'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div >
    );

    const renderSecuritySettings = () => (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden animate-slide-left">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                <h2 className="text-base font-bold text-slate-900">{t('Security & Permissions')}</h2>
                <p className="text-xs text-slate-500 mt-1">{t('Manage authentication methods and active sessions.')}</p>
            </div>
            <div className="p-6 space-y-8">
                {/* 2FA Toggle */}
                <div className="flex items-center justify-between">
                    <div>
                        <h3 className="text-sm font-bold text-slate-900">{t('Two-Factor Authentication (2FA)')}</h3>
                        <p className="text-xs text-slate-500 mt-1">{t('Protect your account with an extra layer of security.')}</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" className="sr-only peer" checked={twoFactorEnabled} onChange={() => setTwoFactorEnabled(!twoFactorEnabled)} />
                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--primary-color)]"></div>
                    </label>
                </div>

                <div className="h-px bg-slate-100"></div>

                {/* Password Change */}
                <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-4">{t('Change Password')}</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">{t('Current Password')}</label>
                            <div className="relative">
                                <input type="password" placeholder="••••••••" className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:border-black" />
                                <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                            </div>
                        </div>
                        <div className="space-y-1">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">{t('New Password')}</label>
                            <div className="relative">
                                <input type="password" placeholder="••••••••" className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:border-black" />
                                <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                            </div>
                        </div>
                    </div>
                    <button className="mt-4 px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-lg hover:bg-black transition-colors">
                        {t('Update Password')}
                    </button>
                </div>

                <div className="h-px bg-slate-100"></div>

                {/* Sessions */}
                <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-4">{t('Active Sessions')}</h3>
                    <div className="space-y-3">
                        <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-100">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-white rounded-lg shadow-sm">
                                    <Globe className="w-4 h-4 text-slate-600" />
                                </div>
                                <div>
                                    <p className="text-xs font-bold text-slate-900">{t('Chrome on macOS')}</p>
                                    <p className="text-[10px] text-slate-500">{t('San Francisco, USA • Current Session')}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="w-2 h-2 bg-[#388849] rounded-full animate-pulse"></div>
                                <span className="text-[10px] font-bold text-[#388849]">{t('Active')}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div className="p-6 bg-slate-50 border-t border-slate-200 flex justify-end">
                <button onClick={() => setActiveTab('main')} className="text-sm font-bold text-slate-600 hover:text-black">{t('Back to Settings')}</button>
            </div>
        </div>
    );

    const renderIntegrationsSettings = () => (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden animate-slide-left relative">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                <h2 className="text-base font-bold text-slate-900">{t('Integrations')}</h2>
                <p className="text-xs text-slate-500 mt-1">{t('Connect your banking, payment, and accounting tools.')}</p>
            </div>
            <div className="p-6 space-y-8">
                {/* Banking Section */}
                <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                        <Building2 className="w-4 h-4" /> Banking & Treasury
                    </h3>

                    {bankConnected ? (
                        <div className="bg-[#388849]/5 border border-[#388849]/20 rounded-xl p-4 flex items-center justify-between animate-fade-in">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center border border-slate-100 shadow-sm">
                                    <Wallet className="w-5 h-5 text-[#388849]" />
                                </div>
                                <div>
                                    <p className="text-sm font-bold text-slate-900">{t('Chase Business Checking')}</p>
                                    <p className="text-xs text-slate-500">Connected ••4432</p>
                                </div>
                            </div>
                            <div className="text-right">
                                <p className="text-xs font-bold text-[#388849]">{t('Active')}</p>
                                <button onClick={handleDisconnect} className="text-[10px] text-red-500 hover:underline mt-1">{t('Disconnect')}</button>
                            </div>
                        </div>
                    ) : (
                        <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50/50">
                            <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center mx-auto mb-3 shadow-sm">
                                <Building2 className="w-6 h-6 text-slate-400" />
                            </div>
                            <h4 className="text-sm font-bold text-slate-900">{t('No bank account connected')}</h4>
                            <p className="text-xs text-slate-500 mt-1 mb-4 max-w-xs mx-auto">{t('Connect your primary business account to enable real-time cash flow tracking and automated treasury rules.')}</p>
                            <button
                                onClick={handleBankConnect}
                                disabled={isConnectingBank}
                                className="px-5 py-2.5 bg-black text-white font-bold text-xs rounded-xl hover:bg-slate-800 transition-all shadow-lg active:scale-95 disabled:opacity-70 flex items-center gap-2 mx-auto"
                            >
                                {isConnectingBank ? (
                                    <>
                                        <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Connecting via Plaid...
                                    </>
                                ) : (
                                    <>
                                        <Plus className="w-3.5 h-3.5" /> Connect via Plaid
                                    </>
                                )}
                            </button>
                        </div>
                    )}
                </div>

                <div className="h-px bg-slate-100"></div>

                {/* Payment Gateways */}
                <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                        <CreditCard className="w-4 h-4" /> Payment Gateways
                    </h3>
                    <div className="space-y-3">
                        <div className="flex items-center justify-between p-4 border border-slate-200 rounded-xl">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 bg-[#635BFF] rounded-lg flex items-center justify-center text-white font-bold text-[10px]">S</div>
                                <span className="text-sm font-bold text-slate-900">{t('Stripe')}</span>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input type="checkbox" className="sr-only peer" defaultChecked />
                                <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--primary-color)]"></div>
                            </label>
                        </div>
                        <div className="flex items-center justify-between p-4 border border-slate-200 rounded-xl">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 bg-[#003087] rounded-lg flex items-center justify-center text-white font-bold text-[10px]">P</div>
                                <span className="text-sm font-bold text-slate-900">{t('PayPal')}</span>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input type="checkbox" className="sr-only peer" />
                                <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--primary-color)]"></div>
                            </label>
                        </div>
                    </div>
                </div>

                <div className="h-px bg-slate-100"></div>

                {/* Accounting */}
                <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                        <FileText className="w-4 h-4" /> Accounting Software
                    </h3>
                    <div className="flex items-center justify-between p-4 border border-slate-200 rounded-xl opacity-60">
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 bg-[#2CA01C] rounded-lg flex items-center justify-center text-white font-bold text-[10px]">{t('QB')}</div>
                            <span className="text-sm font-bold text-slate-900">{t('QuickBooks Online')}</span>
                        </div>
                        <button className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-lg hover:bg-slate-200 transition-colors">{t('Connect')}</button>
                    </div>
                </div>
            </div>

            {/* Conditional footer buttons for Requirement Flow */}
            <div className="p-6 bg-slate-50 border-t border-slate-200 flex justify-end gap-3">
                {isInRequirementMode && onReturnToBusiness ? (
                    <>
                        <button
                            onClick={onReturnToBusiness}
                            className="px-5 py-2.5 bg-white border border-slate-300 text-slate-700 font-bold text-sm rounded-xl hover:bg-slate-50 transition-colors"
                        >
                            {t('Back to Dashboard')}
                        </button>
                        {!showSuccessNav && (
                            <button
                                onClick={handleSaveAdmin}
                                className="px-5 py-2.5 bg-[#388849] hover:bg-[#2f7440] text-white font-bold text-sm rounded-xl transition-all shadow-md active:scale-95"
                            >
                                {t('Save & Complete')}
                            </button>
                        )}
                    </>
                ) : (
                    <button onClick={() => setActiveTab('main')} className="text-sm font-bold text-slate-600 hover:text-black">{t('Back to Settings')}</button>
                )}
            </div>
        </div>
    );

    return (
        <div className="space-y-6 animate-fade-in w-full pb-10">
            <div className="flex items-center gap-4">
                {/* Override default back button if in Requirement Mode */}
                {isInRequirementMode && onReturnToBusiness ? (
                    <button onClick={onReturnToBusiness} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
                        <ArrowLeft className="w-5 h-5 text-slate-600" />
                    </button>
                ) : (
                    activeTab !== 'main' && (
                        <button onClick={() => setActiveTab('main')} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
                            <ArrowLeft className="w-5 h-5 text-slate-600" />
                        </button>
                    )
                )}
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{t('Settings')}</h1>
                    <p className="text-slate-500 text-sm mt-1">{t('Manage branding, agent, and administration.')}</p>
                </div>
            </div>

            {activeTab === 'main' && (
                <div className="space-y-3">
                    {canSetUpBusiness && (
                        <>
                            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">{t('Business')}</h3>
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-6">
                                <div onClick={() => setActiveTab('business')} className="p-5 flex items-center justify-between hover:bg-slate-50 cursor-pointer group transition-colors">
                                    <div className="flex items-center gap-4 min-w-0">
                                        <div className="p-2.5 bg-slate-100 text-slate-600 rounded-lg group-hover:bg-[var(--primary-color)]/10 group-hover:text-black transition-colors"><Building2 className="w-5 h-5" /></div>
                                        <div className="min-w-0">
                                            <h3 className="font-bold text-slate-900 text-sm">{t('Business setup')}</h3>
                                            <p className="text-xs text-slate-500 mt-0.5 truncate">{t('Type, structure and profile of {business}.', { business: userData?.businessName || '' })}</p>
                                        </div>
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-black transition-colors shrink-0" />
                                </div>
                            </div>
                        </>
                    )}

                    <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">{t('Branding & Appearance')}</h3>
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-6">
                        <div onClick={() => setActiveTab('branding')} className="p-5 flex items-center justify-between hover:bg-slate-50 cursor-pointer group transition-colors">
                            <div className="flex items-center gap-4">
                                <div className="p-2.5 bg-slate-100 text-slate-600 rounded-lg group-hover:bg-[var(--primary-color)]/10 group-hover:text-black transition-colors"><Palette className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-900 text-sm">{t('Themes & Language')}</h3>
                                    <p className="text-xs text-slate-500 mt-0.5">{t('Dark mode, regional formats, and notifications.')}</p>
                                </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-black transition-colors" />
                        </div>
                    </div>

                    <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">{t('Agent Personalisation')}</h3>
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-6">
                        <div onClick={() => setActiveTab('agent')} className="p-5 flex items-center justify-between hover:bg-slate-50 cursor-pointer group transition-colors">
                            <div className="flex items-center gap-4">
                                <div className="p-2.5 bg-slate-100 text-slate-600 rounded-lg group-hover:bg-[var(--primary-color)]/10 group-hover:text-black transition-colors"><User className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-900 text-sm">{t('Identity & Model')}</h3>
                                    <p className="text-xs text-slate-500 mt-0.5">{t('Customize Agent Name, Personality, and Intelligence.')}</p>
                                </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-black transition-colors" />
                        </div>
                    </div>

                    <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">{t('Administration')}</h3>
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-6">
                        <div onClick={() => setActiveTab('admin')} className="p-5 flex items-center justify-between hover:bg-slate-50 cursor-pointer group transition-colors border-b border-slate-100 relative">
                            <div className="flex items-center gap-4">
                                <div className="p-2.5 bg-slate-100 text-slate-600 rounded-lg group-hover:bg-[var(--primary-color)]/10 group-hover:text-black transition-colors"><Briefcase className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-900 text-sm">{t('Billing & Operations')}</h3>
                                    <p className="text-xs text-slate-500 mt-0.5">{t('Manage addresses, legal identity, and jurisdictions.')}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                {/* Visual cue for missing fields */}
                                {legalDetails.some(d => !d.verified) && (
                                    <AlertCircle className="w-4 h-4 text-amber-500" />
                                )}
                                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-black transition-colors" />
                            </div>
                        </div>
                        <div onClick={() => setActiveTab('security')} className="p-5 flex items-center justify-between hover:bg-slate-50 cursor-pointer group transition-colors border-b border-slate-100">
                            <div className="flex items-center gap-4">
                                <div className="p-2.5 bg-slate-100 text-slate-600 rounded-lg group-hover:bg-[var(--primary-color)]/10 group-hover:text-black transition-colors"><Lock className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-900 text-sm">{t('Security & Permissions')}</h3>
                                    <p className="text-xs text-slate-500 mt-0.5">2FA, Password management, and Sessions.</p>
                                </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-black transition-colors" />
                        </div>
                        <div onClick={() => setActiveTab('connectors')} className="p-5 flex items-center justify-between hover:bg-slate-50 cursor-pointer group transition-colors border-b border-slate-100">
                            <div className="flex items-center gap-4">
                                <div className="p-2.5 bg-slate-100 text-slate-600 rounded-lg group-hover:bg-[var(--primary-color)]/10 group-hover:text-black transition-colors"><Link2 className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="font-bold text-slate-900 text-sm">{t('Integrations')}</h3>
                                    <p className="text-xs text-slate-500 mt-0.5">{t('Payment rails and external services.')}</p>
                                </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-black transition-colors" />
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'business' && canSetUpBusiness && userData && (
                <BusinessSetup userData={userData} onUpdateUserData={onUpdateUserData} onBack={() => setActiveTab('main')} />
            )}
            {activeTab === 'branding' && renderBrandingSettings()}
            {activeTab === 'agent' && renderAgentSettings()}
            {activeTab === 'admin' && renderAdminSettings()}
            {activeTab === 'security' && renderSecuritySettings()}
            {activeTab === 'connectors' && renderIntegrationsSettings()}

            {/* Delete Account Confirmation Modal */}
            {showDeleteConfirm && (
                <div className="absolute inset-0 z-50 bg-white/90 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
                    <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl border border-slate-200 overflow-hidden text-center p-6">
                        <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4 text-red-500">
                            <Trash2 className="w-6 h-6" />
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 mb-2">{t('Delete your account?')}</h3>
                        <p className="text-sm text-slate-500 mb-6">
                            {t('This action cannot be undone. All your data, including transactions and invoices, will be permanently removed.')}
                        </p>
                        <div className="flex gap-3">
                            <button
                                onClick={() => setShowDeleteConfirm(false)}
                                className="flex-1 py-3 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50"
                                disabled={isDeleting}
                            >
                                {t('Cancel')}
                            </button>
                            <button
                                onClick={handleDeleteAccount}
                                className="flex-1 py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 disabled:opacity-70 flex items-center justify-center gap-2"
                                disabled={isDeleting}
                            >
                                {isDeleting ? 'Deleting...' : 'Yes, Delete'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
