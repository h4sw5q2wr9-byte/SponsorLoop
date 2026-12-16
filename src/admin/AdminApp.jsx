import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Check, ChevronDown, Copy, ExternalLink, LogOut, Pencil, Plus, Radio, RefreshCw, Shield, Shuffle, Trash2, Unplug } from 'lucide-react';
import Modal, { ModalHeader } from '../components/Modal.jsx';
import { getAdminAuth, sendReset, signIn, signOut, signUp } from '../lib/adminAuth.js';
import { cleanOwnCode, validOwnCode, MIN_LEN, MAX_LEN, ownCodeSupported } from '../lib/ownCode.js';
import { standings } from '../lib/standings.js';
import { adoptSession, createEvent, deleteEvent, deleteSession, ensureAdmin, loadAll, randomCode, releaseDevice, renameEvent } from './api.js';
import { startAutoUpdate } from './autoUpdate.js';

const btn = 'font-bold transition-all active:scale-95 inline-flex items-center justify-center gap-2 rounded-2xl disabled:opacity-50 disabled:active:scale-100';
const C = {
  primary: `${btn} px-4 py-3 bg-blue-600 text-white hover:bg-blue-700 shadow-lg shadow-blue-200 dark:shadow-blue-900/20`,
  secondary: `${btn} px-4 py-3 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600`,
  small: `${btn} px-3 py-2 text-sm bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600`,
  danger: `${btn} px-3 py-2 text-sm bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40`,
  input: 'w-full bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-2xl px-4 py-3 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500',
  card: 'bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 rounded-[2rem] shadow-sm',
};
const LIVE_MS = 75000; // zelfde als de stream-pagina
const POLL_MS = 5000;
const streamBase = () => new URL('../stream.html', location.href).href;
const embedSnippet = (pc) => `<iframe src="${streamBase()}?code=${pc}&view=embed" title="Sponsorloop live stand" loading="lazy" style="display:block;width:100%;max-width:900px;height:640px;margin:0 auto;border:0;border-radius:16px"></iframe>`;
const clock = (t) => (t ? new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
const time = (t) => (t ? new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const copyText = async (t) => { try { await navigator.clipboard.writeText(t); } catch { window.prompt('Kopieer:', t); } };

export default function AdminApp() {
  const [phase, setPhase] = useState('loading'); // loading | login | noaccess | ready
  const [auth, setAuth] = useState(null);
  const [error, setError] = useState('');

  const enter = useCallback(async (a) => {
    if (!a) { setPhase('login'); return; }
    setAuth(a);
    try { setPhase((await ensureAdmin(a)) ? 'ready' : 'noaccess'); } catch { setError('Firebase is niet bereikbaar. Probeer het opnieuw.'); setPhase('login'); }
  }, []);

  useEffect(() => { getAdminAuth().then(enter, () => { setError('Geen verbinding.'); setPhase('login'); }); }, [enter]);

  const logout = () => { signOut(); setAuth(null); setPhase('login'); };

  if (phase === 'loading') return <Center><p className="text-slate-400 font-bold">Laden…</p></Center>;
  if (phase === 'login') return <Login onIn={enter} initialError={error} />;
  if (phase === 'noaccess') {
    return (
      <Center>
        <div className={`${C.card} p-6 max-w-sm text-center`}>
          <Shield className="mx-auto text-orange-500 mb-3" size={32} />
          <h1 className="text-xl font-black mb-2">Geen toegang</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mb-5">Dit account ({auth && auth.email}) is geen beheerder.</p>
          <button type="button" onClick={logout} className={`${C.secondary} w-full`}><LogOut size={18} /> Uitloggen</button>
        </div>
      </Center>
    );
  }
  return <Dashboard auth={auth} onLogout={logout} />;
}

function Center({ children }) {
  return <div className="min-h-screen flex items-center justify-center p-4">{children}</div>;
}

// ---------------- Inloggen ----------------
function Login({ onIn, initialError }) {
  const [mode, setMode] = useState('login'); // login | signup | reset
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError || '');
  const [note, setNote] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setNote(''); setBusy(true);
    try {
      if (mode === 'reset') { await sendReset(email.trim()); setNote('Als dit e-mailadres een account heeft, staat er nu een mail klaar om je wachtwoord te wijzigen.'); setMode('login'); }
      else {
        const s = mode === 'signup' ? await signUp(email.trim(), password) : await signIn(email.trim(), password);
        await onIn({ token: s.idToken, uid: s.uid, email: s.email });
      }
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  const title = { login: 'Beheer', signup: 'Account aanmaken', reset: 'Wachtwoord vergeten' }[mode];
  return (
    <Center>
      <form onSubmit={submit} className={`${C.card} p-6 w-full max-w-sm`}>
        <div className="text-center mb-5">
          <div className="inline-flex p-4 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 mb-3"><Shield size={28} /></div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">{title}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">
            {mode === 'signup' ? 'Alleen de allereerste keer: dit account wordt de beheerder.' : mode === 'reset' ? 'Je krijgt een mail om een nieuw wachtwoord te kiezen.' : 'Sponsorloop Tracker'}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <input className={C.input} type="email" autoComplete="username" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="E-mail" />
          {mode !== 'reset' && (
            <input className={C.input} type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder={mode === 'signup' ? 'Wachtwoord (minstens 8 tekens)' : 'Wachtwoord'}
              value={password} onChange={(e) => setPassword(e.target.value)} required aria-label="Wachtwoord" />
          )}
          {error && <p className="text-sm text-center font-bold text-red-600 dark:text-red-400">{error}</p>}
          {note && <p className="text-sm text-center font-bold text-green-600 dark:text-green-400">{note}</p>}
          <button type="submit" disabled={busy} className={`${C.primary} w-full`}>
            {busy ? 'Bezig…' : mode === 'signup' ? 'Account aanmaken' : mode === 'reset' ? 'Mail versturen' : 'Inloggen'}
          </button>
        </div>
        <div className="flex justify-between mt-4 text-sm font-bold text-slate-400 dark:text-slate-500">
          {mode === 'login' ? (
            <>
              <button type="button" className="hover:text-blue-600" onClick={() => { setMode('reset'); setError(''); }}>Wachtwoord vergeten?</button>
              <button type="button" className="hover:text-blue-600" onClick={() => { setMode('signup'); setError(''); }}>Eerste keer?</button>
            </>
          ) : (
            <button type="button" className="hover:text-blue-600" onClick={() => { setMode('login'); setError(''); }}>Terug naar inloggen</button>
          )}
        </div>
      </form>
    </Center>
  );
}

// ---------------- Overzicht ----------------
function Dashboard({ auth, onLogout }) {
  const [all, setAll] = useState(null); // { codes, loose }
  const [tab, setTab] = useState('codes'); // codes | live
  const [lastOk, setLastOk] = useState(0);
  const [busy, setBusy] = useState(false);
  const [adopting, setAdopting] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [toast, setToast] = useState('');
  const [, tick] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const a = (await getAdminAuth()) || auth;
      setAll(await loadAll(a));
      setLastOk(Date.now());
      setError('');
    } catch (e) {
      setError(e && e.denied ? 'Je sessie is verlopen. Log opnieuw in.' : 'Kan Firebase niet bereiken. Opnieuw proberen…');
    }
  }, [auth]);

  useEffect(() => startAutoUpdate(), []);
  const refreshNow = async () => { setBusy(true); await refresh(); setBusy(false); };
  useEffect(() => {
    refresh();
    const t = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    const vis = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', vis);
    const c = setInterval(() => tick((n) => n + 1), 15000); // "live" actueel houden
    return () => { clearInterval(t); clearInterval(c); document.removeEventListener('visibilitychange', vis); };
  }, [refresh]);

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 1600); };
  const act = async (fn, okMsg) => {
    try { const a = (await getAdminAuth()) || auth; await fn(a); if (okMsg) flash(okMsg); refresh(); }
    catch { flash('Dat lukte niet. Probeer het opnieuw.'); }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 sm:py-10">
      <header className="flex items-center justify-between gap-3 mb-6">
        <div className="min-w-0">
          <h1 className="text-3xl font-black text-slate-900 dark:text-white">Beheer</h1>
          <p className="text-sm text-slate-400 font-medium truncate">{auth.email}</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button type="button" onClick={() => setCreating(true)} className={C.primary}><Plus size={18} /> <span>Nieuwe code</span></button>
          <button type="button" onClick={onLogout} className={C.secondary} aria-label="Uitloggen" title="Uitloggen"><LogOut size={18} /></button>
        </div>
      </header>

      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="inline-flex p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
          {[['codes', 'Codes', all && all.codes.length], ['live', 'Alle Live Sync', all && all.loose && all.loose.length]].map(([id, label, n]) => (
            <button key={id} type="button" onClick={() => setTab(id)}
              className={`px-4 py-2 rounded-xl text-sm font-bold ${tab === id ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}>
              {label}{n ? <span className="ml-1.5 text-slate-400">{n}</span> : null}
            </button>
          ))}
        </div>
        <button type="button" onClick={refreshNow} className="inline-flex items-center gap-2 text-xs font-bold text-slate-400 hover:text-blue-600" title="Nu verversen">
          <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
          <span className="hidden sm:inline">Automatisch bijgewerkt</span> {clock(lastOk)}
        </button>
      </div>

      {error && <p className="mb-4 rounded-2xl px-4 py-3 text-sm font-bold bg-orange-50 dark:bg-orange-900/20 text-orange-800 dark:text-orange-200">{error}</p>}

      {all === null ? (
        <p className="text-center text-slate-400 font-bold py-10">Laden…</p>
      ) : tab === 'codes' ? (
        all.codes.length === 0 ? (
          <div className={`${C.card} p-8 text-center`}>
            <Radio className="mx-auto text-blue-500 mb-3" size={32} />
            <h2 className="text-xl font-black mb-1">Nog geen codes</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mb-5">Maak een code. Vul die daarna in de tracker in bij Live Sync → Code invullen. Of zet een lopende Live Sync om onder <i>Alle Live Sync</i>.</p>
            <button type="button" onClick={() => setCreating(true)} className={C.primary}><Plus size={18} /> Nieuwe code</button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {all.codes.map((e) => (
              <EventCard key={e.key} e={e}
                onCopy={(text, msg) => { copyText(text); flash(msg); }}
                onRename={() => setRenaming(e)}
                onRelease={() => act((a) => releaseDevice(a, e.key), 'Telapparaat losgekoppeld')}
                onDelete={() => setDeleting(e)} />
            ))}
          </div>
        )
      ) : all.loose === null ? (
        <div className={`${C.card} p-6 text-center text-sm font-medium text-slate-500 dark:text-slate-400`}>
          Firebase geeft deze lijst nog niet vrij. Plak de nieuwste regels (<code>docs/firebase-rules.json</code>) bij Realtime Database → Rules.
        </div>
      ) : all.loose.length === 0 ? (
        <div className={`${C.card} p-8 text-center`}>
          <Radio className="mx-auto text-slate-400 mb-3" size={32} />
          <h2 className="text-xl font-black mb-1">Geen losse Live Sync</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">Hier staat elke Live Sync die zonder code uit Beheer is gestart.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium px-1">Live Sync die zonder code uit Beheer is gestart. Met <b>Maak Beheer-code</b> komt hij bij je codes; de embed-code blijft hetzelfde en het apparaat telt gewoon door.</p>
          {all.loose.map((x) => (
            <SessionCard key={x.publicCode} x={x}
              onCopy={(text, msg) => { copyText(text); flash(msg); }}
              onAdopt={() => setAdopting(x)}
              onDelete={() => setRemoving(x)} />
          ))}
        </div>
      )}

      <AdoptModal x={adopting} onClose={() => setAdopting(null)} auth={auth}
        onDone={(code) => { setAdopting(null); setTab('codes'); flash(`Code ${code} gemaakt`); refresh(); }} />
      <Modal open={!!removing} onClose={() => setRemoving(null)}>
        <ModalHeader title="Live Sync verwijderen?" onClose={() => setRemoving(null)} />
        {removing && (
          <p className="text-sm text-slate-600 dark:text-slate-300 font-medium mb-5">
            De live stand van <b>{removing.publicCode}</b> wordt uit Firebase verwijderd. Stream-pagina's en embeds met deze code stoppen.
            Telt het apparaat nog? Dan zet het de stand vanzelf terug. De rondes op het apparaat zelf blijven altijd bewaard.
          </p>
        )}
        <div className="flex flex-col gap-3">
          <button type="button" className={`${btn} w-full py-3 bg-red-600 text-white hover:bg-red-700`}
            onClick={() => { const x = removing; setRemoving(null); act((a) => deleteSession(a, x.publicCode), 'Verwijderd'); }}>
            <Trash2 size={18} /> Ja, verwijderen
          </button>
          <button type="button" className={`${C.secondary} w-full`} onClick={() => setRemoving(null)}>Annuleren</button>
        </div>
      </Modal>
      <CreateModal open={creating} onClose={() => setCreating(false)} auth={auth}
        onCreated={(code) => { setCreating(false); flash(`Code ${code} gemaakt`); refresh(); }} />
      <RenameModal e={renaming} onClose={() => setRenaming(null)}
        onSave={(name) => { const e = renaming; setRenaming(null); act((a) => renameEvent(a, e.key, name), 'Naam gewijzigd'); }} />
      <Modal open={!!deleting} onClose={() => setDeleting(null)}>
        <ModalHeader title="Code verwijderen?" onClose={() => setDeleting(null)} />
        {deleting && (
          <p className="text-sm text-slate-600 dark:text-slate-300 font-medium mb-5">
            <b>{deleting.name || deleting.code}</b> wordt verwijderd, met de bewaarde stand en de embed-code <b>{deleting.publicCode}</b>.
            De embed op een website werkt daarna niet meer. Tellen op het apparaat zelf gaat gewoon door.
          </p>
        )}
        <div className="flex flex-col gap-3">
          <button type="button" className={`${btn} w-full py-3 bg-red-600 text-white hover:bg-red-700`}
            onClick={() => { const e = deleting; setDeleting(null); act((a) => deleteEvent(a, e.key, e.publicCode), 'Verwijderd'); }}>
            <Trash2 size={18} /> Ja, verwijderen
          </button>
          <button type="button" className={`${C.secondary} w-full`} onClick={() => setDeleting(null)}>Annuleren</button>
        </div>
      </Modal>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-sm px-4 py-2.5 rounded-full shadow-xl inline-flex items-center gap-2">
          <Check size={16} /> {toast}
        </div>
      )}
    </div>
  );
}

function EventCard({ e, onCopy, onRename, onRelease, onDelete }) {
  const [open, setOpen] = useState(false);
  const live = e.seenAt && Date.now() - e.seenAt < LIVE_MS;
  const st = standings(e.stand.classes, e.stand.goal);
  const old = !e.code; // gemaakt door een eerdere versie van de tracker
  const chip = live
    ? ['bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400', 'bg-green-500 animate-pulse', 'Live']
    : e.active ? ['bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300', 'bg-slate-400', 'Niet actief']
      : ['bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300', 'bg-slate-300', 'Geen telapparaat'];
  if (old && !live) chip[2] = 'Oude versie';
  const shown = open ? st.list : st.list.slice(0, 3);

  return (
    <article className={`${C.card} p-5`}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-xl font-black text-slate-900 dark:text-white truncate">{e.name || (old ? 'Oude test-code' : 'Zonder naam')}</h2>
          <p className="text-xs text-slate-400 font-medium">Gemaakt {time(e.createdAt)} · bijgewerkt {time(e.updatedAt)}</p>
        </div>
        <span className={`shrink-0 inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold ${chip[0]}`}><span className={`w-2 h-2 rounded-full ${chip[1]}`} />{chip[2]}</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4">
        <Stat wide label="Code (tracker)" value={e.code || 'geen (oude versie)'} onCopy={e.code ? () => onCopy(e.code, 'Code gekopieerd') : null} />
        <Stat label="Embed-code" value={e.publicCode} onCopy={() => onCopy(e.publicCode, 'Embed-code gekopieerd')} />
        <Stat label="Totaal rondes" value={st.total} big />
        <Stat label={st.goal ? `Doel ${st.goal}` : 'Klassen'} value={st.goal ? `${st.realPct}%` : st.list.length} big />
      </div>

      {st.list.length > 0 && (
        <div className="mb-4">
          <ol className="flex flex-col gap-1.5">
            {shown.map((c) => (
              <li key={c.name} className="flex items-center gap-3 rounded-xl bg-slate-50 dark:bg-slate-700/50 px-3 py-2">
                <span className="w-6 text-center text-sm font-black text-slate-400 tabular-nums">{c.rank}</span>
                <span className="w-1.5 h-5 rounded-full" style={{ background: c.color || '#3b82f6' }} />
                <span className="flex-1 min-w-0 truncate font-bold text-slate-700 dark:text-slate-200">{c.name}</span>
                <span className="font-black tabular-nums text-slate-900 dark:text-white">{c.laps}</span>
              </li>
            ))}
          </ol>
          {st.list.length > 3 && (
            <button type="button" onClick={() => setOpen(!open)} className="mt-2 text-sm font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1">
              {open ? 'Minder tonen' : `Alle ${st.list.length} klassen`} <ChevronDown size={16} className={open ? 'rotate-180' : ''} />
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={C.small} onClick={() => onCopy(embedSnippet(e.publicCode), 'Embed gekopieerd')}><Copy size={16} /> Embed kopiëren</button>
        <a className={C.small} href={`${streamBase()}?code=${e.publicCode}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} /> Stream-pagina</a>
        {!old && <button type="button" className={C.small} onClick={onRename}><Pencil size={16} /> Naam</button>}
        {e.active && !old && <button type="button" className={C.small} onClick={onRelease} title="Niemand telt meer tot iemand de code opnieuw invult"><Unplug size={16} /> Loskoppelen</button>}
        <button type="button" className={C.danger} onClick={onDelete}><Trash2 size={16} /> Verwijderen</button>
      </div>
    </article>
  );
}

function Ranking({ stand }) {
  const [open, setOpen] = useState(false);
  const st = standings(stand.classes, stand.goal);
  const shown = open ? st.list : st.list.slice(0, 3);
  if (!st.list.length) return null;
  return (
    <div className="mb-4">
      <ol className="flex flex-col gap-1.5">
        {shown.map((c) => (
          <li key={c.name} className="flex items-center gap-3 rounded-xl bg-slate-50 dark:bg-slate-700/50 px-3 py-2">
            <span className="w-6 text-center text-sm font-black text-slate-400 tabular-nums">{c.rank}</span>
            <span className="w-1.5 h-5 rounded-full" style={{ background: c.color || '#3b82f6' }} />
            <span className="flex-1 min-w-0 truncate font-bold text-slate-700 dark:text-slate-200">{c.name}</span>
            <span className="font-black tabular-nums text-slate-900 dark:text-white">{c.laps}</span>
          </li>
        ))}
      </ol>
      {st.list.length > 3 && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-2 text-sm font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1">
          {open ? 'Minder tonen' : `Alle ${st.list.length} klassen`} <ChevronDown size={16} className={open ? 'rotate-180' : ''} />
        </button>
      )}
    </div>
  );
}

function SessionCard({ x, onCopy, onAdopt, onDelete }) {
  const live = x.seenAt && Date.now() - x.seenAt < LIVE_MS;
  const st = standings(x.stand.classes, x.stand.goal);
  return (
    <article className={`${C.card} p-5`}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-xl font-black tracking-[0.15em] text-slate-900 dark:text-white">{x.publicCode}</h2>
          <p className="text-xs text-slate-400 font-medium">Live Sync zonder code · laatst gezien {time(x.seenAt || x.updatedAt)}</p>
        </div>
        <span className={`shrink-0 inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold ${live ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'}`}>
          <span className={`w-2 h-2 rounded-full ${live ? 'bg-green-500 animate-pulse' : 'bg-slate-400'}`} />{live ? 'Live' : 'Niet actief'}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
        <Stat label="Totaal rondes" value={st.total} big />
        <Stat label={st.goal ? `Doel ${st.goal}` : 'Klassen'} value={st.goal ? `${st.realPct}%` : st.list.length} big />
      </div>
      <Ranking stand={x.stand} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`${btn} px-3 py-2 text-sm bg-blue-600 text-white hover:bg-blue-700`} onClick={onAdopt}><ArrowRightLeft size={16} /> Maak Beheer-code</button>
        <button type="button" className={C.small} onClick={() => onCopy(embedSnippet(x.publicCode), 'Embed gekopieerd')}><Copy size={16} /> Embed kopiëren</button>
        <a className={C.small} href={`${streamBase()}?code=${x.publicCode}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} /> Stream-pagina</a>
        <button type="button" className={C.danger} onClick={onDelete}><Trash2 size={16} /> Verwijderen</button>
      </div>
    </article>
  );
}

function AdoptModal({ x, onClose, auth, onDone }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (x) { setCode(randomCode()); setName(''); setError(''); } }, [x]);
  const submit = async (ev) => {
    ev.preventDefault();
    if (!validOwnCode(code)) return;
    setBusy(true); setError('');
    try { const a = (await getAdminAuth()) || auth; await adoptSession(a, x.publicCode, code, name); onDone(code); }
    catch (e) { setError(e.exists ? e.message : e.denied ? 'Geweigerd door Firebase. Zijn de nieuwste regels geplakt?' : 'Dat lukte niet. Probeer het opnieuw.'); }
    setBusy(false);
  };
  return (
    <Modal open={!!x} onClose={onClose}>
      <ModalHeader title="Maak Beheer-code" onClose={onClose} />
      {x && (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <p className="text-sm text-slate-600 dark:text-slate-300 font-medium">
            Live Sync <b>{x.publicCode}</b> komt bij je codes. De embed-code blijft <b>{x.publicCode}</b> en het apparaat dat nu telt, telt gewoon door.
          </p>
          <label className="text-xs font-extrabold uppercase tracking-widest text-slate-400">Naam (optioneel)
            <input className={`${C.input} mt-1 normal-case tracking-normal font-medium`} value={name} maxLength={60} placeholder="Bijv. Sponsorloop december" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="text-xs font-extrabold uppercase tracking-widest text-slate-400">Code voor de tracker
            <div className="flex gap-2 mt-1">
              <input className={`${C.input} font-black tracking-[0.15em] text-center`} value={code} maxLength={MAX_LEN} aria-label="Code"
                onChange={(e) => setCode(cleanOwnCode(e.target.value))} autoCapitalize="characters" spellCheck={false} />
              <button type="button" className={C.secondary} onClick={() => setCode(randomCode())} aria-label="Willekeurige code" title="Willekeurige code"><Shuffle size={18} /></button>
            </div>
          </label>
          <p className="text-xs text-slate-400 font-medium">Om de stand ook bewaard te houden: vul deze code later in de tracker in (Live Sync → Code invullen).</p>
          {error && <p className="text-sm text-center font-bold text-red-600 dark:text-red-400">{error}</p>}
          <button type="submit" disabled={busy || !validOwnCode(code)} className={`${C.primary} w-full`}><ArrowRightLeft size={18} /> {busy ? 'Bezig…' : 'Omzetten'}</button>
        </form>
      )}
    </Modal>
  );
}

function Stat({ label, value, onCopy, big, wide }) {
  return (
    <div className={`rounded-2xl bg-slate-50 dark:bg-slate-700/50 px-3 py-2 min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <p className="text-[10px] uppercase tracking-widest font-extrabold text-slate-400 truncate">{label}</p>
      <div className="flex items-center gap-1.5">
        <span className={`font-black tabular-nums text-slate-900 dark:text-white ${big ? 'text-2xl truncate' : 'text-lg tracking-wider break-all'}`}>{value}</span>
        {onCopy && <button type="button" onClick={onCopy} aria-label={`${label} kopiëren`} className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-white dark:hover:bg-slate-600"><Copy size={14} /></button>}
      </div>
    </div>
  );
}

function CreateModal({ open, onClose, auth, onCreated }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setCode(randomCode()); setName(''); setError(''); } }, [open]);

  const submit = async (ev) => {
    ev.preventDefault();
    if (!validOwnCode(code)) return;
    setBusy(true); setError('');
    try { const a = (await getAdminAuth()) || auth; await createEvent(a, code, name); onCreated(code); }
    catch (e) { setError(e.exists ? e.message : e.denied ? 'Geweigerd door Firebase.' : 'Dat lukte niet. Probeer het opnieuw.'); }
    setBusy(false);
  };

  return (
    <Modal open={open} onClose={onClose}>
      <ModalHeader title="Nieuwe code" onClose={onClose} />
      {!ownCodeSupported() ? <p className="text-sm">Deze browser kan geen codes maken.</p> : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="text-xs font-extrabold uppercase tracking-widest text-slate-400">Naam (optioneel)
            <input className={`${C.input} mt-1 normal-case tracking-normal font-medium`} value={name} maxLength={60} placeholder="Bijv. Sponsorloop december" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="text-xs font-extrabold uppercase tracking-widest text-slate-400">Code voor de tracker
            <div className="flex gap-2 mt-1">
              <input className={`${C.input} font-black tracking-[0.15em] text-center`} value={code} maxLength={MAX_LEN} aria-label="Code"
                onChange={(e) => setCode(cleanOwnCode(e.target.value))} autoCapitalize="characters" spellCheck={false} />
              <button type="button" className={C.secondary} onClick={() => setCode(randomCode())} aria-label="Willekeurige code" title="Willekeurige code"><Shuffle size={18} /></button>
            </div>
          </label>
          <p className="text-xs text-slate-400 font-medium">{MIN_LEN}–{MAX_LEN} letters of cijfers. Wie deze code kent, kan meetellen; deel hem alleen met wie telt.</p>
          {error && <p className="text-sm text-center font-bold text-red-600 dark:text-red-400">{error}</p>}
          <button type="submit" disabled={busy || !validOwnCode(code)} className={`${C.primary} w-full`}><Plus size={18} /> {busy ? 'Bezig…' : 'Aanmaken'}</button>
        </form>
      )}
    </Modal>
  );
}

function RenameModal({ e, onClose, onSave }) {
  const [name, setName] = useState('');
  useEffect(() => { if (e) setName(e.name || ''); }, [e]);
  return (
    <Modal open={!!e} onClose={onClose}>
      <ModalHeader title="Naam wijzigen" onClose={onClose} />
      <form onSubmit={(ev) => { ev.preventDefault(); onSave(name); }} className="flex flex-col gap-3">
        <input className={C.input} value={name} maxLength={60} autoFocus onChange={(ev) => setName(ev.target.value)} aria-label="Naam" />
        <button type="submit" className={`${C.primary} w-full`}>Opslaan</button>
      </form>
    </Modal>
  );
}
