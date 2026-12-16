// Test van docs/firebase-rules.json op de Firebase-emulator (56 situaties: gewone Live Sync, eigen code, aanvallen).
// Starten: npx firebase-tools emulators:start --only database,auth --project demo-sponsorloop
// Regels laden: curl -X PUT -H "Authorization: Bearer owner" --data-binary @docs/firebase-rules.json "http://127.0.0.1:9000/.settings/rules.json?ns=demo-sponsorloop"
// Dan: node tests/e2e/rules-emulator.mjs
const DB = 'http://127.0.0.1:9000', NS = 'ns=demo-sponsorloop';
const login = async () => { const j = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}' })).json(); return { uid: j.localId, token: j.idToken }; };
const u = (p, a) => `${DB}/${p}.json?${NS}${a ? `&auth=${a.token}` : ''}`;
const req = (m, p, a, body) => fetch(u(p, a), { method: m, body: body === undefined ? undefined : JSON.stringify(body) });
let fails = 0;
const t = async (label, p, want) => { const r = await p; const ok = (r.status < 300) === want; if (!ok) fails++; console.log(`${ok ? '✅' : '❌'} ${label} (${r.status})`); };
const sess = (a) => ({ classes: [{ name: 'Groep 1', laps: 3, color: '#3b82f6' }], schoolGoal: 100, updatedAt: Date.now(), seenAt: Date.now(), owner: a.uid });
const data = (n = 5) => ({ classes: [{ name: 'Groep 1', laps: n, color: '#3b82f6' }], schoolGoal: 100, updatedAt: Date.now() });
const A = await login(), B = await login(), X = await login();
const KEY = 'a'.repeat(32), KEY2 = 'b'.repeat(32);

console.log('--- Bestaande Live Sync (moet hetzelfde blijven)');
await t('A start willekeurige code', req('PUT', 'sessions/RANDM', A, sess(A)), true);
await t('Kijker leest', req('GET', 'sessions/RANDM'), true);
await t('A tikt (PATCH)', req('PATCH', 'sessions/RANDM', A, { 'classes/0/laps': 4, seenAt: Date.now() }), true);
await t('X mag niet schrijven', req('PATCH', 'sessions/RANDM', X, { 'classes/0/laps': 99 }), false);
await t('X mag niet overnemen', req('PUT', 'sessions/RANDM', X, sess(X)), false);
await t('Lijst met codes niet leesbaar', req('GET', 'sessions'), false);
await t('A stopt (DELETE)', req('DELETE', 'sessions/RANDM', A), true);

console.log('--- Eigen code aanmaken (A)');
await t('A claimt event', req('PUT', `events/${KEY}/active`, A, A.uid), true);
await t('A maakt event (publicCode, createdAt, data)', req('PATCH', `events/${KEY}`, A, { publicCode: 'PUBLC', createdAt: Date.now(), data: data(5) }), true);
await t('A koppelt PUBLC', req('PUT', 'links/PUBLC', A, KEY), true);
await t('A start live op PUBLC', req('PUT', 'sessions/PUBLC', A, sess(A)), true);
await t('A tikt op PUBLC', req('PATCH', 'sessions/PUBLC', A, { 'classes/0/laps': 6, seenAt: Date.now() }), true);
await t('A bewaart stand', req('PUT', `events/${KEY}/data`, A, data(6)), true);
await t('Iedereen met de sleutel leest het event', req('GET', `events/${KEY}`), true);
await t('Lijst met events niet leesbaar', req('GET', 'events'), false);
await t('Koppelingen niet leesbaar', req('GET', 'links/PUBLC'), false);
await t('Lijst met koppelingen niet leesbaar', req('GET', 'links'), false);

