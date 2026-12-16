import { useState } from 'react';
import { Cloud, Radio } from 'lucide-react';
import { getAuth } from '../lib/firebaseAuth.js';
import {
  MAX_LEN, cleanOwnCode, validOwnCode, ownCodeSupported, keyFor, fetchEvent, claim, saveData, fromCloud, totalLaps,
} from '../lib/ownCode.js';

const btn = 'font-bold transition-all active:scale-95 flex items-center justify-center gap-2 w-full rounded-2xl py-3 disabled:opacity-50 disabled:active:scale-100';
const primary = `${btn} bg-blue-600 text-white hover:bg-blue-700 shadow-lg shadow-blue-200 dark:shadow-blue-900/20`;
const secondary = `${btn} bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600`;
const smallLink = 'w-full mt-3 text-sm font-bold text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400';

const klassen = (n) => `${n} ${n === 1 ? 'klas' : 'klassen'}`;
const when = (t) => (t ? new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const errorText = (e) => (e && e.notFound ? 'Deze code bestaat niet. Controleer de code in Beheer.'
  : e && e.denied ? 'Dat lukte niet: Firebase weigerde het. Probeer het opnieuw.'
    : navigator.onLine === false ? 'Geen internet. Probeer het opnieuw zodra je verbinding hebt.' : 'Live Sync is even niet bereikbaar. Probeer het zo opnieuw.');

/**
 * Code invullen: meedoen met een code die in Beheer is gemaakt.
 * De stand wordt dan ook in Firebase bewaard en de embed houdt altijd dezelfde code.
 */
export default function OwnCodePanel({ sync, classes, goal, onLoadData, onDone, onCancel }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState(null); // { code, key, event, cloud }
  const code = cleanOwnCode(input);
  const localTotal = totalLaps(classes);

  if (!ownCodeSupported()) {
    return <p className="text-sm text-center text-slate-500 dark:text-slate-400 font-medium mb-4">Deze browser kan geen code gebruiken. Probeer een andere browser.</p>;
  }

  const run = async (fn) => {
    setError(''); setBusy(true);
    try { await fn(); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };

  // 1. Code opzoeken
  const lookUp = (e) => {
    e.preventDefault();
    if (!validOwnCode(code)) return;
    run(async () => {
      const key = await keyFor(code);
      const event = await fetchEvent(key);
      if (!event || !event.code || !event.publicCode) { const err = new Error('niet gevonden'); err.notFound = true; throw err; }
      setFound({ code, key, event, cloud: fromCloud(event.data) });
    });
  };

  // 2. Meedoen: met de stand uit Firebase, of met die van dit apparaat
  const join = (useCloud) => run(async () => {
    const auth = await getAuth();
    await claim(found.key, auth);
    if (useCloud) onLoadData(found.cloud.classes, found.cloud.goal);
    else await saveData(found.key, auth, classes, goal);
    await sync.start(false, { code: found.code, key: found.key, publicCode: found.event.publicCode, name: found.event.name || '' });
    onDone();
  });

  if (found) {
    const { cloud, event } = found;
    const cloudTotal = totalLaps(cloud.classes);
    const hasCloud = cloud.classes.length > 0;
    const same = JSON.stringify(cloud.classes.map((c) => [c.name, c.laps])) === JSON.stringify(classes.map((c) => [c.name, c.laps]));
    const choose = hasCloud && !same && localTotal > 0; // dit apparaat heeft andere gegevens: laten kiezen
    return (
      <div>
        <Header title={event.name || found.code} sub={event.name ? found.code : ''} />
        <p className="text-sm text-center text-slate-500 dark:text-slate-400 font-medium mb-5">
          {hasCloud
            ? <>In Firebase: {klassen(cloud.classes.length)}, {cloudTotal} rondes{cloud.updatedAt ? ` (${when(cloud.updatedAt)})` : ''}.
              {choose && ` Op dit apparaat: ${klassen(classes.length)}, ${localTotal} rondes. Welke stand wil je gebruiken?`}</>
            : <>Nog geen stand bewaard. De stand van dit apparaat ({klassen(classes.length)}, {localTotal} rondes) wordt gebruikt.</>}
        </p>
        <Error text={error} />
        <div className="flex flex-col gap-3">
          {hasCloud ? (
            <button type="button" disabled={busy} onClick={() => join(true)} className={primary}>
              <Cloud size={18} /> {busy ? 'Bezig…' : choose ? `Stand uit Firebase (${cloudTotal})` : 'Verder met deze stand'}
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => join(false)} className={primary}><Radio size={18} /> {busy ? 'Bezig…' : 'Verbinden en starten'}</button>
          )}
          {choose && (
            <button type="button" disabled={busy} onClick={() => join(false)} className={secondary}>Stand van dit apparaat ({localTotal})</button>
          )}
          <button type="button" onClick={() => { setFound(null); setError(''); }} className={secondary}>Terug</button>
        </div>
        {choose && <p className="text-xs text-center text-slate-400 dark:text-slate-500 font-medium mt-3">De andere stand wordt overschreven. Twijfel je? Exporteer eerst een backup.</p>}
      </div>
    );
  }

  return (
    <form onSubmit={lookUp}>
      <Header title="Code invullen" />
      <p className="text-sm text-center text-slate-500 dark:text-slate-400 font-medium mb-4">
        Vul de code in die in Beheer is gemaakt. De stand wordt dan veilig bewaard en de embed houdt altijd dezelfde code.
      </p>
      <input autoFocus value={input} maxLength={MAX_LEN} placeholder="Code" autoComplete="off" autoCapitalize="characters" spellCheck={false}
        aria-label="Code" onChange={(e) => setInput(cleanOwnCode(e.target.value))}
        className="w-full text-center font-black tracking-[0.15em] bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-2xl px-3 py-3 text-lg text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500 placeholder:font-bold placeholder:tracking-normal mb-3" />
      <Error text={error} />
      <button type="submit" disabled={!validOwnCode(code) || busy} className={primary}>{busy ? 'Zoeken…' : 'Doorgaan'}</button>
      <button type="button" onClick={onCancel} className={smallLink}>Annuleren</button>
    </form>
  );
}

function Header({ title, sub }) {
  return (
    <div className="text-center mb-3">
      <div className="inline-flex bg-blue-50 dark:bg-blue-900/30 p-3 rounded-full text-blue-600 dark:text-blue-400 mb-2"><Cloud size={24} /></div>
      <h3 className="text-lg font-black text-slate-900 dark:text-white break-all">{title}</h3>
      {sub && <p className="text-xs font-bold tracking-widest text-slate-400">{sub}</p>}
    </div>
  );
}

function Error({ text }) {
  return text ? <p className="text-sm text-center font-bold text-red-600 dark:text-red-400 mb-3">{text}</p> : null;
}
