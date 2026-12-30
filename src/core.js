// Shared helpers: DOM builder, state, InnerTube client.
// Everything runs in the page's own world so it can use YouTube's config and player API.
(() => {
  if (window.__ytRewind) return;
  const RW = (window.__ytRewind = {});

  // ---------------------------------------------------------------- DOM
  // YouTube enforces Trusted Types, so nodes are always built by hand (never innerHTML).
  const SVG_NS = 'http://www.w3.org/2000/svg';
  RW.h = (tag, props, ...kids) => {
    const [name, ...classes] = tag.split('.');
    const el = document.createElement(name || 'div');
    if (classes.length) el.className = classes.join(' ');
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') el.style.cssText = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
    return el;
  };
  RW.svg = (viewBox, d, cls) => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox);
    if (cls) svg.setAttribute('class', cls);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  };
  RW.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  RW.waitFor = async (fn, timeout = 10000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() > end) return null;
      await RW.sleep(100);
    }
  };

  // ---------------------------------------------------------------- Storage
  const read = (store, key) => {
    try { return JSON.parse(store.getItem(key)); } catch { return null; }
  };
  const write = (store, key, value) => {
    try {
      if (value == null) store.removeItem(key);
      else store.setItem(key, JSON.stringify(value));
    } catch { /* quota or blocked storage: the extension still works, just uncached */ }
  };
  RW.session = { get: (k) => read(sessionStorage, 'ytrw.' + k), set: (k, v) => write(sessionStorage, 'ytrw.' + k, v) };
  RW.local = { get: (k) => read(localStorage, 'ytrw.' + k), set: (k, v) => write(localStorage, 'ytrw.' + k, v) };

  // The active rewind is per tab: { cid, year }. Links opened in a new tab carry it in the hash.
  const fromHash = /^#rw=(UC[\w-]{22})\.(20\d\d)$/.exec(location.hash);
  if (fromHash) {
    RW.session.set('active', { cid: fromHash[1], year: +fromHash[2] });
    history.replaceState(history.state, '', location.pathname + location.search);
  }
  RW.active = RW.session.get('active');
  RW.setActive = (active) => {
    RW.active = active;
    RW.session.set('active', active);
  };

  // ---------------------------------------------------------------- Eras
  // `layout` picks the page design, `player` the player skin.
  RW.eraFor = (year) => ({
    layout: year <= 2008 ? '2005' : year <= 2011 ? '2009' : year === 2012 ? '2012' : year <= 2016 ? '2013' : year <= 2021 ? '2017' : '2022',
    player: year <= 2008 ? 'flash' : year === 2009 ? 'grey' : year <= 2014 ? 'dark' : year <= 2024 ? 'overlay' : 'native',
  });
  // Layouts that replace YouTube's own header instead of keeping it.
  RW.isRetro = (layout) => ['2005', '2009', '2012', '2013'].includes(layout);

  // ---------------------------------------------------------------- Protobuf
  // YouTube's continuation tokens are base64 protobuf messages. Bytes are plain arrays here.
  const varint = (n) => {
    const out = [];
    while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); }
    out.push(n);
    return out;
  };
  const base64 = (b) => btoa(String.fromCharCode(...b));
  RW.proto = {
    base64,
    int: (num, v) => [...varint(num * 8), ...varint(v)],
    blob: (num, v) => {
      const b = typeof v === 'string' ? [...new TextEncoder().encode(v)] : v;
      return [...varint(num * 8 + 2), ...varint(b.length), ...b];
    },
    encode: (b, padded) => {
      const s = base64(b).replace(/\+/g, '-').replace(/\//g, '_');
      return padded ? s : s.replace(/=+$/, '');
    },
    decode: (s) => Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
  };

  // ---------------------------------------------------------------- InnerTube
  const { fetch } = window; // before comments.js wraps it
  RW.api = async (endpoint, body) => {
    const context = await RW.waitFor(() => window.ytcfg?.get?.('INNERTUBE_CONTEXT'));
    if (!context) throw new Error('YouTube config not available');
    // A page takes dozens of small requests, so a single hiccup mustn't sink it.
    for (const wait of [400, 1500, 0]) {
      const res = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ context, ...body }), // body may override context
        signal: AbortSignal.timeout(15000),
      }).catch((e) => ({ status: e.message }));
      if (res.ok) return res.json();
      const temporary = !(res.status >= 400 && res.status < 500) || res.status === 429;
      if (!wait || !temporary) throw new Error(`YouTube ${endpoint} request failed (${res.status})`);
      await RW.sleep(wait);
    }
  };

  // Every value stored under `key`, anywhere in a response. YouTube reshuffles nesting often,
  // so searching by key survives changes that fixed paths would not.
  RW.findAll = (obj, key, out = []) => {
    if (obj && typeof obj === 'object') {
      for (const k in obj) {
        if (k === key) out.push(obj[k]);
        RW.findAll(obj[k], key, out);
      }
    }
    return out;
  };
  RW.text = (t) => t?.simpleText ?? t?.content ?? t?.runs?.map((r) => r.text).join('') ?? '';

  // Runs at most `max` jobs at once.
  RW.limiter = (max) => {
    let running = 0;
    const queue = [];
    const next = () => {
      if (running >= max || !queue.length) return;
      running++;
      const { job, resolve, reject } = queue.shift();
      job().then(resolve, reject).finally(() => { running--; next(); });
    };
    return (job) => new Promise((resolve, reject) => { queue.push({ job, resolve, reject }); next(); });
  };

  // ---------------------------------------------------------------- Navigation
  // Uses YouTube's in-page router so the player isn't torn down; falls back to a normal load.
  RW.go = (url, endpoint) => {
    const app = document.querySelector('ytd-app');
    if (!app || !endpoint) { location.assign(url); return; }
    // Only fall back if YouTube never reacted. Once it has, the user may already be elsewhere.
    // It also ignores a second request for the page it's already on, such as a double-click.
    const fallback = setTimeout(() => {
      const to = new URL(url, location.href);
      if (location.pathname + location.search !== to.pathname + to.search) location.assign(url);
    }, 3000);
    const stop = () => clearTimeout(fallback);
    document.addEventListener('yt-navigate-start', stop, { once: true });
    window.addEventListener('popstate', stop, { once: true });
    app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint } }));
  };
  RW.goVideo = (id) => {
    const url = '/watch?v=' + id;
    RW.go(url, {
      commandMetadata: { webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } },
      watchEndpoint: { videoId: id },
    });
  };
  RW.goChannel = (channel) => {
    RW.go(channel.url, {
      commandMetadata: { webCommandMetadata: { url: channel.url, webPageType: 'WEB_PAGE_TYPE_CHANNEL', rootVe: 3611 } },
      browseEndpoint: { browseId: channel.cid, canonicalBaseUrl: channel.url },
    });
  };
  // Plain left clicks go through the router; ctrl/middle clicks keep their browser behaviour.
  RW.onPlainClick = (fn) => (e) => {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    fn(e);
  };
})();
