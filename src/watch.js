// The rewound watch page. YouTube's player and comments stay in place (restyled); the video
// details are rebuilt for older layouts, and everything that suggests a next video (sidebar,
// autoplay, next button, end screen) is replaced with videos from the same channel and year.
(() => {
  const RW = window.__ytRewind;
  const { h } = RW;
  const SIDE_COUNT = 20;
  const AUTOPLAY_SECONDS = 6;

  const player = () => document.getElementById('movie_player');
  const flexy = () => document.querySelector('ytd-watch-flexy');
  const autoplayOn = () => RW.local.get('autoplay') !== false;

  let shown = null; // { id, ctx, list, order, nodes }

  // ---------------------------------------------------------------- What plays next
  // Forward in time from the current video, then round to the start of the year.
  const buildOrder = (list, index) => {
    if (list.total === Infinity || !list.sortable) {
      const known = list.items.length;
      return Array.from({ length: known }, (_, i) => (index + 1 + i) % known).filter((i) => i !== index);
    }
    const total = list.total;
    const from = index < 0 ? total : index;
    return Array.from({ length: Math.min(total, 500) }, (_, i) => (((from - 1 - i) % total) + total) % total).filter((i) => i !== index);
  };
  const pick = async (s, from, to) =>
    (await Promise.all(s.order.slice(from, to).map((i) => s.list.slice(i, i + 1)))).flat().filter((v) => v.id !== s.id);

  const playNext = async () => {
    const s = shown;
    if (!s?.order) return;
    const [next] = await pick(s, 0, 2);
    if (next && shown === s) RW.goVideo(next.id);
  };

  // ---------------------------------------------------------------- Sidebar
  const autoplaySwitch = () => {
    const button = h('button.rw-autoplay', {
      type: 'button', role: 'switch', 'aria-checked': String(autoplayOn()),
      onclick: () => {
        RW.local.set('autoplay', !autoplayOn());
        button.setAttribute('aria-checked', String(autoplayOn()));
      },
    }, h('span', {}, 'Autoplay'), h('i'));
    return button;
  };

  const buildSide = (s) => {
    const { ctx } = s;
    const heading = { 2005: `More From: ${ctx.channel.handle}`, 2009: 'Suggestions', 2012: `More from ${ctx.channel.name}` }[ctx.layout] || 'Up next';
    const items = h('div.rw-side-list');
    const more = h('button.rw-button.rw-side-more', { type: 'button', onclick: () => load() }, 'Show more');
    let at = 0;
    const load = async () => {
      more.disabled = true;
      try {
        const videos = await pick(s, at, at + SIDE_COUNT);
        at += SIDE_COUNT;
        items.append(...videos.map((v) => RW.card(v, ctx, { lookup: false })));
        if (!items.children.length) items.append(RW.message(`No other videos from ${ctx.year}.`));
        more.hidden = at >= s.order.length;
      } catch (e) {
        console.warn('[YouTube Rewind]', e);
      }
      more.disabled = false;
    };
    load();
    return h('div.rw-side', {},
      h('div.rw-side-head', {}, h('h2', {}, heading), h('span.rw-side-year', {}, ctx.year), autoplaySwitch()),
      items, more);
  };

  // ---------------------------------------------------------------- Video details (retro layouts)
  const buildDetails = (s, details, meta) => {
    const { ctx } = s;
    const c = ctx.channel;
    const desc = h('div.rw-desc.rw-clamped', {}, details.description.map((part) => {
      const url = part.url && new URL(part.url, location.href);
      return url && /^https?:$/.test(url.protocol) ? h('a', { href: url.href, target: '_blank', rel: 'noopener nofollow' }, part.text) : part.text;
    }));
    const more = h('button.rw-desc-more', {
      type: 'button',
      onclick: () => { more.textContent = desc.classList.toggle('rw-clamped') ? 'Show more' : 'Show less'; },
    }, 'Show more');
    const views = h('div.rw-viewcount', {}, meta.views > 0 && [h('b', {}, RW.fmt.num(meta.views)), h('span', {}, ' views')]);
    const likes = h('div.rw-likes', {}, h('i'), h('span'));
    RW.likeCount().then((n) => { if (n) likes.lastChild.textContent = `${RW.fmt.num(n)} likes`; });
    const stars = ctx.year <= 2009 && h('button.rw-stars', { type: 'button', title: 'Rate this video: presses YouTube’s Like button' },
      ...Array.from({ length: 5 }, () => RW.icon('star')));
    stars && stars.addEventListener('click', () => {
      nodesLike.click();
      setTimeout(() => stars.toggleAttribute('data-on', nodesLike.hasAttribute('data-on')), 600);
    });
    const nodesLike = RW.likeButton('like');
    const owner = h('div.rw-owner', {},
      RW.channelLink(ctx, { class: 'rw-owner-avatar' }, h('img.rw-avatar', { src: c.avatar, alt: '' })),
      h('div.rw-owner-text', {}, RW.channelLink(ctx, { class: 'rw-owner-name' }, c.name), h('span.rw-owner-count', {}, `${RW.fmt.count(s.list)} videos in ${ctx.year}`)),
      RW.subscribeButton('watch'));
    const published = { 2005: 'Added:', 2009: '', 2012: 'Uploaded on', 2013: 'Published on' }[ctx.layout];
    return h('div.rw-details', {},
      h('h1.rw-watch-title', {}, details.title),
      owner,
      h('div.rw-numbers', {}, views, likes),
      h('div.rw-actions', {}, stars, nodesLike, RW.likeButton('dislike'), RW.shareButton()),
      h('div.rw-description', {}, h('div.rw-published', {}, h('span', {}, published), ' ', h('b', {}, RW.fmt[ctx.layout === '2005' ? 'long' : 'short'](meta.date))), desc, more));
  };

  // ---------------------------------------------------------------- End screen and autoplay
  let endTimer = null;
  const clearEnd = () => {
    clearInterval(endTimer);
    document.querySelector('.rw-end')?.remove();
  };
  const showEnd = async () => {
    const s = shown;
    clearEnd();
    if (!s?.order) return;
    const videos = await pick(s, 0, 7);
    if (shown !== s || !videos.length) return;
    const head = h('div.rw-end-head');
    const end = h('div.rw-end', {}, head,
      h('div.rw-end-grid', {}, ...videos.slice(0, 6).map((v) => RW.watchLink(v.id, s.ctx, { class: 'rw-end-item' },
        h('img', { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, alt: '' }), h('span', {}, v.title)))));
    const replay = h('button', { type: 'button', onclick: () => { clearEnd(); player()?.seekTo?.(0); player()?.playVideo?.(); } }, 'Replay');
    const idle = () => { clearInterval(endTimer); head.replaceChildren(h('span', {}, `More from ${s.ctx.year}`), replay); };
    if (autoplayOn()) {
      let left = AUTOPLAY_SECONDS;
      const text = h('span', {}, `Up next in ${left}: ${videos[0].title}`);
      head.append(text, h('button', { type: 'button', onclick: idle }, 'Cancel'), replay);
      endTimer = setInterval(() => {
        left--;
        text.textContent = `Up next in ${left}: ${videos[0].title}`;
        if (left <= 0) { clearInterval(endTimer); if (shown === s) RW.goVideo(videos[0].id); }
      }, 1000);
    } else idle();
    // Keep clicks and keys on the overlay from reaching the player underneath.
    for (const type of ['click', 'dblclick', 'mousedown']) end.addEventListener(type, (e) => e.stopPropagation());
    player()?.append(end);
  };

  // Once a video has been picked, the countdown mustn't send the user somewhere else.
  for (const type of ['yt-navigate', 'yt-navigate-start']) document.addEventListener(type, () => clearInterval(endTimer), true);

  const isMainVideo = (e) => shown && e.target.tagName === 'VIDEO' && player()?.contains(e.target) && !player().classList.contains('ad-showing');
  document.addEventListener('ended', (e) => { if (isMainVideo(e)) showEnd(); }, true);
  for (const type of ['play', 'seeking']) document.addEventListener(type, (e) => { if (isMainVideo(e)) clearEnd(); }, true);

  // YouTube's own autoplay would jump to a present-day video, so its countdown is cancelled.
  // The click also closes any open player menu, so it's only made while there's a countdown to
  // cancel. It's hidden by our CSS, but YouTube still marks it as shown or not.
  const stopNativeAutoplay = () => {
    const countdown = player()?.querySelector('.ytp-autonav-endscreen-countdown-overlay');
    if (countdown && countdown.style.display !== 'none') countdown.querySelector('.ytp-autonav-endscreen-upnext-cancel-button')?.click();
  };

  document.addEventListener('click', (e) => {
    if (shown && e.target.closest?.('.ytp-next-button')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      playNext();
    }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (shown && e.shiftKey && e.code === 'KeyN' && !e.target.closest?.('input, textarea, [contenteditable]')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      playNext();
    }
  }, true);

  // ---------------------------------------------------------------- Flash-style seek slider
  // The 2005-2008 bar puts progress between the buttons. YouTube's own bar can't be narrowed
  // (it maps clicks using its original width), so that skin gets a slider of its own.
  const buildSeek = () => {
    const loaded = h('i');
    const played = h('i');
    const handle = h('b');
    const marks = h('div.rw-segments');
    let drawn = '';
    const seek = h('div.rw-seek', { role: 'slider', 'aria-label': 'Seek', 'aria-valuemin': 0 }, loaded, played, marks, handle);
    let dragging = false;
    const draw = (at) => { played.style.width = handle.style.left = `${at * 100}%`; };
    seek.refresh = () => {
      const p = player();
      // SponsorBlock colours YouTube's own bar, which this skin hides, so show a copy here.
      const segments = p?.querySelector('#previewbar');
      const now = segments?.innerHTML || '';
      if (now !== drawn) {
        drawn = now;
        marks.replaceChildren(...[...segments?.children || []].map((e) => e.cloneNode(true)));
      }
      const length = p?.getDuration?.() || 0;
      if (!length) return;
      loaded.style.width = `${(p.getVideoLoadedFraction?.() || 0) * 100}%`;
      seek.setAttribute('aria-valuemax', Math.round(length));
      seek.setAttribute('aria-valuenow', Math.round(p.getCurrentTime()));
      if (!dragging) draw(p.getCurrentTime() / length);
    };
    const move = (e, done) => {
      const box = seek.getBoundingClientRect();
      const at = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
      draw(at);
      player().seekTo(at * player().getDuration(), done);
    };
    seek.addEventListener('pointerdown', (e) => { if (e.button) return; dragging = true; seek.setPointerCapture(e.pointerId); move(e, false); });
    seek.addEventListener('pointermove', (e) => { if (dragging) move(e, false); });
    seek.addEventListener('pointerup', (e) => { if (dragging) { dragging = false; move(e, true); } });
    seek.addEventListener('pointercancel', () => { dragging = false; });
    seek.addEventListener('click', (e) => e.stopPropagation());
    return seek;
  };

  // SponsorBlock labels whole-video sponsorships beside YouTube's title, which retro layouts
  // replace. Its label moves to our title, and back again on leaving.
  const placeLabel = (title) => {
    const label = document.querySelector('ytd-watch-metadata #categoryPillParent');
    if (!title || !label?.firstChild) return;
    title.querySelector('#categoryPillParent')?.remove();
    title.prepend(label);
  };
  const returnLabel = () => {
    const label = document.querySelector('.rw-watch-title #categoryPillParent');
    if (label) document.querySelector('ytd-watch-metadata #title h1')?.prepend(label);
  };

  // ---------------------------------------------------------------- Placement
  // Runs repeatedly: YouTube moves the sidebar under the player on narrow windows.
  const place = () => {
    const s = shown;
    const page = flexy();
    if (!s?.nodes || !page) return;
    const { top, details, side, seek } = s.nodes;
    if (seek) {
      const controls = player()?.querySelector('.ytp-left-controls');
      if (controls && seek.parentNode !== controls) controls.append(seek);
      seek.refresh();
    }
    // YouTube freezes the clock and progress line while it believes the controls are hidden.
    // Bars under the video never hide, so keep it believing they're in use.
    if (s.barBelow && !page.hasAttribute('fullscreen')) player()?.wakeUpControls?.();
    if (RW.isRetro(s.ctx.layout)) placeLabel(top.querySelector('.rw-watch-title') || details.querySelector('.rw-watch-title'));
    const manager = document.querySelector('ytd-page-manager#page-manager');
    if (manager && !top.isConnected) manager.before(top);
    const below = page.querySelector('#below');
    // Retro layouts rebuild the details; later ones only swap YouTube's "8y ago" for the date.
    const slot = RW.isRetro(s.ctx.layout) ? below : page.querySelector('ytd-watch-metadata #description-inner');
    if (slot && details.parentNode !== slot) slot.prepend(details);
    const secondary = page.querySelector('#secondary-inner');
    const twoColumns = RW.isRetro(s.ctx.layout) || page.hasAttribute('is-two-columns_');
    const home = twoColumns ? secondary : below;
    if (home && side.parentNode !== home) {
      if (twoColumns) home.prepend(side);
      else home.insertBefore(side, home.querySelector(':scope > ytd-comments'));
    }
  };
  // The trailer from a channel's Home tab stays in the page, hidden, with controls of its own.
  // SponsorBlock would add its buttons to those, so they're taken out while rewound.
  const parked = [];
  const parkTrailer = () => {
    if (!document.documentElement.dataset.rwYear) {
      for (const { node, marker } of parked.splice(0)) marker.replaceWith(node);
      return;
    }
    const trailer = document.getElementById('c4-player');
    if (trailer?.getPlayerState?.() === 1) trailer.pauseVideo();
    for (const node of document.querySelectorAll('#c4-player > :is(.ytp-chrome-bottom, .ytp-tooltip)')) {
      const marker = document.createComment('');
      node.replaceWith(marker);
      parked.push({ node, marker });
    }
  };
  setInterval(() => { parkTrailer(); if (shown) { place(); stopNativeAutoplay(); RW.guardComments(shown.id, shown.ctx.year); } }, 250);

  RW.watchPage = {
    playNext,
    async show(id, ctx) {
      if (shown?.id === id && shown.ctx.year === ctx.year) return;
      RW.watchPage.hide();
      const s = shown = { id, ctx };
      const retro = RW.isRetro(ctx.layout);
      s.barBelow = ['flash', 'grey', 'dark'].includes(RW.eraFor(ctx.year).player);
      const uploads = RW.engine.uploads(ctx.cid);
      const [channel, list, meta, details] = await Promise.all([
        RW.engine.channelInfo(ctx.cid),
        uploads.year(ctx.year),
        RW.engine.videoMeta(id),
        retro ? RW.engine.videoText(id).catch(() => ({ title: document.title.replace(/ - YouTube$/, ''), description: [] })) : null,
      ]);
      const index = await list.indexOf(id);
      if (shown !== s) return;
      ctx.channel = channel;
      Object.assign(s, { list, order: buildOrder(list, index) });
      s.nodes = {
        top: h('div', { id: 'rw-top' }, retro && RW.masthead(ctx), RW.yearBar(ctx)),
        details: retro ? buildDetails(s, details, meta)
          : h('div.rw-published-line', {}, [`Published on ${RW.fmt.short(meta.date)}`, meta.views && `${RW.fmt.num(meta.views)} views`].filter(Boolean).join(' • ')),
        side: buildSide(s),
        seek: RW.eraFor(ctx.year).player === 'flash' && buildSeek(),
      };
      // The title sat above the player until the end of 2012.
      if (retro && ctx.layout !== '2013') {
        s.nodes.top.append(h('h1.rw-watch-title.rw-title-above', {}, details.title));
      }
      place();
      window.dispatchEvent(new Event('resize'));
    },
    hide() {
      clearEnd();
      returnLabel();
      for (const node of Object.values(shown?.nodes || {})) node && node.remove();
      shown = null;
    },
  };
})();