console.log('--- Aanvallen zonder de eigen code');
await t('X schrijft op PUBLC', req('PATCH', 'sessions/PUBLC', X, { 'classes/0/laps': 999 }), false);
await t('X neemt PUBLC over', req('PUT', 'sessions/PUBLC', X, sess(X)), false);
await t('X verwijdert PUBLC', req('DELETE', 'sessions/PUBLC', X), false);
await t('X wijzigt koppeling', req('PUT', 'links/PUBLC', X, KEY2), false);
await t('X verwijdert koppeling', req('DELETE', 'links/PUBLC', X), false);
await t('X maakt eigen event', req('PUT', `events/${KEY2}/active`, X, X.uid), true);
await t('X maakt event met publicCode van A', req('PATCH', `events/${KEY2}`, X, { publicCode: 'PUBLC', createdAt: Date.now() }), true);
await t('...maar kan PUBLC niet koppelen', req('PUT', 'links/PUBLC', X, KEY2), false);
await t('X koppelt een live code van een ander (RANDQ van A)', (async () => { await req('PUT', 'sessions/RANDQ', A, sess(A)); await req('PATCH', `events/${KEY2}`, X, { publicCode: 'RANDQ' }); return req('PUT', 'links/RANDQ', X, KEY2); })(), false);
await t('X schrijft data in event van A', req('PUT', `events/${KEY}/data`, X, data(999)), false);
await t('X wijzigt publicCode van A', req('PUT', `events/${KEY}/publicCode`, X, 'ZZZZZ'), false);
await t('Niet ingelogd claimen', req('PUT', `events/${KEY}/active`, null, 'x'), false);
await t('X claimt namens A', req('PUT', `events/${KEY}/active`, X, A.uid), false);
await t('Rare sleutel', req('PUT', 'events/NIETHEX/active', X, X.uid), false);
await t('Extra veld in event', req('PATCH', `events/${KEY2}`, X, { hack: 1 }), false);
await t('Extra veld in data', req('PUT', `events/${KEY2}/data`, X, { ...data(1), hack: 1 }), false);
await t('Te lange klasnaam', req('PUT', `events/${KEY2}/data`, X, { classes: [{ name: 'x'.repeat(61), laps: 1 }], updatedAt: 1 }), false);

console.log('--- Ander apparaat (B) gaat verder met de eigen code');
await t('B leest event', req('GET', `events/${KEY}`), true);
await t('B claimt', req('PUT', `events/${KEY}/active`, B, B.uid), true);
await t('B schrijft live stand (volledig)', req('PUT', 'sessions/PUBLC', B, sess(B)), true);
await t('B tikt', req('PATCH', 'sessions/PUBLC', B, { 'classes/0/laps': 7, seenAt: Date.now() }), true);
await t('B bewaart stand', req('PUT', `events/${KEY}/data`, B, data(7)), true);
await t('A (overgenomen) mag niet meer tikken', req('PATCH', 'sessions/PUBLC', A, { 'classes/0/laps': 1 }), false);
await t('A mag niet meer bewaren', req('PUT', `events/${KEY}/data`, A, data(1)), false);
await t('A kan geen publicCode wijzigen', req('PUT', `events/${KEY}/publicCode`, A, 'QQQQQ'), false);
await t('A neemt terug (Verder met)', req('PUT', `events/${KEY}/active`, A, A.uid), true);
await t('A tikt weer', req('PATCH', 'sessions/PUBLC', A, { 'classes/0/laps': 8, seenAt: Date.now() }), true);
await t('B nu geweigerd', req('PATCH', 'sessions/PUBLC', B, { 'classes/0/laps': 1 }), false);

console.log('--- Live stand opgeruimd terwijl gekoppeld');
await t('Beheer verwijdert live stand (A mag)', req('DELETE', 'sessions/PUBLC', A), true);
await t('X kan lege gekoppelde code niet kapen', req('PUT', 'sessions/PUBLC', X, sess(X)), false);
await t('A maakt hem opnieuw', req('PUT', 'sessions/PUBLC', A, sess(A)), true);

console.log('--- Bestaande code omzetten naar eigen code (embed blijft gelijk)');
const KEY3 = 'c'.repeat(32);
await t('A heeft live code LIVEA', req('PUT', 'sessions/LIVEA', A, sess(A)), true);
await t('A claimt nieuw event', req('PUT', `events/${KEY3}/active`, A, A.uid), true);
await t('A event met publicCode LIVEA', req('PATCH', `events/${KEY3}`, A, { publicCode: 'LIVEA', createdAt: Date.now(), data: data(2) }), true);
await t('A koppelt eigen live code', req('PUT', 'links/LIVEA', A, KEY3), true);
await t('A tikt verder op LIVEA', req('PATCH', 'sessions/LIVEA', A, { 'classes/0/laps': 9, seenAt: Date.now() }), true);

console.log('--- Feedback (ongewijzigd)');
await t('Feedback sturen', req('PUT', `feedback/${A.uid}_1`, A, { type: 'idee', message: 'Hallo daar', createdAt: Date.now() }), true);
await t('Feedback lezen kan niet', req('GET', 'feedback'), false);

console.log(fails ? `${fails} MISLUKT` : 'ALLES GOED');
