(function tracker() {
  const {endpoint, site} = document.currentScript.dataset;
  if (!endpoint || !site) return;
  let visitor = null;
  try {
    const key = 'trail-visitor:' + site;
    const stored = localStorage.getItem(key);
    if (stored && /^[a-f0-9-]{36}$/i.test(stored)) {
      visitor = stored;
    } else {
      const id = crypto.randomUUID();
      localStorage.setItem(key, id);
      visitor = id;
    }
  } catch {
    // Events can still be grouped by session without persistent browser storage.
  }
  let state;
  const storageKey = 'trail-session:' + site;
  try { state = JSON.parse(sessionStorage.getItem(storageKey)); } catch {}
  function send(kind, target = '') {
    const now = Date.now();
    if (!state || now - state.at > 1800000) state = {id: crypto.randomUUID(), seq: 0};
    state.at = now;
    state.seq++;
    try { sessionStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
    let source = '';
    try {
      const ref = new URL(document.referrer);
      if (ref.origin !== location.origin) source = ref.hostname;
    } catch {}
    const payload = JSON.stringify({
      id: crypto.randomUUID(), site, session: state.id, visitor, seq: state.seq,
      kind, path: location.pathname, target, source,
      device: matchMedia('(pointer: coarse)').matches ? 'Touch' : 'Other'
    });
    if (!navigator.sendBeacon?.(endpoint, payload)) {
      fetch(endpoint, {method:'POST', body:payload, keepalive:true, credentials:'omit'}).catch(() => {});
    }
  }
  send('page_view');
  document.addEventListener('click', event => {
    const item = event.target.closest?.('a[href], [data-trail-event]');
    if (!item) return;
    if (item.dataset.trailEvent) return send('click', item.dataset.trailEvent);
    const url = new URL(item.href, location.href);
    if (!['http:', 'https:'].includes(url.protocol)) return;
    const target = url.origin === location.origin ? url.pathname : url.hostname;
    const download = item.hasAttribute('download') || /\.(pdf|zip|csv|xlsx?|docx?)$/i.test(url.pathname);
    send(download ? 'download' : 'click', target);
  }, true);
})();
