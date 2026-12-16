import { useCallback, useEffect, useRef, useState } from 'react';
import { buildRefresh, buildUpdate, FirebaseUnavailable, newCode, sessionUrl } from '../lib/firebase.js';
import { getAuth } from '../lib/firebaseAuth.js';
import { KEYS, read, write } from '../lib/storage.js';
import { markLive, takeResume } from '../lib/reload.js';
import { claim, saveData, toCloud } from '../lib/ownCode.js';

const HEARTBEAT_MS = 30000; // stream-pagina ziet zo dat de tracker nog actief is
const RETRY_MS = 3000;
const BATCH_MS = 2000; // wijzigingen 2 seconden verzamelen en dan samen versturen
const FULL_EVERY = 10; // elke 10e hartslag (5 min) alle aantallen opnieuw sturen (zonder namen): verschillen herstellen zich
const RETRY_UNAVAILABLE_MS = 30000; // Firebase weigert: rustig opnieuw proberen
const FORGOTTEN_AFTER_MS = 24 * 60 * 60 * 1000; // vergeten code na een dag opruimen
const BACKUP_MS = 10000; // ingevulde code: de stand hooguit elke 10 s in Firebase bewaren
const OWN_KEY = 'sponsorloop_own_code'; // { code, key, publicCode } van de code (uit Beheer) op dit apparaat

const loadOwn = () => { try { const o = JSON.parse(read(OWN_KEY) || 'null'); return o && o.key && o.publicCode ? o : null; } catch { return null; } };

/** Verwijdert een code uit Firebase (alleen mogelijk voor de eigen tracker). */
function removeCode(c) {
  return getAuth()
    .then((auth) => fetch(sessionUrl(c, auth && auth.token, true), { method: 'DELETE' }))
    .catch(() => {});
}

/**
 * Live Sync: stuurt klassen + doel naar Firebase zolang sync aan staat.
 * Staat bij het openen altijd uit; de vorige code wordt onthouden om te hervatten.
 */
