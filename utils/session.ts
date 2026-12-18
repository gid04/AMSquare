// The browser keeps only an opaque session token. The server works out who you are from it.
const SESSION_KEY = 'amsquare_session';
const LEGACY_EMAIL_KEY = 'amsquare_user_email';

export const getSessionToken = (): string => localStorage.getItem(SESSION_KEY) ?? '';

export const setSessionToken = (token: string) => {
  localStorage.setItem(SESSION_KEY, token);
  localStorage.removeItem(LEGACY_EMAIL_KEY);
};

export const clearSessionToken = () => {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(LEGACY_EMAIL_KEY);
};
