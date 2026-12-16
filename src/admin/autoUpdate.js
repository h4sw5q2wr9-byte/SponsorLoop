// Beheer ververst zichzelf als er een nieuwe versie online staat (elke minuut controleren).
// version.json wordt bij elke build gemaakt en niet door de service worker bewaard.
/* global __APP_VERSION__ */
const KEY = 'sl_admin_reload_at';

export function startAutoUpdate() {
  const mine = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
  if (mine === 'dev') return () => {};
  const check = async () => {
    if (document.hidden) return;
    try {
      const r = await fetch(new URL('../version.json', location.href).href + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const { v } = await r.json();
      if (!v || v === mine) return;
      let last = 0;
      try { last = Number(sessionStorage.getItem(KEY)) || 0; } catch { /* leeg */ }
      if (Date.now() - last < 5 * 60 * 1000) return; // nooit in een lus herladen
      try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* leeg */ }
      // Eerst de service worker bijwerken, anders komt de oude pagina uit de cache terug
      try {
        const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
        if (reg) { await reg.update(); await new Promise((res) => setTimeout(res, 3000)); }
      } catch { /* geen service worker */ }
      location.reload();
    } catch { /* offline: later opnieuw */ }
  };
  const t = setInterval(check, 60000);
  const vis = () => { if (!document.hidden) check(); };
  document.addEventListener('visibilitychange', vis);
  check();
  return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
}
