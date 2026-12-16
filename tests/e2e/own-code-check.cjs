// Test van de eigen code op de live site, met twee apparaten: aanmaken, overnemen, herladen, embed, stoppen.
// Starten: node tests/e2e/own-code-check.cjs
const { chromium } = require('playwright');
const crypto = require('crypto');
const B = 'https://h4sw5q2wr9-byte.github.io/SponsorLoop/';
const DBH = 'sponsorloop-1eb58-default-rtdb.europe-west1.firebasedatabase.app';
const EMU = (p) => fetch(`https://sponsorloop-1eb58-default-rtdb.europe-west1.firebasedatabase.app/${p}.json`).then((r) => r.json());
const keyFor = (c) => crypto.createHash('sha256').update(`sponsorloop-eigen-code:${c}`).digest('hex').slice(0, 32);
let fails = 0; const ok = (c, l) => { if (!c) fails++; console.log((c ? '✅ ' : '❌ ') + l); };
async function device(b, name, classes) {
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(name, 'PAGEERROR', e.message));
  await p.goto(B); await p.evaluate((cls) => { localStorage.clear(); localStorage.setItem('sponsorloop_intro_seen', 'true'); if (cls) localStorage.setItem('sponsorloop_classes', JSON.stringify(cls)); }, classes);
  await p.reload({ waitUntil: 'networkidle' }); await p.click('text=Ik snap het, later doen', { timeout: 3000 }).catch(() => {});
  return p;
}
const openSync = async (p) => { await p.click('nav >> text=Beheer'); await p.click('[aria-label="Data & Beheer"]'); await p.click('text=Live Sync'); };
const liveCode = (p) => p.$$eval('.w-11.h-14', (x) => x.map((y) => y.textContent).join(''));
const tap = async (p, n) => { await p.click('[aria-label="Sluiten"]').catch(() => {}); await p.click('nav >> text=Tracker'); for (let i = 0; i < n; i++) await p.click('main .counter-btn'); };
(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY } });
  const CODE = 'TEST' + Math.random().toString(36).slice(2, 8).toUpperCase().replace(/[^A-Z0-9]/g, 'X'), KEY = keyFor(CODE);
  // --- Apparaat A: gewone Live Sync, daarna eigen code
  const A = await device(b, 'A');
  await openSync(A); await A.click('text=Start Sync'); await A.waitForSelector('text=/Laatste update: [0-9]/');
  const random = await liveCode(A);
  await A.click('text=Eigen code invullen'); await A.fill('[aria-label="Eigen code"]', 'tijn'); 
  ok(await A.isDisabled('button:has-text("Doorgaan")'), 'Te korte code: Doorgaan uit');
  await A.fill('[aria-label="Eigen code"]', CODE.toLowerCase().replace('TEST', 'test-'));
  ok((await A.inputValue('[aria-label="Eigen code"]')) === CODE, 'Code wordt netjes');
  await A.click('button:has-text("Doorgaan")'); await A.waitForSelector('text=is nog vrij');
  await A.screenshot({ path: 'oc_new.png' });
  await A.click('text=Aanmaken en starten'); await A.waitForSelector(`text=Eigen code ${CODE}`);
  await A.waitForTimeout(2500); await A.screenshot({ path: 'oc_live.png' });
  ok((await liveCode(A)) === random, `Embed-code blijft gelijk (${random})`);
  let ev = await EMU(`events/${KEY}`);
  ok(ev && ev.publicCode === random && ev.data && ev.data.classes.length === 3, 'Event in Firebase met de stand');
  
  // A tikt, stand wordt bewaard
  await tap(A, 5); await A.waitForTimeout(12000);
  ev = await EMU(`events/${KEY}`);
  const tot = (e) => e.data.classes.reduce((t, c) => t + c.laps, 0);
  ok(tot(ev) === 47, `Stand bewaard in Firebase na tikken (${tot(ev)} = 47)`);
  ok((await EMU(`sessions/${random}`)).classes.reduce((t, c) => t + c.laps, 0) === 47, 'Live stand klopt ook');
  // --- Apparaat B, andere gegevens: gaat verder met de eigen code
  const Bp = await device(b, 'B', [{ id: 'x', name: 'Andere klas', laps: 3, color: '#ff0000' }]);
  await openSync(Bp); await Bp.click('text=Eigen code invullen'); await Bp.fill('[aria-label="Eigen code"]', CODE); await Bp.click('button:has-text("Doorgaan")');
  await Bp.waitForSelector('text=gevonden'); await Bp.screenshot({ path: 'oc_found.png' });
  ok(await Bp.isVisible('text=Stand uit Firebase (47)') && await Bp.isVisible('text=Stand van dit apparaat (3)'), 'B ziet beide standen en kan kiezen');
  await Bp.click('text=Stand uit Firebase (47)'); await Bp.waitForSelector(`text=Eigen code ${CODE}`);
  ok((await liveCode(Bp)) === random, 'B live op dezelfde embed-code');
  const bClasses = await Bp.evaluate(() => JSON.parse(localStorage.getItem('sponsorloop_classes')));
  ok(bClasses.length === 3 && bClasses.reduce((t, c) => t + c.laps, 0) === 47, 'B heeft de stand van A geladen');
  await tap(Bp, 2); await Bp.waitForTimeout(3500);
  ok((await EMU(`sessions/${random}`)).classes.reduce((t, c) => t + c.laps, 0) === 49, 'B telt live door (49)');
  // A is overgenomen
  await tap(A, 1); await A.waitForTimeout(4000); await openSync(A); await A.waitForTimeout(1500);
  ok(await A.isVisible('text=/op een ander apparaat gebruikt/'), 'A ziet: code wordt op een ander apparaat gebruikt');
  await A.screenshot({ path: 'oc_denied.png' });
  ok((await EMU(`sessions/${random}`)).classes.reduce((t, c) => t + c.laps, 0) === 49, 'A kan de stand niet meer veranderen');
  // B herlaadt: Verder met eigen code
  await Bp.reload({ waitUntil: 'networkidle' }); await Bp.click('text=Ik snap het, later doen', { timeout: 3000 }).catch(() => {}); await openSync(Bp);
  ok(await Bp.isVisible(`text=Verder met ${CODE}`), 'Na herladen: Verder met eigen code');
  await Bp.click(`text=Verder met ${CODE}`); await Bp.waitForSelector('text=/Laatste update: [0-9]/');
  await tap(Bp, 1); await Bp.waitForTimeout(3500);
  ok((await EMU(`sessions/${random}`)).classes.reduce((t, c) => t + c.laps, 0) === 50, 'B verder na herladen (50)');
  const e = await (await b.newContext({ viewport: { width: 900, height: 640 } })).newPage(); await e.goto(`${B}stream.html?code=${random}&view=embed`); await e.click('text=Bekijk de live stand'); await e.waitForTimeout(5000);
  const et = await e.innerText('body'); ok(/\b50\b/.test(et) && /TOTAAL RONDES/i.test(et), 'Embed toont de stand (50)');
  // Stop: live stand blijft (embed toont laatste stand), stand bewaard
  await openSync(Bp); await Bp.click('text=Stop Sync'); await Bp.waitForTimeout(3000);
  ok(!!(await EMU(`sessions/${random}`)), 'Na Stop blijft de laatste stand zichtbaar voor de embed');
  ok(tot(await EMU(`events/${KEY}`)) === 50, 'Stand bewaard bij Stop (50)');
  // Verkeerde code = nieuw (niet gevonden)
  await Bp.click('text=Andere eigen code invullen'); await Bp.fill('[aria-label="Eigen code"]', CODE + 'X'); await Bp.click('button:has-text("Doorgaan")');
  ok(await Bp.waitForSelector('text=is nog vrij').then(() => true, () => false), 'Andere code: "nog vrij" (andere code geeft geen toegang)');
  await b.close();
  console.log(fails ? `${fails} MISLUKT` : 'ALLES GOED');
})();
