// Scherm aan houden (Screen Wake Lock). Stil negeren als de browser het niet kent of weigert.
// Een slot vervalt als het tabblad verborgen wordt; dan vragen we het opnieuw aan zodra het weer zichtbaar is.
export function keepAwake() {
  let lock = null;
  let stopped = false;
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (!nav || !nav.wakeLock || typeof nav.wakeLock.request !== 'function') return () => {};

  const acquire = async () => {
    if (stopped || lock || document.hidden) return;
    try {
      const l = await nav.wakeLock.request('screen');
      if (stopped) { l.release().catch(() => {}); return; }
      lock = l;
      l.addEventListener('release', () => { if (lock === l) lock = null; });
    } catch { /* geweigerd (bijv. batterijbesparing): later opnieuw proberen */ }
  };
  const onVisible = () => { if (!document.hidden) acquire(); };
  document.addEventListener('visibilitychange', onVisible);
  const retry = setInterval(acquire, 30000); // vangnet als de browser het slot toch loslaat
  acquire();

  return () => {
    stopped = true;
    clearInterval(retry);
    document.removeEventListener('visibilitychange', onVisible);
    if (lock) { lock.release().catch(() => {}); lock = null; }
  };
}
