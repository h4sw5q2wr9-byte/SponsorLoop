// Beheer: "Alle Live Sync" en een lopende Live Sync omzetten naar een Beheer-code (emulator + vite preview op 8766).
const { chromium } = require('playwright');
const crypto = require('crypto');
const B = 'http://localhost:8766/';
const DBH = 'sponsorloop-1eb58-default-rtdb.europe-west1.firebasedatabase.app';
const EMU_DB = 'http://127.0.0.1:9000', EMU_AUTH = 'http://127.0.0.1:9099';
const EMU = (p) => fetch(`${EMU_DB}/${p}.json?ns=demo-sponsorloop`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json());
const keyFor = (c) => crypto.createHash('sha256').update(`sponsorloop-eigen-code:${c}`).digest('hex').slice(0, 32);
let fails = 0; const ok = (c, l) => { if (!c) fails++; console.log((c ? '✅ ' : '❌ ') + l); };
const laps = (s) => (s && s.classes ? s.classes.reduce((t, c) => t + c.laps, 0) : -1);
async function ctxNew(b, w = 420) {
  const ctx = await b.newContext({ viewport: { width: w, height: 900 }, serviceWorkers: 'block' });
  await ctx.route(/firebasedatabase\.app|googleapis\.com/, async (route) => {
    const u = new URL(route.request().url()); let target;
    if (u.host === DBH) { u.searchParams.set('ns', 'demo-sponsorloop'); target = `${EMU_DB}${u.pathname}?${u.searchParams}`; }
    else target = `${EMU_AUTH}/${u.host}${u.pathname}${u.search}`;
    try { const res = await route.fetch({ url: target }); await route.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': '*' } }); } catch (e) { await route.abort(); }
  });
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  return p;
}
(async () => {
  await fetch(`${EMU_DB}/.json?ns=demo-sponsorloop`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
  await fetch(`${EMU_AUTH}/emulator/v1/projects/demo-sponsorloop/accounts`, { method: 'DELETE' });
  const b = await chromium.launch();
  // tracker telt al met een gewone Live Sync
  const A = await ctxNew(b);
  await A.goto(B); await A.evaluate(() => { localStorage.clear(); localStorage.setItem('sponsorloop_intro_seen', 'true'); });
  await A.reload({ waitUntil: 'networkidle' }); await A.click('text=Ik snap het, later doen', { timeout: 3000 }).catch(() => {});
  const openSync = async () => { await A.click('nav >> text=Beheer'); await A.click('[aria-label="Data & Beheer"]'); await A.click('text=Live Sync'); };
  const tap = async (n) => { await A.click('[aria-label="Sluiten"]').catch(() => {}); await A.click('nav >> text=Tracker'); for (let i = 0; i < n; i++) await A.click('main .counter-btn'); };
  await openSync(); await A.click('text=Start Sync'); await A.waitForSelector('text=/Laatste update: [0-9]/');
  const pc = await A.$$eval('.w-11.h-14', (x) => x.map((y) => y.textContent).join(''));
  await tap(4); await A.waitForTimeout(3000);
  const base = laps(await EMU(`sessions/${pc}`));
  // beheerder
  const M = await ctxNew(b, 1100);
  await M.goto(B + 'beheer/'); await M.click('text=Eerste keer?');
  await M.fill('[aria-label="E-mail"]', 'beheer@test.nl'); await M.fill('[aria-label="Wachtwoord"]', 'geheim1234'); await M.click('button[type=submit]');
  await M.waitForSelector('text=Nog geen codes', { timeout: 8000 });
  ok(await M.isVisible('text=Automatisch bijgewerkt'), 'Toont "Automatisch bijgewerkt"');
  await M.click('button:has-text("Alle Live Sync")'); await M.waitForSelector(`text=${pc}`);
  ok((await M.innerText('body')).includes(String(base)), `Live Sync ${pc} zichtbaar met stand ${base}`);
  await M.screenshot({ path: 'ad_all.png' });
  // nieuwe tikken verschijnen vanzelf
  await tap(2); await M.waitForTimeout(8000);
  ok((await M.innerText('body')).includes(String(base + 2)), 'Ververst vanzelf (+2)');
  // omzetten
  await M.click('button:has-text("Maak Beheer-code")'); await M.fill('input[placeholder^="Bijv"]', 'Sponsorloop');
  await M.fill('[aria-label="Code"]', 'OMZETTEN26'); await M.screenshot({ path: 'ad_adopt.png' });
  await M.click('button:has-text("Omzetten")'); await M.waitForSelector('text=OMZETTEN26', { timeout: 8000 });
  const ev = await EMU(`events/${keyFor('OMZETTEN26')}`);
  ok(ev && ev.publicCode === pc && ev.active && laps(ev.data) === base + 2, 'Beheer-code met dezelfde embed-code en de stand');
  await M.screenshot({ path: 'ad_adopted.png' });
  // tracker telt door zonder iets te doen
  await tap(3); await A.waitForTimeout(3500);
  ok(laps(await EMU(`sessions/${pc}`)) === base + 5, 'Tracker telt gewoon door (+5)');
  // later in de tracker de code invullen: embed-code blijft gelijk
  await openSync(); await A.click('text=Code invullen'); await A.fill('[aria-label="Code"]', 'OMZETTEN26'); await A.click('button:has-text("Doorgaan")');
  await A.waitForSelector('text=/Stand van dit apparaat|Verbinden en starten/');
  if (await A.isVisible('text=Stand van dit apparaat')) await A.click('text=Stand van dit apparaat'); else await A.click('text=Verbinden en starten');
  await A.waitForTimeout(3000);
  const now = await A.$$eval('.w-11.h-14', (x) => x.map((y) => y.textContent).join(''));
  ok(now === pc, `Na Code invullen nog steeds ${pc}`);
  await tap(1); await A.waitForTimeout(12000);
  ok(laps(await EMU(`sessions/${pc}`)) === base + 6, 'Doortellen (+6)');
  ok(laps((await EMU(`events/${keyFor('OMZETTEN26')}`)).data) === base + 6, 'Stand bewaard');
  await M.click('button:has-text("Alle Live Sync")'); await M.waitForSelector('text=Geen losse Live Sync'); ok(true, 'Niet meer bij losse Live Sync');
  // losse Live Sync verwijderen
  await fetch(`${EMU_DB}/sessions/QQQQQ.json?ns=demo-sponsorloop`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ owner: 'x', updatedAt: Date.now(), classes: [{ name: 'Test', laps: 1 }] }) });
  await M.click('[title="Nu verversen"]'); await M.waitForSelector('text=QQQQQ');
  await M.click('button:has-text("Verwijderen")'); await M.click('button:has-text("Ja, verwijderen")');
  await M.waitForSelector('text=Geen losse Live Sync'); ok(!(await EMU('sessions/QQQQQ')), 'Losse Live Sync verwijderd');
  await b.close(); console.log(fails ? `${fails} fout` : 'Alles goed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.message.split('\n')[0]); process.exit(1); });
