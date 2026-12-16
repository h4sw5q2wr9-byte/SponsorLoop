// Beheer + Code invullen, in de browser, tegen de lokale Firebase-emulator.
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
    const u = new URL(route.request().url());
    let target;
    if (u.host === DBH) { u.searchParams.set('ns', 'demo-sponsorloop'); target = `${EMU_DB}${u.pathname}?${u.searchParams}`; }
    else target = `${EMU_AUTH}/${u.host}${u.pathname}${u.search}`;
    try { const res = await route.fetch({ url: target }); await route.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': '*' } }); } catch (e) { await route.abort(); }
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  return p;
}
async function device(b) {
  const p = await ctxNew(b);
  await p.goto(B); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('sponsorloop_intro_seen', 'true'); });
  await p.reload({ waitUntil: 'networkidle' }); await p.click('text=Ik snap het, later doen', { timeout: 3000 }).catch(() => {});
  return p;
}
const openSync = async (p) => { await p.click('nav >> text=Beheer'); await p.click('[aria-label="Data & Beheer"]'); await p.click('text=Live Sync'); };
const tap = async (p, n) => { await p.click('[aria-label="Sluiten"]').catch(() => {}); await p.click('nav >> text=Tracker'); for (let i = 0; i < n; i++) await p.click('main .counter-btn'); };
(async () => {
  // lege test-database en test-accounts (alleen de lokale emulator)
  await fetch(`${EMU_DB}/.json?ns=demo-sponsorloop`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
  await fetch(`${EMU_AUTH}/emulator/v1/projects/demo-sponsorloop/accounts`, { method: 'DELETE' });
  const b = await chromium.launch();
  // --- Beheer: account aanmaken
  const M = await ctxNew(b, 1100);
  await M.goto(B + 'beheer/'); await M.waitForSelector('text=Eerste keer?');
  await M.screenshot({ path: 'ad_login.png' });
  await M.fill('[aria-label="E-mail"]', 'beheer@test.nl'); await M.fill('[aria-label="Wachtwoord"]', 'verkeerd1');
  await M.click('button[type=submit]'); await M.waitForTimeout(1500);
  const errText = await M.$eval('form', (f) => f.innerText);
  ok(/klopt niet|onjuist|niet gevonden|verkeerd/i.test(errText), 'Onbekend account: foutmelding');
  await M.click('text=Eerste keer?'); await M.fill('[aria-label="Wachtwoord"]', 'geheim1234'); await M.click('button[type=submit]');
  await M.waitForSelector('text=Nog geen codes', { timeout: 8000 });
  ok(await EMU('admins').then((a) => a && Object.keys(a).length === 1), 'Account is beheerder');
  await M.screenshot({ path: 'ad_empty.png' });
  // code maken
  await M.click('text=Nieuwe code'); await M.fill('input[placeholder^="Bijv"]', 'Sponsorloop december');
  await M.fill('[aria-label="Code"]', 'loop-test 26'); ok((await M.inputValue('[aria-label="Code"]')) === 'LOOPTEST26', 'Code wordt netjes');
  await M.click('button:has-text("Aanmaken")'); await M.waitForSelector('text=Sponsorloop december');
  const ev = await EMU(`events/${keyFor('LOOPTEST26')}`);
  ok(ev && ev.code === 'LOOPTEST26' && /^[A-Z2-9]{5}$/.test(ev.publicCode), `Code in Firebase (embed ${ev && ev.publicCode})`);
  ok((await EMU(`links/${ev.publicCode}`)) === keyFor('LOOPTEST26'), 'Koppeling gemaakt');
  // dubbel
  await M.click('text=Nieuwe code'); await M.fill('[aria-label="Code"]', 'LOOPTEST26'); await M.click('button:has-text("Aanmaken")');
  await M.waitForSelector('text=Deze code bestaat al'); ok(true, 'Dubbele code geweigerd');
  await M.click('[aria-label="Sluiten"]');
  // tweede account kan niet
  const N = await ctxNew(b);
  await N.goto(B + 'beheer/'); await N.click('text=Eerste keer?');
  await N.fill('[aria-label="E-mail"]', 'ander@test.nl'); await N.fill('[aria-label="Wachtwoord"]', 'geheim1234'); await N.click('button[type=submit]');
  await N.waitForSelector('text=Geen toegang', { timeout: 8000 }); ok(true, 'Tweede account: Geen toegang');
  await N.screenshot({ path: 'ad_noaccess.png' });

  // --- Tracker: code invullen
  const A = await device(b);
  await openSync(A); await A.click('text=Code invullen');
  await A.fill('[aria-label="Code"]', 'BESTAATNIET'); await A.click('button:has-text("Doorgaan")');
  await A.waitForSelector('text=Deze code bestaat niet'); ok(true, 'Onbekende code geweigerd');
  await A.fill('[aria-label="Code"]', 'looptest26'); await A.click('button:has-text("Doorgaan")');
  await A.waitForSelector('text=Sponsorloop december'); await A.screenshot({ path: 'ad_join.png' });
  await A.click('button:has-text("Verbinden en starten")');
  await A.waitForSelector('text=/Laatste update: [0-9]/', { timeout: 10000 });
  const code = await A.$$eval('.w-11.h-14', (x) => x.map((y) => y.textContent).join(''));
  ok(code === ev.publicCode, `Tracker gebruikt embed-code ${code}`);
  await A.screenshot({ path: 'ad_live.png' });
  await A.waitForTimeout(2500); const base = laps(await EMU(`sessions/${ev.publicCode}`)); console.log('start', base);
  await tap(A, 3); await A.waitForTimeout(3500);
  ok(laps(await EMU(`sessions/${ev.publicCode}`)) === base + 3, 'Live stand in Firebase (+3)');
  await A.waitForTimeout(8000);
  ok(laps((await EMU(`events/${keyFor('LOOPTEST26')}`)).data) === base + 3, 'Stand bewaard bij de code');
  // Beheer ziet het
  await M.waitForTimeout(6000);
  ok((await M.innerText('main, body')).includes('Live'), 'Beheer toont Live');
  await M.screenshot({ path: 'ad_dash.png', fullPage: true });
  // Tweede apparaat neemt over
  const Bd = await device(b);
  await openSync(Bd); await Bd.click('text=Code invullen'); await Bd.fill('[aria-label="Code"]', 'LOOPTEST26'); await Bd.click('button:has-text("Doorgaan")');
  await Bd.waitForSelector('text=Stand uit Firebase'); await Bd.click('text=Stand uit Firebase');
  await Bd.waitForSelector('text=/Laatste update: [0-9]/', { timeout: 10000 });
  await tap(Bd, 2); await Bd.waitForTimeout(3500);
  ok(laps(await EMU(`sessions/${ev.publicCode}`)) === base + 5, 'Tweede apparaat gaat verder (+5)');
  await tap(A, 1); await A.waitForTimeout(4000);
  ok(laps(await EMU(`sessions/${ev.publicCode}`)) === base + 5, 'Oud apparaat kan niet meer schrijven');
  // embed
  const E = await ctxNew(b);
  await E.addInitScript(() => { delete window.EventSource; }); await E.goto(`${B}stream.html?code=${ev.publicCode}&view=embed`); await E.click("text=Bekijk de live stand"); await E.waitForTimeout(4000);
  ok((await E.innerText('body')).includes(String(base + 5)), 'Embed toont de stand'); await E.screenshot({ path: 'ad_embed.png' });
  // verwijderen
  await M.click('button:has-text("Verwijderen")'); await M.waitForTimeout(500);
  await M.screenshot({ path: 'ad_del.png' });
  const btns = await M.$$('button:has-text("Verwijderen")'); await btns[btns.length - 1].click();
  await M.waitForSelector('text=Nog geen codes', { timeout: 8000 });
  ok(!(await EMU(`events/${keyFor('LOOPTEST26')}`)) && !(await EMU(`links/${ev.publicCode}`)) && !(await EMU(`sessions/${ev.publicCode}`)), 'Verwijderd met koppeling en live stand');
  // uitloggen / opnieuw inloggen
  await M.click('[aria-label="Uitloggen"]'); await M.waitForSelector('text=Eerste keer?');
  await M.fill('[aria-label="E-mail"]', 'beheer@test.nl'); await M.fill('[aria-label="Wachtwoord"]', 'geheim1234'); await M.click('button[type=submit]');
  await M.waitForSelector('text=Nog geen codes'); ok(true, 'Opnieuw inloggen werkt');
  await M.reload(); await M.waitForSelector('text=Nog geen codes'); ok(true, 'Blijft ingelogd na herladen');
  await b.close();
  console.log(fails ? `${fails} fout` : 'Alles goed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.message.split('\n')[0]); process.exit(1); });