export function useLiveSync(classes, goal) {
  const [code, setCode] = useState(null);
  const [own, setOwn] = useState(loadOwn); // ingevulde code op dit apparaat (of null)
  const [backupAt, setBackupAt] = useState(0); // laatste keer dat de stand in Firebase bewaard is
  const [prevCode, setPrevCode] = useState(() => {
    // Code van meer dan een dag geleden die nooit gestopt is? Stil opruimen (niet bij een ingevulde code).
    const old = read(KEYS.liveCode);
    const seen = Number(read(KEYS.liveSeen)) || 0;
    const o = loadOwn();
    if (old && Date.now() - seen > FORGOTTEN_AFTER_MS && !(o && o.publicCode === old)) {
      removeCode(old);
      write(KEYS.liveCode, null);
      write(KEYS.liveSeen, null);
      return null;
    }
    return old;
  });
  const [status, setStatus] = useState('idle'); // idle | sending | ok | error | denied | unavailable
  const [lastOkAt, setLastOkAt] = useState(0);
  const latest = useRef({ classes, goal });
  const retry = useRef(null);
  const lastSent = useRef(null); // wat Firebase nu heeft, om alleen wijzigingen te sturen

  latest.current = { classes, goal };

  // Altijd maar één upload tegelijk, op volgorde: zo kan een trage oudere upload nooit een
  // nieuwere stand overschrijven. Komt er tijdens een upload iets bij, dan volgt direct een nieuwe.
  const busy = useRef(false);
  const again = useRef(null); // { target, force } die nog moet

  const send = useCallback(async (target, force = false) => {
    clearTimeout(retry.current);
    if (!target) return;
    if (busy.current) {
      const queued = again.current && again.current.force;
      // 'alles opnieuw' (true) gaat altijd voor op 'verversen' ('refresh')
      again.current = { target, force: force === true || queued === true ? true : (force || queued) };
      return;
    }
    busy.current = true;
    try { await upload(target, force); } finally {
      busy.current = false;
      const next = again.current;
      again.current = null;
      if (next) send(next.target, next.force);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (target, force) => {
    const { classes: cl, goal: g } = latest.current;
    const prev = !force && lastSent.current && lastSent.current.code === target ? lastSent.current : null;
    const update = force === 'refresh'
      ? buildRefresh(lastSent.current && lastSent.current.code === target ? lastSent.current : null, cl, g, Date.now())
      : buildUpdate(prev, cl, g, Date.now());
    if (!update) return; // niets nieuws
    try {
      const auth = await getAuth(); // null als inloggen uit staat
      if (auth && update.full) update.body.owner = auth.uid;
      const res = await fetch(sessionUrl(target, auth && auth.token, true), {
        method: update.full ? 'PUT' : 'PATCH',
        body: JSON.stringify(update.body),
      });
      if (res.status === 401 && auth) {
        lastSent.current = null;
        // Kleine update geweigerd? Dan is de code in Firebase waarschijnlijk opgeruimd: alles opnieuw sturen.
        if (!update.full) { again.current = { target, force: true }; return; }
        setStatus('denied'); return; // volledige upload geweigerd: code is van een ander apparaat
      }
      if (!res.ok) throw new FirebaseUnavailable(res.status);
      lastSent.current = { code: target, ...update.snapshot };
      setStatus('ok');
      setLastOkAt(Date.now());
      write(KEYS.liveSeen, String(Date.now()));
    } catch (e) {
      lastSent.current = null; // volgende keer alles opnieuw sturen
      const unavailable = !!(e && e.unavailable);
      setStatus(unavailable ? 'unavailable' : 'error');
      retry.current = setTimeout(() => send(target, true), unavailable ? RETRY_UNAVAILABLE_MS : RETRY_MS);
    }
  };

  // Bundelen: bij de eerste wijziging start een timer van BATCH_MS. Alles wat in die tijd
  // gebeurt (meerdere tikken, meerdere klassen) gaat samen in één bericht. De timer wordt
  // niet verlengd, dus ook bij heel snel doortikken gaat er minstens elke 2 s een update uit.
  const batch = useRef(null);
  useEffect(() => {
    if (!code || batch.current) return;
    const first = !(lastSent.current && lastSent.current.code === code); // net gestart: meteen sturen
    batch.current = setTimeout(() => { batch.current = null; send(code); }, first ? 0 : BATCH_MS);
  }, [classes, goal, code, send]);
  useEffect(() => () => { clearTimeout(batch.current); batch.current = null; }, [code]);

  // Hartslag: alleen een tijdstip (klein), zodat de stream weet dat de tracker actief is.
  // Mislukt het, dan wordt de hele stand opnieuw verstuurd.
  useEffect(() => {
    if (!code) return undefined;
    let beats = 0;
    const beat = () => ((beats += 1) % FULL_EVERY === 0 ? send(code, 'refresh') : getAuth()
      .then((auth) => fetch(sessionUrl(code, auth && auth.token, true), { method: 'PATCH', body: JSON.stringify({ seenAt: Date.now() }) }))
      .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); setStatus('ok'); setLastOkAt(Date.now()); write(KEYS.liveSeen, String(Date.now())); })
      .catch(() => send(code, true)));
    const t = setInterval(beat, HEARTBEAT_MS);
    return () => clearInterval(t);
  }, [code, send]);

  // ---------- ingevulde code: de stand ook bewaren in Firebase ----------
  const backupTimer = useRef(null);
  const lastBackup = useRef(''); // wat er al bewaard is (om niet onnodig te sturen)
  const backup = useCallback(async () => {
    clearTimeout(backupTimer.current);
    backupTimer.current = null;
    const o = ownRef.current;
    if (!o) return;
    const { classes: cl, goal: g } = latest.current;
    const snap = JSON.stringify(toCloud(cl, g, 0));
    if (snap === lastBackup.current) return;
    try {
      await saveData(o.key, await getAuth(), cl, g);
      lastBackup.current = snap;
      setBackupAt(Date.now());
    } catch (e) {
      if (e && e.denied) { if (ownRef.current) setStatus('denied'); return; } // een ander apparaat heeft de code overgenomen
      backupTimer.current = setTimeout(backup, 15000); // geen internet e.d.: later opnieuw
    }
  }, []);
  const ownRef = useRef(own);
  ownRef.current = code ? own : null; // alleen bewaren zolang Live Sync aan staat
  useEffect(() => {
    if (!code || !own || backupTimer.current) return;
    backupTimer.current = setTimeout(backup, lastBackup.current ? BACKUP_MS : 0);
  }, [classes, goal, code, own, backup]);
  useEffect(() => () => clearTimeout(backupTimer.current), []);

  /**
   * start(false) = nieuwe code, start(true) = verder met de vorige code (of de ingevulde code),
   * start(false, own) = beginnen met een code die net is ingevuld (en al is opgehaald).
   */
  const start = useCallback(async (reuse = false, newOwn = null) => {
    const o = newOwn || (reuse ? own : null);
    const c = o ? o.publicCode : (reuse && prevCode ? prevCode : newCode());
    const prevIsOwn = own && own.publicCode === prevCode;
    if (prevCode && prevCode !== c && !prevIsOwn) removeCode(prevCode); // oude code van dit apparaat opruimen
    setOwn(o);
    write(OWN_KEY, o ? JSON.stringify(o) : null);
    lastSent.current = null;
    lastBackup.current = '';
    clearTimeout(backupTimer.current); backupTimer.current = null;
    write(KEYS.liveCode, c);
    write(KEYS.liveSeen, String(Date.now()));
    setPrevCode(c);
    setStatus('sending');
    if (o && !newOwn) {
      // Verder met de ingevulde code: dit apparaat wordt (weer) het apparaat dat telt
      try { await claim(o.key, await getAuth()); } catch { /* dan volgt vanzelf een melding */ }
    }
    setCode(c);
    markLive(true);
  }, [prevCode, own]);

  // Automatisch herladen na een update terwijl Live Sync aan stond? Dan meteen verder met dezelfde code.
  useEffect(() => { if (prevCode && takeResume()) start(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = useCallback(() => {
    clearTimeout(retry.current);
    if (own && code === own.publicCode) backup(); // ingevulde code: laatste stand bewaren; de embed blijft hem tonen
    else if (code) removeCode(code);
    write(KEYS.liveCode, null);
    write(KEYS.liveSeen, null);
    setPrevCode(null);
    setCode(null);
    setStatus('idle');
    markLive(false);
  }, [code, own, backup]);

  /** Ingevulde code op dit apparaat vergeten (de gegevens in Firebase blijven bestaan). */
  const forgetOwn = useCallback(() => { setOwn(null); write(OWN_KEY, null); }, []);

  return { code, prevCode, status, lastOkAt, start, stop, own, backupAt, forgetOwn };
}
