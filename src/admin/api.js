// Beheer: codes maken, bekijken en verwijderen (alleen voor de beheerder, zie Firebase-regels).
import { newCode } from '../lib/firebase.js';
import { call, keyFor, fromCloud } from '../lib/ownCode.js';

/** Is dit account beheerder? Zo niet en er is nog geen beheerder: dit account wordt het (alleen de allereerste keer). */
export async function ensureAdmin(auth) {
  if (await call(`admins/${auth.uid}`, auth, 'GET')) return true;
  try { await call(`admins/${auth.uid}`, auth, 'PUT', true); return true; } catch (e) { if (e.denied) return false; throw e; }
}

/** Alles uit Firebase: codes uit Beheer (events) en alle losse Live Sync-codes (sessions zonder koppeling). */
export async function loadAll(auth) {
  const [events, sessionsRes] = await Promise.all([
    call('events', auth, 'GET'),
    call('sessions', auth, 'GET').then((x) => ({ ok: true, x }), (e) => { if (e.denied) return { ok: false }; throw e; }),
  ]);
  const sessions = sessionsRes.ok ? sessionsRes.x || {} : null;
  const evs = Object.entries(events || {}).filter(([, e]) => e && typeof e === 'object');
  const linked = new Set(evs.map(([, e]) => e.publicCode).filter(Boolean));
  const codes = await Promise.all(evs.map(async ([key, e]) => {
    const live = sessions ? sessions[e.publicCode] || null
      : e.publicCode ? await call(`sessions/${e.publicCode}`, null, 'GET').catch(() => null) : null;
    const stand = fromCloud(live && live.classes ? live : e.data);
    return { key, ...e, live, stand, seenAt: (live && live.seenAt) || 0, updatedAt: Math.max(stand.updatedAt || 0, (live && live.updatedAt) || 0) };
  }));
  codes.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const loose = sessions === null ? null : Object.entries(sessions)
    .filter(([pc, x]) => !linked.has(pc) && x && typeof x === 'object')
    .map(([pc, x]) => ({ publicCode: pc, owner: x.owner, stand: fromCloud(x), seenAt: x.seenAt || 0, updatedAt: x.updatedAt || 0 }))
    .sort((a, b) => Math.max(b.seenAt, b.updatedAt) - Math.max(a.seenAt, a.updatedAt));
  return { codes, loose };
}

/** Een lopende Live Sync-code omzetten naar een code uit Beheer. De embed-code blijft hetzelfde en het apparaat
 *  dat nu telt, mag gewoon doortellen (het wordt het actieve apparaat van de nieuwe code). */
export async function adoptSession(auth, publicCode, code, name) {
  const key = await keyFor(code);
  if (await call(`events/${key}`, auth, 'GET')) { const e = new Error('Deze code bestaat al. Kies een andere.'); e.exists = true; throw e; }
  const x = await call(`sessions/${publicCode}`, auth, 'GET');
  if (!x) { const e = new Error('Deze Live Sync-code bestaat niet meer.'); e.exists = true; throw e; }
  const ev = { code, name: String(name || '').trim().slice(0, 60), publicCode, createdAt: Date.now() };
  if (x.owner) ev.active = x.owner;
  if (Array.isArray(x.classes) || (x.classes && typeof x.classes === 'object')) {
    const data = { classes: x.classes, updatedAt: x.updatedAt || Date.now() };
    if (typeof x.schoolGoal === 'number') data.schoolGoal = x.schoolGoal;
    ev.data = data;
  }
  await call('', auth, 'PATCH', { [`events/${key}`]: ev, [`links/${publicCode}`]: key });
  return { key };
}

/** Een losse Live Sync-code verwijderen. */
export const deleteSession = (auth, publicCode) => call(`sessions/${publicCode}`, auth, 'DELETE');

/** Nieuwe code. Elke code bestaat maar één keer; de openbare (embed-)code is ook uniek. */
export async function createEvent(auth, code, name) {
  const key = await keyFor(code);
  if (await call(`events/${key}`, auth, 'GET')) { const e = new Error('Deze code bestaat al. Kies een andere.'); e.exists = true; throw e; }
  let publicCode = null;
  for (let i = 0; i < 10 && !publicCode; i++) {
    const c = newCode();
    const taken = (await call(`links/${c}`, auth, 'GET')) || (await call(`sessions/${c}`, null, 'GET'));
    if (!taken) publicCode = c;
  }
  if (!publicCode) throw new Error('Geen vrije embed-code gevonden. Probeer het opnieuw.');
  await call(`events/${key}`, auth, 'PUT', { code, name: String(name || '').trim().slice(0, 60), publicCode, createdAt: Date.now() });
  await call(`links/${publicCode}`, auth, 'PUT', key);
  return { key, publicCode };
}

/** Naam wijzigen. */
export const renameEvent = (auth, key, name) => call(`events/${key}/name`, auth, 'PUT', String(name || '').trim().slice(0, 60));

/** Het telapparaat loskoppelen: niemand telt meer tot iemand de code opnieuw invult. */
export const releaseDevice = (auth, key) => call(`events/${key}/active`, auth, 'DELETE');

/** Code helemaal verwijderen, met de bewaarde stand, de live stand en de embed-code. */
export async function deleteEvent(auth, key, publicCode) {
  const patch = { [`events/${key}`]: null };
  if (publicCode) { patch[`links/${publicCode}`] = null; patch[`sessions/${publicCode}`] = null; }
  await call('', auth, 'PATCH', patch);
}

/** Willekeurige code van 8 tekens (zonder verwarrende tekens). */
export const randomCode = () => newCode(8);
