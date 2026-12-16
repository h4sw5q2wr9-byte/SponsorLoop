import { useState } from 'react';
import { Cloud, Radio } from 'lucide-react';
import { newCode } from '../lib/firebase.js';
import { getAuth } from '../lib/firebaseAuth.js';
import {
  MIN_LEN, MAX_LEN, cleanOwnCode, validOwnCode, ownCodeSupported, keyFor, fetchEvent, claim, createEvent, link,
  saveData, fromCloud, totalLaps,
} from '../lib/ownCode.js';

const btn = 'font-bold transition-all active:scale-95 flex items-center justify-center gap-2 w-full rounded-2xl py-3 disabled:opacity-50 disabled:active:scale-100';
const primary = `${btn} bg-blue-600 text-white hover:bg-blue-700 shadow-lg shadow-blue-200 dark:shadow-blue-900/20`;
const secondary = `${btn} bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600`;
const link_ = 'w-full mt-3 text-sm font-bold text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400';

const klassen = (n) => `${n} ${n === 1 ? 'klas' : 'klassen'}`;
const when = (t) => (t ? new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const errorText = (e) => (e && e.denied
  ? 'Dat lukte niet: Firebase weigerde het. Probeer het opnieuw of kies een andere code.'
  : navigator.onLine === false ? 'Geen internet. Probeer het opnieuw zodra je verbinding hebt.' : 'Live Sync is even niet bereikbaar. Probeer het zo opnieuw.');

/**
 * Eigen code invullen: je gegevens worden veilig in Firebase bewaard, en de embed krijgt een vaste code.
 * Stappen: code typen → (nieuw) aanmaken, of (bestaat al) kiezen welke stand je wilt gebruiken.
 */
export default function OwnCodePanel({ sync, classes, goal, onLoadData, onDone, onCancel }) {
  const [input, setInput] = useState('');
  const [step, setStep] = useState('enter'); // enter | busy | new | found
  const [error, setError] = useState('');
  const [found, setFound] = useState(null); // { key, event, cloud }
  const ownCode = cleanOwnCode(input);
  const localTotal = totalLaps(classes);

  if (!ownCodeSupported()) {
    return <p className="text-sm text-center text-slate-500 dark:text-slate-400 font-medium mb-4">Deze browser kan geen eigen code gebruiken. Probeer een andere browser.</p>;
  }

  const go = async (fn) => {
    setError(''); const back = step; setStep('busy');
    try { await fn(); } catch (e) { setError(errorText(e)); setStep(back); }
  };

  // 1. Code opzoeken
  const lookUp = (e) => {
    e.preventDefault();
    if (!validOwnCode(ownCode)) return;
    go(async () => {
      const key = await keyFor(ownCode);
      const event = await fetchEvent(key);
      if (event && event.publicCode) {
        setFound({ key, event, cloud: fromCloud(event.data) });
        setStep('found');
      } else { setFound({ key }); setStep('new'); }
    });
  };

  // 2a. Nieuwe eigen code: de gegevens van dit apparaat bewaren. De huidige Live Sync-code wordt de vaste code.
  const create = () => go(async () => {
    const auth = await getAuth();
    const publicCode = sync.code || sync.prevCode || newCode();
    await createEvent(found.key, auth, publicCode, classes, goal);
    await sync.start(false, { code: ownCode, key: found.key, publicCode });
    onDone();
  });

  // 2b. Bestaande eigen code: verder met de stand uit Firebase, of met die van dit apparaat.
  const join = (useCloud) => go(async () => {
    const auth = await getAuth();
    await claim(found.key, auth);
    const { publicCode } = found.event;
    await link(found.key, auth, publicCode); // voor de zekerheid (bestaat meestal al)
    if (useCloud) onLoadData(found.cloud.classes, found.cloud.goal);
    else await saveData(found.key, auth, classes, goal);
    await sync.start(false, { code: ownCode, key: found.key, publicCode });
    onDone();
  });

  if (step === 'new' || (step === 'busy' && found && !found.event)) {
    return (
      <div>
        <Header text={`Code ${ownCode} is nog vrij`} />
        <p className="text-sm text-center text-slate-500 dark:text-slate-400 font-medium mb-5">
          Je klassen en rondes ({localTotal} rondes) worden onder deze code bewaard in Firebase. Onthoud hem goed:
          wie hem kent, kan de stand aanpassen.
        </p>
        <Error text={error} />
        <div className="flex flex-col gap-3">
          <button type="button" disabled={step === 'busy'} onClick={create} className={primary}><Radio size={18} /> {step === 'busy' ? 'Bezig…' : 'Aanmaken en starten'}</button>
          <button type="button" onClick={() => { setStep('enter'); setError(''); setFound(null); }} className={secondary}>Terug</button>
        </div>
      </div>
    );
  }

  if (step === 'found' || (step === 'busy' && found && found.event)) {
    const { cloud } = found;
    const cloudTotal = totalLaps(cloud.classes);
    const same = JSON.stringify(cloud.classes.map((c) => [c.name, c.laps])) === JSON.stringify(classes.map((c) => [c.name, c.laps]));
    const choose = !same && localTotal > 0; // dit apparaat heeft andere gegevens: laten kiezen
    return (
      <div>
        <Header text={`Code ${ownCode} gevonden`} />
        <p className="text-sm text-center text-slate-500 dark:text-slate-400 font-medium mb-5">
          In Firebase: {klassen(cloud.classes.length)}, {cloudTotal} rondes{cloud.updatedAt ? ` (${when(cloud.updatedAt)})` : ''}.
          {choose && ` Op dit apparaat: ${klassen(classes.length)}, ${localTotal} rondes. Welke stand wil je gebruiken?`}
        </p>
        <Error text={error} />
        <div className="flex flex-col gap-3">
          <button type="button" disabled={step === 'busy'} onClick={() => join(true)} className={primary}>
            <Cloud size={18} /> {step === 'busy' ? 'Bezig…' : choose ? `Stand uit Firebase (${cloudTotal})` : 'Verder met deze stand'}
          </button>
          {choose && (
            <button type="button" disabled={step === 'busy'} onClick={() => join(false)} className={secondary}>Stand van dit apparaat ({localTotal})</button>
          )}
          <button type="button" onClick={() => { setStep('enter'); setError(''); setFound(null); }} className={secondary}>Terug</button>
        </div>
        {choose && <p className="text-xs text-center text-slate-400 dark:text-slate-500 font-medium mt-3">De andere stand wordt overschreven. Twijfel je? Exporteer eerst een backup.</p>}
      </div>
    );
  }

  return (
    <form onSubmit={lookUp}>
      <Header text="Eigen code" />
      <p className="text-sm text-center text-slate-500 dark:text-slate-400 font-medium mb-4">
        Je stand wordt veilig in Firebase bewaard en de embed houdt altijd dezelfde code. Op een ander apparaat vul je
        gewoon dezelfde code in.
      </p>
      <input autoFocus value={input} maxLength={MAX_LEN} placeholder="Bijv. TIJN2026" autoComplete="off" autoCapitalize="characters" spellCheck={false}
        aria-label="Eigen code" onChange={(e) => setInput(cleanOwnCode(e.target.value))}
        className="w-full text-center font-black tracking-[0.15em] bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-2xl px-3 py-3 text-lg text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500 placeholder:font-bold placeholder:tracking-normal" />
      <p className="text-xs text-center text-slate-400 dark:text-slate-500 font-medium my-2">Minstens {MIN_LEN} letters of cijfers. Kies iets wat anderen niet raden.</p>
      <Error text={error} />
      <div className="flex flex-col gap-3">
        <button type="submit" disabled={!validOwnCode(ownCode) || step === 'busy'} className={primary}>{step === 'busy' ? 'Zoeken…' : 'Doorgaan'}</button>
      </div>
      <button type="button" onClick={onCancel} className={link_}>Annuleren</button>
    </form>
  );
}

function Header({ text }) {
  return (
    <div className="text-center mb-3">
      <div className="inline-flex bg-blue-50 dark:bg-blue-900/30 p-3 rounded-full text-blue-600 dark:text-blue-400 mb-2"><Cloud size={24} /></div>
      <h3 className="text-lg font-black text-slate-900 dark:text-white break-all">{text}</h3>
    </div>
  );
}

function Error({ text }) {
  return text ? <p className="text-sm text-center font-bold text-red-600 dark:text-red-400 mb-3">{text}</p> : null;
}
