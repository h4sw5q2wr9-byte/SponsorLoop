// Codes uit Beheer: de stand veilig in Firebase, en een vaste code voor de embed.
//
// - In Beheer (/beheer, alleen voor de beheerder) maak je een code aan. Elke code bestaat maar één keer.
// - In de tracker vul je die code in (Live Sync → Code invullen) om mee te doen. Aanmaken kan daar niet.
// - In Firebase staat alles onder events/<sleutel>; de sleutel is een hash van de code. Wie de code niet kent,
//   kan het niet vinden (alleen de beheerder kan de lijst zien).
// - Bij elke code hoort een vaste openbare code van 5 tekens (publicCode) voor de stream-pagina en de embed.
// - Er telt altijd één apparaat tegelijk: het apparaat dat de code als laatste invulde ("active").
import { cleanGoal } from './standings.js';
import { colorAt } from './colors.js';
import { DB_URL, FirebaseUnavailable } from './firebase.js';

export const MIN_LEN = 6;
export const MAX_LEN = 24;

/** Hoofdletters, alleen letters en cijfers. */
export const cleanOwnCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_LEN);
export const validOwnCode = (c) => typeof c === 'string' && c.length >= MIN_LEN && c.length <= MAX_LEN && /^[A-Z0-9]+$/.test(c);

/** Kan deze browser codes gebruiken? (nodig: veilige verbinding + crypto) */
export const ownCodeSupported = () => !!(window.crypto && window.crypto.subtle && window.TextEncoder);

/** Firebase-sleutel van een code: eerste 32 tekens van SHA-256 (hex). */
export async function keyFor(code) {
  const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`sponsorloop-eigen-code:${code}`));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

export const dbUrl = (path, auth, silent = false) => {
  const q = [];
  if (auth) q.push(`auth=${encodeURIComponent(auth.token)}`);
  if (silent) q.push('print=silent');
  return `${DB_URL}/${path}.json${q.length ? `?${q.join('&')}` : ''}`;
};

export async function call(path, auth, method, body) {
  const res = await fetch(dbUrl(path, auth, method !== 'GET'), {
    method,
    cache: 'no-store',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) { const e = new Error('Geweigerd'); e.denied = true; throw e; }
  if (!res.ok) throw new FirebaseUnavailable(res.status);
  return method === 'GET' ? res.json() : null;
}

/** Gegevens bij een sleutel ophalen (null = bestaat niet). */
export const fetchEvent = (key) => call(`events/${key}`, null, 'GET');

/** Dit apparaat wordt het apparaat dat telt. */
export const claim = (key, auth) => call(`events/${key}/active`, auth, 'PUT', auth.uid);

/** De stand bewaren (alleen het actieve apparaat mag dit). */
export const saveData = (key, auth, classes, goal, now = Date.now()) => call(`events/${key}/data`, auth, 'PUT', toCloud(classes, goal, now));

/** Zo gaat de stand naar Firebase: alleen naam, rondes en kleur. */
export function toCloud(classes, goal, now) {
  return {
    classes: classes.map(({ name, laps, color }) => ({ name, laps, color })),
    schoolGoal: cleanGoal(goal),
    updatedAt: now,
  };
}

/** En zo komt hij terug in de tracker. */
export function fromCloud(data) {
  const raw = data && data.classes;
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object'
    ? Object.keys(raw).sort((a, b) => Number(a) - Number(b)).map((k) => raw[k]) : [];
  const stamp = Date.now();
  return {
    classes: list.filter(Boolean).map((c, i) => ({
      id: `${stamp}-${i}`,
      name: String(c.name || `Klas ${i + 1}`),
      laps: Math.max(0, Number(c.laps) || 0),
      color: c.color || colorAt(i),
    })),
    goal: cleanGoal(data && data.schoolGoal),
    updatedAt: Number(data && data.updatedAt) || 0,
  };
}

export const totalLaps = (classes) => (classes || []).reduce((t, c) => t + (Number(c.laps) || 0), 0);
