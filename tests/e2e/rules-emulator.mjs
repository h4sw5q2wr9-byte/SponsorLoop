// Test van docs/firebase-rules.json op de Firebase-emulator (Beheer + Code invullen + gewone Live Sync + aanvallen).
// Starten: npx firebase-tools emulators:start --only database,auth --project demo-sponsorloop
// Regels laden: curl -X PUT -H "Authorization: Bearer owner" --data-binary @docs/firebase-rules.json "http://127.0.0.1:9000/.settings/rules.json?ns=demo-sponsorloop"
// Dan: node tests/e2e/rules-emulator.mjs
const DB = 'http://127.0.0.1:9000', NS = 'ns=demo-sponsorloop';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x';
const login = async (email) => {
  const body = email ? { email, password: 'geheim1234', returnSecureToken: true } : { returnSecureToken: true };
  const j = await (await fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  return { uid: j.localId, token: j.idToken };
};
const u = (p, a) => `${DB}/${p}.json?${NS}${a ? `&auth=${a.token}` : ''}`;
const req = (m, p, a, body) => fetch(u(p, a), { method: m, body: body === undefined ? undefined : JSON.stringify(body) });
let fails = 0, n = 0;
const t = async (label, p, want) => { const r = await p; const ok = (r.status < 300) === want; n++; if (!ok) fails++; console.log(`${ok ? '✅' : '❌'} ${label} (${r.status})`); };
const sess = (a) => ({ classes: [{ name: 'Groep 1', laps: 3, color: '#3b82f6' }], schoolGoal: 100, updatedAt: Date.now(), seenAt: Date.now(), owner: a.uid });
const data = (n = 5) => ({ classes: [{ name: 'Groep 1', laps: n, color: '#3b82f6' }], schoolGoal: 100, updatedAt: Date.now() });
const ev = (code, pc) => ({ code, name: 'Sponsorloop', publicCode: pc, createdAt: Date.now() });
await fetch(`${DB}/.json?${NS}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-sponsorloop/accounts', { method: 'DELETE' });

const ADM = await login('beheer@test.nl'), ADM2 = await login('ander@test.nl');
const A = await login(), B = await login(), X = await login();
const KEY = 'a'.repeat(32), KEY2 = 'b'.repeat(32), KEY3 = 'c'.repeat(32);

console.log('--- Beheerder worden');
await t('Anoniem kan geen beheerder worden', req('PUT', `admins/${X.uid}`, X, true), false);
await t('Ander namens beheerder', req('PUT', `admins/${ADM.uid}`, ADM2, true), false);
await t('Eerste e-mailaccount wordt beheerder', req('PUT', `admins/${ADM.uid}`, ADM, true), true);
await t('Tweede e-mailaccount kan het niet meer', req('PUT', `admins/${ADM2.uid}`, ADM2, true), false);
await t('Beheerder kan zichzelf niet verwijderen/overschrijven', req('PUT', `admins/${ADM.uid}`, ADM, false), false);
await t('Beheerder leest eigen status', req('GET', `admins/${ADM.uid}`, ADM), true);
await t('Ander leest beheerder niet', req('GET', `admins/${ADM.uid}`, X), false);
await t('Lijst met beheerders niet leesbaar', req('GET', 'admins', ADM2), false);

console.log('--- Codes maken in Beheer');
await t('Beheerder maakt code', req('PUT', `events/${KEY}`, ADM, ev('SPORTDAG', 'PUBLC')), true);
await t('Beheerder koppelt PUBLC', req('PUT', 'links/PUBLC', ADM, KEY), true);
await t('Dubbele code (zelfde sleutel) kan niet', req('PUT', `events/${KEY}`, ADM, ev('SPORTDAG', 'OTHER')), false);
await t('Dubbele code, zelfde publieke code, kan ook niet', req('PUT', `events/${KEY}`, ADM, ev('SPORTDAG', 'PUBLC')), false);
await t('Koppeling overschrijven kan niet', req('PUT', 'links/PUBLC', ADM, KEY2), false);
await t('Code zonder verplichte velden', req('PUT', `events/${KEY2}`, ADM, { code: 'LOOP26' }), false);
await t('Te korte code', req('PUT', `events/${KEY2}`, ADM, ev('ABC', 'QQQQQ')), false);
await t('Extra veld in event', req('PUT', `events/${KEY2}`, ADM, { ...ev('LOOPTEST', 'QQQQQ'), hack: 1 }), false);
await t('Beheerder ziet alle codes', req('GET', 'events', ADM), true);
await t('Beheerder ziet koppelingen', req('GET', 'links', ADM), true);
await t('Beheerder past naam aan', req('PUT', `events/${KEY}/name`, ADM, 'Sponsorloop 2026'), true);
await t('Code zelf wijzigen kan niet', req('PUT', `events/${KEY}/code`, ADM, 'ANDERS'), false);
await t('publicCode wijzigen kan niet', req('PUT', `events/${KEY}/publicCode`, ADM, 'ZZZZZ'), false);
await t('Beheerder ziet alle live codes', (async () => { await req('PUT', 'sessions/RANDQ', A, sess(A)); return req('GET', 'sessions', ADM); })(), true);
await t('Beheerder zet lopende Live Sync om (A telt door)', req('PATCH', '', ADM, { [`events/${KEY3}`]: { ...ev('OMZETTEN1', 'RANDQ'), active: A.uid, data: data(3) }, 'links/RANDQ': KEY3 }), true);
await t('...A tikt gewoon door op RANDQ', req('PATCH', 'sessions/RANDQ', A, { 'classes/0/laps': 4, seenAt: Date.now() }), true);
await t('...X kan RANDQ niet overnemen', req('PUT', 'sessions/RANDQ', X, sess(X)), false);
await t('...en de koppeling niet wijzigen', req('PUT', 'links/RANDQ', ADM, KEY2), false);
await t('...beheerder ruimt het weer op', req('PATCH', '', ADM, { [`events/${KEY3}`]: null, 'links/RANDQ': null, 'sessions/RANDQ': null }), true);

console.log('--- Niet-beheerders');
await t('X maakt geen code', req('PUT', `events/${KEY2}`, X, ev('HACKER', 'HHHHH')), false);
await t('Tweede e-mailaccount maakt geen code', req('PUT', `events/${KEY2}`, ADM2, ev('HACKER', 'HHHHH')), false);
await t('X maakt geen koppeling', req('PUT', 'links/HHHHH', X, KEY2), false);
await t('X ziet lijst met codes niet', req('GET', 'events', X), false);
await t('Niet ingelogd ziet lijst niet', req('GET', 'events'), false);
await t('X ziet koppelingen niet', req('GET', 'links', X), false);
await t('X wijzigt naam niet', req('PUT', `events/${KEY}/name`, X, 'hack'), false);
await t('X verwijdert code niet', req('DELETE', `events/${KEY}`, X), false);
await t('X verwijdert koppeling niet', req('DELETE', 'links/PUBLC', X), false);
await t('X claimt een niet-bestaande code niet', req('PUT', `events/${KEY3}/active`, X, X.uid), false);
await t('X maakt geen data bij niet-bestaande code', req('PUT', `events/${KEY3}/data`, X, data(1)), false);

console.log('--- Tracker vult code in (A)');
await t('Met de code (sleutel) leest A het event', req('GET', `events/${KEY}`), true);
await t('A claimt', req('PUT', `events/${KEY}/active`, A, A.uid), true);
await t('A claimt niet namens een ander', req('PUT', `events/${KEY}/active`, A, B.uid), false);
await t('A bewaart stand', req('PUT', `events/${KEY}/data`, A, data(6)), true);
await t('A start live op PUBLC', req('PUT', 'sessions/PUBLC', A, sess(A)), true);
await t('A tikt', req('PATCH', 'sessions/PUBLC', A, { 'classes/0/laps': 7, seenAt: Date.now() }), true);
await t('Kijker (embed) leest PUBLC', req('GET', 'sessions/PUBLC'), true);
await t('A wijzigt code/naam niet', req('PUT', `events/${KEY}/name`, A, 'hack'), false);
await t('A verwijdert event niet', req('DELETE', `events/${KEY}`, A), false);
await t('Extra veld in data', req('PUT', `events/${KEY}/data`, A, { ...data(1), hack: 1 }), false);
await t('Te lange klasnaam', req('PUT', `events/${KEY}/data`, A, { classes: [{ name: 'x'.repeat(61), laps: 1 }], updatedAt: 1 }), false);

console.log('--- Aanvallen zonder de code');
await t('X schrijft op PUBLC', req('PATCH', 'sessions/PUBLC', X, { 'classes/0/laps': 999 }), false);
await t('X neemt PUBLC over', req('PUT', 'sessions/PUBLC', X, sess(X)), false);
await t('X verwijdert PUBLC', req('DELETE', 'sessions/PUBLC', X), false);
await t('X schrijft data', req('PUT', `events/${KEY}/data`, X, data(999)), false);

console.log('--- Ander apparaat (B) gaat verder');
await t('B claimt', req('PUT', `events/${KEY}/active`, B, B.uid), true);
await t('B schrijft live stand', req('PUT', 'sessions/PUBLC', B, sess(B)), true);
await t('B tikt', req('PATCH', 'sessions/PUBLC', B, { 'classes/0/laps': 8, seenAt: Date.now() }), true);
await t('B bewaart stand', req('PUT', `events/${KEY}/data`, B, data(8)), true);
await t('A (oud apparaat) mag niet meer tikken', req('PATCH', 'sessions/PUBLC', A, { 'classes/0/laps': 1 }), false);
await t('A mag geen data meer schrijven', req('PUT', `events/${KEY}/data`, A, data(1)), false);

console.log('--- Beheerder beheert');
await t('Beheerder koppelt apparaat los', req('DELETE', `events/${KEY}/active`, ADM), true);
await t('B mag daarna niet meer schrijven', req('PATCH', 'sessions/PUBLC', B, { 'classes/0/laps': 1 }), false);
await t('Beheerder ziet live stand', req('GET', 'sessions/PUBLC', ADM), true);
await t('Beheerder maakt tweede code', req('PUT', `events/${KEY2}`, ADM, ev('LOOPTEST26', 'SECND')), true);
await t('...en koppelt die', req('PUT', 'links/SECND', ADM, KEY2), true);
await t('Beheerder verwijdert code + koppeling + live stand', req('PATCH', '', ADM, { [`events/${KEY2}`]: null, 'links/SECND': null, 'sessions/SECND': null }), true);
await t('Oude event zonder code (vorige versie) kan worden opgeruimd', (async () => { await fetch(`${DB}/events/${KEY3}.json?${NS}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ publicCode: 'OLDDD', createdAt: 1, active: 'x' }) }); return req('DELETE', `events/${KEY3}`, ADM); })(), true);
await t('X claimt oud event zonder code niet', (async () => { await fetch(`${DB}/events/${KEY3}.json?${NS}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ publicCode: 'OLDDD', createdAt: 1 }) }); return req('PUT', `events/${KEY3}/active`, X, X.uid); })(), false);

console.log('--- Gewone Live Sync (zonder code) blijft hetzelfde');
await t('A start willekeurige code', req('PUT', 'sessions/RANDM', A, sess(A)), true);
await t('Kijker leest', req('GET', 'sessions/RANDM'), true);
await t('A tikt', req('PATCH', 'sessions/RANDM', A, { 'classes/0/laps': 4, seenAt: Date.now() }), true);
await t('X mag niet schrijven', req('PATCH', 'sessions/RANDM', X, { 'classes/0/laps': 99 }), false);
await t('X mag niet overnemen', req('PUT', 'sessions/RANDM', X, sess(X)), false);
await t('Lijst met live codes niet leesbaar voor X', req('GET', 'sessions', X), false);
await t('A stopt', req('DELETE', 'sessions/RANDM', A), true);

console.log('--- Feedback');
await t('Feedback sturen', req('PUT', `feedback/${X.uid}_1`, X, { type: 'idee', message: 'Test bericht', createdAt: Date.now() }), true);
await t('Feedback niet leesbaar', req('GET', 'feedback', X), false);
await t('Feedback namens ander', req('PUT', `feedback/${A.uid}_1`, X, { type: 'idee', message: 'Test bericht', createdAt: Date.now() }), false);

console.log(`\n${n - fails}/${n} goed`);
process.exit(fails ? 1 : 0);
