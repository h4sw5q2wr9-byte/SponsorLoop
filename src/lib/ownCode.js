// Eigen code: je gegevens veilig in Firebase, en een vaste code voor de embed.
//
// - Je kiest zelf een geheime code (bijv. TIJN2026). Die komt NERGENS openbaar te staan.
// - In Firebase staat alles onder events/<sleutel>, waarbij de sleutel een hash van je code is.
//   Wie je code niet kent, kan je gegevens dus niet vinden (de lijst met events is niet op te vragen).
// - Bij je eigen code hoort een vaste openbare code van 5 tekens (publicCode) voor de stream-pagina en
//   de embed. Die verandert nooit, ook niet als je op een ander apparaat verder gaat.
// - Er telt altijd maar één apparaat tegelijk: het apparaat dat de code als laatste invult ("active").
//   Een ander apparaat dat nog bezig was, krijgt dan de melding dat de code is overgenomen.
import { cleanGoal } from './standings.js';
import { colorAt } from './colors.js';
import { DB_URL, FirebaseUnavailable } from './firebase.js';

export const MIN_LEN = 6;
export const MAX_LEN = 24;

/** Hoofdletters, alleen letters en cijfers. */
export const cleanOwnCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_LEN);
export const validOwnCode = (c) => typeof c === 'string' && c.length >= MIN_LEN && c.length <= MAX_LEN && /^[A-Z0-9]+$/.test(c);

/** Kan deze browser een eigen code gebruiken? (nodig: veilige verbinding + crypto) */
export const ownCodeSupported = () => !!(window.crypto && window.crypto.subtle && window.TextEncoder);

/** Firebase-sleutel van een eigen code: eerste 32 tekens van SHA-256 (hex). */
export async function keyFor(code) {
  const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`sponsorloop-eigen-code:${code}`));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

const url = (path, auth, silent = false) => {
  const q = [];
  if (auth) q.push(`auth=${encodeURIComponent(auth.token)}`);
  if (silent) q.push('print=silent');
  return `${DB_URL}/${path}.json${q.length ? `?${q.join('&')}` : ''}`;
};

async function call(path, auth, method, body) {
  const res = await fetch(url(path, auth, method !== 'GET'), {
    method,
    cache: 'no-store',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) { const e = new Error('Geweigerd'); e.denied = true; throw e; }
  if (!res.ok) throw new FirebaseUnavailable(res.status);
  return method === 'GET' ? res.json() : null;
}

/** Gegevens bij een sleutel ophalen (null = bestaat nog niet). */
export const fetchEvent = (key) => call(`events/${key}`, null, 'GET');

/** Dit apparaat wordt het apparaat dat telt. */
export const claim = (key, auth) => call(`events/${key}/active`, auth, 'PUT', auth.uid);

/** De stand bewaren (alleen het actieve apparaat mag dit). */
export const saveData = (key, auth, classes, goal, now = Date.now()) => call(`events/${key}/data`, auth, 'PUT', toCloud(classes, goal, now));

/** Nieuwe eigen code aanmaken met de huidige gegevens en een vaste openbare code. */
export async function createEvent(key, auth, publicCode, classes, goal) {
  await claim(key, auth);
  await call(`events/${key}`, auth, 'PATCH', { publicCode, createdAt: Date.now(), data: toCloud(classes, goal, Date.now()) });
  await link(key, auth, publicCode);
}

/** Openbare code aan de eigen code koppelen (eenmalig; bestaat de koppeling al, dan is dat prima). */
export async function link(key, auth, publicCode) {
  try { await call(`links/${publicCode}`, auth, 'PUT', key); } catch (e) { if (!e.denied) throw e; }
}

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
