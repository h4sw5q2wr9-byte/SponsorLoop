// Inloggen voor Beheer (/beheer): e-mail + wachtwoord via Firebase Authentication (REST, geen SDK).
// Alleen het eerste account dat zich aanmeldt, wordt beheerder (Firebase-regels: admins).
import { FIREBASE_API_KEY } from './firebase.js';
import { read, write } from './storage.js';

const STORE = 'sponsorloop_admin_auth';
const ID = 'https://identitytoolkit.googleapis.com/v1/accounts';
let session = null; // { idToken, refreshToken, uid, email, expiresAt }

const MESSAGES = {
  EMAIL_NOT_FOUND: 'E-mail of wachtwoord klopt niet.',
  INVALID_PASSWORD: 'E-mail of wachtwoord klopt niet.',
  INVALID_LOGIN_CREDENTIALS: 'E-mail of wachtwoord klopt niet.',
  INVALID_EMAIL: 'Dat e-mailadres klopt niet.',
  MISSING_PASSWORD: 'Vul je wachtwoord in.',
  EMAIL_EXISTS: 'Dit e-mailadres heeft al een account. Log in.',
  WEAK_PASSWORD: 'Kies een wachtwoord van minstens 8 tekens.',
  USER_DISABLED: 'Dit account staat uit.',
  OPERATION_NOT_ALLOWED: 'Inloggen met e-mail staat nog uit in Firebase (Authentication → Sign-in method → Email/Password).',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Te veel pogingen. Probeer het over een paar minuten opnieuw.',
};

async function post(url, body, form = false) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: form ? new URLSearchParams(body).toString() : JSON.stringify(body),
    });
  } catch {
    throw new Error(navigator.onLine === false ? 'Geen internet.' : 'Firebase is niet bereikbaar. Probeer het opnieuw.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = String((json.error && json.error.message) || '').split(' ')[0].split(':')[0];
    throw new Error(MESSAGES[code] || 'Dat lukte niet. Probeer het opnieuw.');
  }
  return json;
}

function save(s) {
  session = s;
  write(STORE, JSON.stringify({ refreshToken: s.refreshToken, uid: s.uid, email: s.email }));
  return s;
}
const fromLogin = (r) => ({ idToken: r.idToken, refreshToken: r.refreshToken, uid: r.localId, email: r.email, expiresAt: Date.now() + Number(r.expiresIn) * 1000 });

export async function signIn(email, password) {
  return save(fromLogin(await post(`${ID}:signInWithPassword?key=${FIREBASE_API_KEY}`, { email, password, returnSecureToken: true })));
}

export async function signUp(email, password) {
  if (String(password || '').length < 8) throw new Error(MESSAGES.WEAK_PASSWORD);
  return save(fromLogin(await post(`${ID}:signUp?key=${FIREBASE_API_KEY}`, { email, password, returnSecureToken: true })));
}

export async function sendReset(email) {
  await post(`${ID}:sendOobCode?key=${FIREBASE_API_KEY}`, { requestType: 'PASSWORD_RESET', email });
}

export function signOut() {
  session = null;
  write(STORE, null);
}

/** { token, uid, email } of null als je niet bent ingelogd. Ververst het token zelf. */
export async function getAdminAuth() {
  if (session && session.expiresAt - 60000 > Date.now()) return { token: session.idToken, uid: session.uid, email: session.email };
  const stored = (() => { try { return JSON.parse(read(STORE) || 'null'); } catch { return null; } })();
  if (!stored || !stored.refreshToken) return null;
  try {
    const r = await post(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE_API_KEY}`,
      { grant_type: 'refresh_token', refresh_token: stored.refreshToken }, true);
    const s = save({ idToken: r.id_token, refreshToken: r.refresh_token, uid: r.user_id, email: stored.email, expiresAt: Date.now() + Number(r.expires_in) * 1000 });
    return { token: s.idToken, uid: s.uid, email: s.email };
  } catch (e) {
    if (/internet|bereikbaar/.test(e.message)) throw e; // geen verbinding: ingelogd blijven
    signOut(); // sessie verlopen of account weg: opnieuw inloggen
    return null;
  }
}
