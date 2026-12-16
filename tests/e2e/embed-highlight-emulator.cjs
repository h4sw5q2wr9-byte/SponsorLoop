// Embed: echte doel-% (boven 100) en markering van de klas die net rondes kreeg (emulator + vite preview op 8766).
const { chromium } = require('playwright');
const B = 'http://localhost:8766/';
const DBH = 'sponsorloop-1eb58-default-rtdb.europe-west1.firebasedatabase.app';
const EMU_DB = 'http://127.0.0.1:9000';
const SHOT = process.env.SHOT_DIR || '.';
const put = (p, v) => fetch(`${EMU_DB}/${p}.json?ns=demo-sponsorloop`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
let fails = 0; const ok = (c, l) => { if (!c) fails++; console.log((c ? '✅ ' : '❌ ') + l); };
const NAMES = ['SO 6A, 6B & 6C', 'SO 1-2 + maatjes & 3', 'SO Verticaal, 3/5 & 4', 'SO OKG, MKG & BKG', 'SO 7A, 7B & 5', '3BK & B4', 'B3 & 5T', 'B2 & 4TA', '5BK, 4TB & A3', '3BA & 4/5 A'];
const LAPS = [434, 381, 346, 335, 203, 170, 159, 65, 31, 0];
const COLORS = ['#f59e0b', '#e11d48', '#22c55e', '#6d28d9', '#0e7490', '#06b6d4', '#84cc16', '#3730a3', '#ef4444', '#a855f7'];
const sum = (l) => String(l.reduce((a, c) => a + c, 0));
const arrived = (p, l) => p.waitForFunction((t) => document.getElementById('emTotal').textContent === t, sum(l), { timeout: 15000 });
const session = (laps) => ({ owner: 'x', updatedAt: Date.now(), seenAt: Date.now(), schoolGoal: 1500, classes: NAMES.map((name, i) => ({ name, laps: laps[i], color: COLORS[i] })) });
async function viewer(b, w, h, theme) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' });
  await ctx.route(/firebasedatabase\.app/, async (route) => {
    const u = new URL(route.request().url()); u.searchParams.set('ns', 'demo-sponsorloop');
    const res = await route.fetch({ url: `${EMU_DB}${u.pathname}?${u.searchParams}` });
    await route.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': '*' } });
  });
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.addInitScript(() => { delete window.EventSource; });
  await p.goto(`${B}stream.html?code=HLGHT&view=embed${theme ? `&theme=${theme}` : ''}`);
  await p.click('text=Bekijk de live stand'); await p.waitForSelector('#emList li');
  return p;
}
(async () => {
  const laps = LAPS.slice();
  await put('sessions/HLGHT', session(laps));
  const b = await chromium.launch();
  const D = await viewer(b, 900, 640);
  await D.waitForTimeout(1500);
  ok((await D.textContent('#emPct')) === '142%', `Doel toont ${await D.textContent('#emPct')}`);
  ok(await D.$eval('#emGoalBar', (e) => e.classList.contains('goal-over') && e.style.width === '100%'), 'Balk vol met gloed');
  ok(!(await D.$('.hit')), 'Bij openen nog niets gemarkeerd');
  // klas 9 (onderaan, uit beeld) krijgt 3 rondes
  laps[8] += 3; await put('sessions/HLGHT', session(laps));
  await arrived(D, laps); await D.waitForTimeout(400);
  ok((await D.$eval('.hit', (e) => e.getAttribute('data-name'))) === NAMES[8], 'Gloed op de juiste klas');
  ok((await D.textContent('.plus')) === '+3', '"+3" verschijnt');
  ok(await D.$eval('#emPin', (e) => !e.classList.contains('pin-off') && e.innerText.includes('5BK')), 'Vastgezette regel onderaan (klas uit beeld)');
  await D.screenshot({ path: `${SHOT}/hl_desktop.png` });
  // klas 1 (bovenaan, in beeld): geen vastgezette regel
  laps[0] += 2; await put('sessions/HLGHT', session(laps));
  await arrived(D, laps); await D.waitForTimeout(400);
  ok(await D.$eval('#emPin', (e) => e.classList.contains('pin-off')), 'Klas in beeld: geen vastgezette regel');
  ok(await D.$eval(`li[data-name="${NAMES[0]}"]`, (e) => e.classList.contains('hit')), 'Gloed op klas 1');
  await D.screenshot({ path: `${SHOT}/hl_top.png` });
  // na 6 s zonder nieuwe rondes vervaagt alles
  await D.waitForTimeout(7000);
  ok(!(await D.$('.hit')) && await D.$eval('#emPin', (e) => e.classList.contains('pin-off')), 'Na 6 s vervaagd');
  // tellen ongewijzigd: totaal klopt
  ok((await D.textContent('#emTotal')) === String(laps.reduce((a, c) => a + c, 0)), 'Totaal klopt');
  await D.close();
  // telefoon, donker
  const P = await viewer(b, 375, 600, 'dark'); await P.waitForTimeout(1500);
  laps[9] += 4; await put('sessions/HLGHT', session(laps));
  await arrived(P, laps); await P.waitForTimeout(300);
  ok(await P.$eval('#emPin', (e) => !e.classList.contains('pin-off') && e.innerText.includes('3BA')), 'Telefoon: vastgezette regel');
  await P.screenshot({ path: `${SHOT}/hl_phone.png` });
  await b.close(); console.log(fails ? `${fails} fout` : 'Alles goed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.message.split('\n')[0]); process.exit(1); });
