
import React, { useState, useEffect } from 'react';
import { Analytics } from "@vercel/analytics/react"
import { useQuery, useMutation } from 'convex/react';
import { api } from './convex/_generated/api';
import { clearSessionToken, getSessionToken, setSessionToken } from './utils/session';
import { OnboardingFlow } from './components/onboarding/OnboardingFlow';
import { AuthenticatedLayout } from './components/AuthenticatedLayout';
import { UserData, View } from './types';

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
  } : null;

  // Check for invitation token in URL
  const [inviteToken, setInviteToken] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('inviteToken');
    if (token) {
      setInviteToken(token);
    }
  }, []);

  return (
    <>
      <Analytics />
      {isAuthenticated && userData?.needsBusinessSetup ? (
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
          <OnboardingFlow
            onLogin={handleLogin}
            inviteToken={inviteToken}
          />
        )}
    </>
  );
};

export default App;
