
import React, { useState, useEffect } from 'react';
import { Analytics } from "@vercel/analytics/react"
import { useQuery, useMutation, useAction } from 'convex/react';
import { api } from './convex/_generated/api';
import { clearSessionToken, getSessionToken, setSessionToken } from './utils/session';
import { OnboardingFlow } from './components/onboarding/OnboardingFlow';
import { AcceptInvitation } from './components/onboarding/AcceptInvitation';
import { AuthenticatedLayout } from './components/AuthenticatedLayout';
import { UserData, View } from './types';
import { FROM_KONTAR_KEY } from './components/KontarPanel';
import { KONTAR_INTENT_KEY } from './components/KontarSignInButton';
import { I18nProvider, deviceLang, langOf, rememberLang, translate } from './utils/i18n';
import { applyTheme } from './utils/theme';

const KONTAR_CALLBACK_KEY = 'amsquare_kontar_callback';

const App: React.FC = () => {
  // The session token is the only thing the browser keeps. The server resolves who you are from it.
  const [sessionToken, setSessionTokenState] = useState<string>(() => getSessionToken());
  const isAuthenticated = !!sessionToken;

  const userData = useQuery(
    api.auth.me,
    sessionToken ? { sessionToken } : 'skip'
  );

  const updateUser = useMutation(api.auth.updateUser);
  const signOut = useMutation(api.auth.signOut);

  // Drop the old email-only "session" from before server sessions existed.
  useEffect(() => {
    localStorage.removeItem('amsquare_user_email');
  }, []);

  const [justSignedUp, setJustSignedUp] = useState(false);

  // Theme and language follow the account once it's loaded, and this device before sign-in.
  const accountTheme = userData && userData.needsBusinessSetup === false ? userData.theme : undefined;
  useEffect(() => {
    if (accountTheme === 'dark' || accountTheme === 'light') applyTheme(accountTheme);
  }, [accountTheme]);
  const [preLoginLang] = useState(deviceLang);
  const lang = userData?.language ? langOf(userData.language) : preLoginLang;
  useEffect(() => { rememberLang(lang); }, [lang]);

  const handleLogin = (token: string, firstLogin = false) => {
    setSessionToken(token);
    setSessionTokenState(token);
    setJustSignedUp(firstLogin);
  };

  const handleLogout = () => {
    const token = sessionToken;
    clearSessionToken();
    setSessionTokenState('');
    if (token) signOut({ sessionToken: token }).catch(() => {});
  };

  // The server returns null when the session has expired or was revoked.
  useEffect(() => {
    if (sessionToken && userData === null) {
      clearSessionToken();
      setSessionTokenState('');
    }
  }, [sessionToken, userData]);

  // Accounts created before one login could hold several businesses get their first
  // business record the first time they open the app.
  const ensureDefaultBusiness = useMutation(api.businesses.ensureDefault);
  const [setupError, setSetupError] = useState('');
  useEffect(() => {
    if (sessionToken && userData?.needsBusinessSetup) {
      ensureDefaultBusiness({ sessionToken }).catch((err) => setSetupError(err.message || 'Could not load your business.'));
    }
  }, [sessionToken, userData?.needsBusinessSetup]);

  const handleUpdateUserData = async (updates: Partial<UserData>) => {
    if (sessionToken) {
      await updateUser({
        sessionToken,
        updates,
      });
    }
  };

  // Convert Convex user data to UserData type
  const convertedUserData: UserData | null = userData ? {
    firstName: userData.firstName || '',
    lastName: userData.lastName || '',
    email: userData.email,
    businessName: userData.businessName || '',
    niche: userData.niche || '',
    location: userData.location || '',
    legalStructure: userData.legalStructure || '',
    operationRange: userData.operationRange || [],
    size: userData.size || '',
    isFreshSignup: userData.isFreshSignup || false,
    hasConnectedBank: userData.hasConnectedBank,
    completedRequirements: userData.completedRequirements,
    theme: userData.theme as "light" | "dark" | undefined,
    language: userData.language,
    agentName: userData.agentName,
    agentPersonality: userData.agentPersonality,
    agentModel: userData.agentModel,
    billingAddress: userData.billingAddress,
    primaryAddress: userData.primaryAddress,
    staffResidencies: userData.staffResidencies,
    seenGuides: userData.seenGuides,
    funding: userData.funding,
    userType: userData.userType,
    accessLevel: userData.accessLevel as any,
    mainUserId: userData.mainUserId as any,
    _id: userData._id as any,
    activeBusinessId: userData.needsBusinessSetup ? undefined : userData.activeBusinessId,
    currency: userData.needsBusinessSetup === false ? userData.currency : undefined,
    kontarPlatformFeed: userData.needsBusinessSetup === false ? userData.kontarPlatformFeed : false,
    kontarSource: userData.needsBusinessSetup === false ? userData.kontarSource : false,
  } : null;

  // An emailed invitation opens the app with ?inviteToken=... and shows the invitation page first.
  const [inviteToken, setInviteToken] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('inviteToken')
  );
  const closeInvitation = () => {
    setInviteToken(null);
    const params = new URLSearchParams(window.location.search);
    params.delete('inviteToken');
    const qs = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
  };

  // Connect with Kontar. "?from=kontar" comes from Kontar's Enterprise upgrade; "?kontar=callback"
  // is Kontar sending the user back after they approved. The callback is kept until a session exists.
  // When the approval came from "Sign in with Kontar" (the login and signup screens), the callback
  // signs the person in instead, or asks for an emailed code when their email already has an account.
  const finishKontar = useAction(api.kontar.finishConnect);
  const finishKontarSignIn = useAction(api.kontar.finishSignIn);
  const [kontarMessage, setKontarMessage] = useState('');
  const [kontarLink, setKontarLink] = useState<{ email: string; linkToken: string } | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('from') === 'kontar') {
      try { sessionStorage.setItem(FROM_KONTAR_KEY, '1'); } catch { /* private mode */ }
    }
    let signingIn = false;
    try { signingIn = sessionStorage.getItem(KONTAR_INTENT_KEY) === 'signin'; } catch { /* private mode */ }
    if (params.get('kontar') === 'callback' && params.get('code') && params.get('state') && signingIn) {
      try { sessionStorage.removeItem(KONTAR_INTENT_KEY); } catch { /* private mode */ }
      setKontarMessage(translate(preLoginLang, 'Signing you in with Kontar…'));
      finishKontarSignIn({ code: params.get('code')!, state: params.get('state')! })
        .then((r) => {
          if (r.status === 'signedIn') {
            setKontarMessage('');
            handleLogin(r.sessionToken, r.firstLogin);
          } else {
            setKontarMessage('');
            setKontarLink({ email: r.email, linkToken: r.linkToken });
          }
        })
        .catch((err) => setKontarMessage(err?.message || translate(preLoginLang, 'Could not sign in with Kontar.')));
    } else if (params.get('kontar') === 'callback' && params.get('code') && params.get('state')) {
      try { sessionStorage.setItem(KONTAR_CALLBACK_KEY, JSON.stringify({ code: params.get('code'), state: params.get('state') })); } catch { /* private mode */ }
    }
    if (params.has('from') || params.has('kontar')) {
      ['from', 'kontar', 'code', 'state', 'error'].forEach((k) => params.delete(k));
      const qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
    }
  }, []);
  useEffect(() => {
    if (!sessionToken || !userData || userData.needsBusinessSetup) return;
    let pending: { code: string; state: string } | null = null;
    try { pending = JSON.parse(sessionStorage.getItem(KONTAR_CALLBACK_KEY) || 'null'); } catch { pending = null; }
    if (!pending) return;
    try { sessionStorage.removeItem(KONTAR_CALLBACK_KEY); } catch { /* private mode */ }
    setKontarMessage('Connecting your Kontar business…');
    finishKontar({ sessionToken, code: pending.code, state: pending.state })
      .then((r) => {
        try { sessionStorage.removeItem(FROM_KONTAR_KEY); } catch { /* private mode */ }
        setKontarMessage(`${r.name || 'Your Kontar business'} is connected.`);
        setTimeout(() => setKontarMessage(''), 5000);
      })
      .catch((err) => setKontarMessage(err?.message || 'Could not connect Kontar.'));
  }, [sessionToken, !!userData, userData?.needsBusinessSetup]);

  return (
    <I18nProvider lang={lang}>
      <Analytics />
      {kontarMessage && (
        <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] bg-black text-white text-sm px-4 py-2.5 rounded-xl shadow-xl" onClick={() => setKontarMessage('')}>
          {kontarMessage}
        </div>
      )}
      {inviteToken ? (
        <AcceptInvitation
          token={inviteToken}
          onAccepted={(token) => { closeInvitation(); handleLogin(token); }}
          onDismiss={closeInvitation}
        />
      ) : isAuthenticated && userData?.needsBusinessSetup ? (
        <div className="flex h-screen items-center justify-center text-sm text-slate-500">
          {setupError || 'Loading your business…'}
        </div>
      ) : isAuthenticated && convertedUserData && !convertedUserData.isFreshSignup ? <AuthenticatedLayout
        key={`${convertedUserData.activeBusinessId ?? 'none'}-${justSignedUp ? 'fresh-signup' : 'standard-session'}`}
        userData={convertedUserData}
        onLogout={handleLogout}
        onUpdateUserData={handleUpdateUserData}
        initialView={justSignedUp || convertedUserData.isFreshSignup ? View.BUSINESS : View.DASHBOARD}
      />
        : (
          <OnboardingFlow onLogin={handleLogin} kontarLink={kontarLink} />
        )}
    </I18nProvider>
  );
};

export default App;
