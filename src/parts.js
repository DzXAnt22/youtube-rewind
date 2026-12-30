// UI pieces shared by the channel and watch pages. Structure lives here; the look of each
// era lives entirely in styles/<layout>.css.
(() => {
  const RW = window.__ytRewind;
  const { h, svg } = RW;

  const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  RW.fmt = {
    num: (n) => n.toLocaleString('en-US'),
    count: (list) => (list.total === Infinity ? `${list.items.length}+` : RW.fmt.num(list.total)),
    long: (date) => new Date(date + 'Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }),
    short: (date) => new Date(date + 'Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' }),
    // "3 weeks ago", as it would have read on the last day of the chosen year (or now, if that
    // year isn't over).
    viewedAt: (year) => Math.min(Date.now(), Date.UTC(year, 11, 31, 23, 59)),
    ago: (date, year) => {
      const days = Math.max(0, Math.floor((RW.fmt.viewedAt(year) - new Date(date + 'Z')) / 864e5));
      if (days < 1) return 'today';
      if (days < 7) return plural(days, 'day') + ' ago';
      if (days < 30) return plural(Math.floor(days / 7), 'week') + ' ago';
      return plural(Math.min(11, Math.floor(days / 30)), 'month') + ' ago';
    },
  };

  RW.icons = {
    rewind: ['0 0 24 24', 'M11 18V6l-8.500 6zM20 18V6l-8.500 6z'],
    caret: ['0 0 24 24', 'M12 15.700 5.600 9.400l.700-.700 5.700 5.600 5.700-5.600.700.700z'],
    search: ['0 0 24 24', 'M15.500 14h-.790l-.280-.270A6.470 6.470 0 0 0 16 9.500 6.500 6.500 0 1 0 9.500 16c1.610 0 3.090-.590 4.230-1.570l.270.280v.790l5 4.990L20.490 19zm-6 0C7.010 14 5 11.990 5 9.500S7.010 5 9.500 5 14 7.010 14 9.500 11.990 14 9.500 14z'],
    play: ['0 0 24 24', 'M8 5v14l11-7z'],
    up: ['0 0 24 24', 'M1 21h4V9H1zm22-11a2 2 0 0 0-2-2h-6.310l.950-4.570.030-.320a1.500 1.500 0 0 0-.440-1.060L14.170 1 7.590 7.590A2 2 0 0 0 7 9v10a2 2 0 0 0 2 2h9a2 2 0 0 0 1.840-1.220l3.020-7.050A2 2 0 0 0 23 12z'],
    down: ['0 0 24 24', 'M15 3H6a2 2 0 0 0-1.840 1.220L1.140 11.270A2 2 0 0 0 1 12v2a2 2 0 0 0 2 2h6.310l-.950 4.570-.030.320c0 .410.170.790.440 1.060L9.830 23l6.590-6.590A2 2 0 0 0 17 15V5a2 2 0 0 0-2-2zm4 0v12h4V3z'],
    star: ['0 0 24 24', 'M12 17.270 18.180 21l-1.640-7.030L22 9.240l-7.190-.610L12 2 9.190 8.630 2 9.240l5.460 4.730L5.820 21z'],
  };
  RW.icon = (name, cls) => svg(...RW.icons[name], cls);

  // ---------------------------------------------------------------- Video cards
  // ctx = { cid, year, layout, channel }
  RW.watchLink = (id, ctx, props, ...kids) => h('a', {
    href: `/watch?v=${id}#rw=${ctx.cid}.${ctx.year}`,
    onclick: RW.onPlainClick(() => RW.goVideo(id)),
    ...props,
  }, ...kids);
  RW.channelLink = (ctx, props, ...kids) => h('a', {
    href: `${ctx.channel.url}#rw=${ctx.cid}.${ctx.year}`,
    onclick: RW.onPlainClick(() => RW.goChannel(ctx.channel)),
    ...props,
  }, ...kids);

  // Exact date and view count are only looked up once a card is on screen.
  const jobs = new WeakMap();
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seen.unobserve(e.target);
      jobs.get(e.target)?.();
    }
  }, { rootMargin: '150px' });

  const thumbUrl = (id, layout) => `https://i.ytimg.com/vi/${id}/${layout === '2005' ? 'hqdefault' : 'mqdefault'}.jpg`;

  // `lookup: false` skips the per-video request for the exact date and view count.
  RW.card = (video, ctx, { lookup = true } = {}) => {
    const views = h('span.rw-views', {}, video.viewsText && `${video.viewsText.replace(/ views?$/, '')} views`);
    const date = h('span.rw-date');
    const card = h('div.rw-card', { 'data-id': video.id },
      RW.watchLink(video.id, ctx, { class: 'rw-thumb', tabindex: '-1', 'aria-hidden': 'true' },
        h('img', { src: thumbUrl(video.id, ctx.layout), alt: '', loading: 'lazy' }),
        video.length && h('span.rw-length', {}, video.length)),
      h('div.rw-info', {},
        RW.watchLink(video.id, ctx, { class: 'rw-title', title: video.title }, video.title),
        h('div.rw-by', {}, h('span', {}, 'by '), RW.channelLink(ctx, {}, ctx.channel.name)),
        h('div.rw-stats', {}, views, date)));
    const fill = (m) => {
      if (!m) return;
      // A safety net for the rare video that sits out of order deep inside another year.
      if (+m.date.slice(0, 4) !== ctx.year) { card.remove(); return; }
      if (m.views) views.textContent = `${RW.fmt.num(m.views)} views`;
      date.textContent = RW.fmt.ago(m.date, ctx.year);
      date.title = RW.fmt.long(m.date);
    };
    const known = RW.engine.cachedMeta(video.id);
    if (known) fill(known);
    else if (lookup) {
      jobs.set(card, () => RW.engine.videoMeta(video.id).then(fill));
      seen.observe(card);
    }
    return card;
  };

  RW.message = (text, retry) => h('div.rw-message', { role: 'status' }, text,
    retry && h('button.rw-button', { type: 'button', onclick: retry }, 'Try again'));

  // ---------------------------------------------------------------- Year bar
  RW.yearBar = (ctx) => {
    const select = h('select.rw-year-select', {
      'aria-label': 'Rewind to year',
      onchange: () => RW.enter(ctx.cid, +select.value),
    }, h('option', { value: ctx.year, selected: true }, ctx.year));
    RW.engine.uploads(ctx.cid).years().then((years) => {
      const all = years.includes(ctx.year) ? years : [...years, ctx.year].sort((a, b) => b - a);
      select.replaceChildren(...all.map((y) => h('option', { value: y, selected: y === ctx.year }, y)));
    }).catch(() => {});
    return h('div.rw-yearbar', {},
      RW.icon('rewind', 'rw-yearbar-icon'),
      h('span', {}, `Rewound ${ctx.channel?.name || 'this channel'} to`), select,
      h('button.rw-exit', { type: 'button', onclick: () => RW.exit() }, 'Return to present'));
  };

  // ---------------------------------------------------------------- Header for retro layouts
  RW.masthead = (ctx) => {
    const input = h('input', { type: 'text', name: 'search_query', 'aria-label': 'Search', autocomplete: 'off' });
    const signedIn = !!window.ytcfg?.get?.('LOGGED_IN');
    const signIn = document.querySelector('ytd-masthead a[href*="ServiceLogin"]')?.href || '/signin';
    const link = (label, href) => h('a', { href }, label);
    return h('div.rw-mast', {},
      h('div.rw-mast-inner', {},
        h('a.rw-logo', { href: '/', title: 'YouTube home', 'aria-label': 'YouTube home' }), // drawn by logos.css
        h('span.rw-slogan', {}, 'Broadcast Yourself™'),
        h('form.rw-search', { action: '/results', method: 'get', role: 'search' }, input,
          h('button', { type: 'submit', 'aria-label': 'Search' }, h('span', {}, 'Search'), RW.icon('search'))),
        h('nav.rw-nav', {},
          link('Home', '/'),
          RW.channelLink(ctx, { class: 'rw-nav-on' }, 'Videos'),
          link('Subscriptions', '/feed/subscriptions'),
          link('History', '/feed/history')),
        h('div.rw-user', {},
          h('a.rw-upload', { href: 'https://www.youtube.com/upload' }, 'Upload'),
          signedIn ? link('My Account', '/feed/you') : link('Sign In', signIn))));
  };

  // ---------------------------------------------------------------- Subscribe / like
  // These press YouTube's own buttons, so sign-in, notifications and errors stay YouTube's.
  const proxied = (find, label, cls, fixedLabel) => {
    const button = h(`button.${cls}`, { type: 'button' }, h('span', {}, label));
    const sync = () => {
      const native = find();
      const text = native?.textContent.trim();
      if (text && !fixedLabel) button.querySelector('span').textContent = text;
      button.toggleAttribute('data-on', native?.getAttribute('aria-pressed') === 'true' || /^(Subscribed|Joined)/.test(text || ''));
    };
    button.addEventListener('click', () => {
      find()?.click();
      [300, 1000, 2500].forEach((ms) => setTimeout(sync, ms));
    });
    RW.waitFor(find, 15000).then(sync);
    return button;
  };
  const nativeRoot = (page) => document.querySelector(page === 'watch'
    ? 'ytd-watch-flexy:not([hidden]) ytd-watch-metadata'
    : 'ytd-browse[page-subtype="channels"]:not([hidden])');
  RW.subscribeButton = (page) => proxied(
    () => nativeRoot(page)?.querySelector(page === 'watch'
      ? '#subscribe-button button'
      : 'yt-flexible-actions-view-model yt-subscribe-button-view-model button, yt-flexible-actions-view-model button:not(.rw-picker-button), #subscribe-button button'),
    'Subscribe', 'rw-subscribe');
  const nativeLike = (which) => nativeRoot('watch')?.querySelector(`${which}-button-view-model button`);
  RW.likeButton = (which) => {
    const label = which === 'like' ? 'Like' : 'Dislike';
    const button = proxied(() => nativeLike(which), label, `rw-${which}`, true);
    button.title = `I ${which} this`;
    button.prepend(RW.icon(which === 'like' ? 'up' : 'down'));
    return button;
  };
  // The exact like count is only in the accessible label ("... along with 12,345 other people").
  RW.likeCount = async () => {
    const native = await RW.waitFor(() => nativeLike('like')?.getAttribute('aria-label') && nativeLike('like'), 10000);
    return +(native?.getAttribute('aria-label').replace(/\D/g, '') || 0);
  };
  RW.shareButton = () => {
    const button = h('button.rw-share', { type: 'button' }, h('span', {}, 'Share'));
    button.addEventListener('click', () => {
      nativeRoot('watch')?.querySelector('#top-level-buttons-computed > yt-button-view-model button')?.click();
    });
    return button;
  };
})();
