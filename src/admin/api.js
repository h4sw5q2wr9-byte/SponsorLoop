// Beheer: codes maken, bekijken en verwijderen (alleen voor de beheerder, zie Firebase-regels).
import { newCode } from '../lib/firebase.js';
import { call, keyFor, fromCloud } from '../lib/ownCode.js';

/** Is dit account beheerder? Zo niet en er is nog geen beheerder: dit account wordt het (alleen de allereerste keer). */
export async function ensureAdmin(auth) {
  if (await call(`admins/${auth.uid}`, auth, 'GET')) return true;
  try { await call(`admins/${auth.uid}`, auth, 'PUT', true); return true; } catch (e) { if (e.denied) return false; throw e; }
}

/** Alle codes met hun live stand. */
export async function loadEvents(auth) {
  const events = (await call('events', auth, 'GET')) || {};
  const list = await Promise.all(Object.entries(events).map(async ([key, e]) => {
    const live = e && e.publicCode ? await call(`sessions/${e.publicCode}`, null, 'GET').catch(() => null) : null;
    const stand = fromCloud(live && live.classes ? live : e && e.data);
    return { key, ...e, live, stand, seenAt: (live && live.seenAt) || 0, updatedAt: Math.max(stand.updatedAt || 0, (live && live.updatedAt) || 0) };
  }));
  return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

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
