// The rewound channel page. Replaces YouTube's channel content with the chosen year's uploads,
// arranged the way channel pages were arranged at the time.
(() => {
  const RW = window.__ytRewind;
  const { h } = RW;

  // Older layouts paged through numbered pages; later ones had a "Load more" button.
  const PER_PAGE = { 2005: 20, 2009: 16, 2012: 12, 2013: 30, 2017: 30, 2022: 30 };

  const videoList = (ctx, list) => {
    const size = PER_PAGE[ctx.layout];
    const numbered = ctx.layout <= '2009';
    const grid = h('div.rw-grid');
    const pager = h('div.rw-pager');
    let oldestFirst = false;
    let page = 0;
    let run = 0;

    const drawPager = (count) => {
      const pages = Math.ceil(list.total / size);
      if (!numbered) {
        pager.replaceChildren(...((page + 1) * size < list.total && count
          ? [h('button.rw-button.rw-more', { type: 'button', onclick: () => { page++; load(); } }, 'Load more')] : []));
        return;
      }
      const last = pages === Infinity ? page + 2 : pages;
      const from = Math.max(0, Math.min(page - 3, last - 7));
      const go = (p) => { page = p; load(); };
      pager.replaceChildren(...(last > 1 ? [
        page > 0 && h('button', { type: 'button', onclick: () => go(page - 1) }, 'Previous'),
        ...Array.from({ length: Math.min(7, last - from) }, (_, i) => from + i)
          .map((p) => h('button', { type: 'button', 'aria-current': p === page && 'page', onclick: () => go(p) }, p + 1)),
        page + 1 < last && h('button', { type: 'button', onclick: () => go(page + 1) }, 'Next'),
      ].filter(Boolean) : []));
    };

    const load = async () => {
      const mine = ++run;
      grid.setAttribute('aria-busy', 'true');
      try {
        const videos = await list.slice(page * size, (page + 1) * size, oldestFirst);
        if (mine !== run) return;
        if (numbered || page === 0) grid.replaceChildren();
        grid.append(...videos.map((v) => RW.card(v, ctx)));
        if (!grid.children.length) grid.append(RW.message(`${ctx.channel.name} didn’t upload anything in ${ctx.year}.`));
        drawPager(videos.length);
      } catch (e) {
        console.warn('[YouTube Rewind]', e);
        if (mine === run) pager.replaceChildren(RW.message('Couldn’t load these videos.', load));
      }
      if (mine === run) grid.removeAttribute('aria-busy');
    };

    const sort = list.sortable && h('select.rw-sort', {
      'aria-label': 'Sort by',
      onchange: () => { oldestFirst = sort.value === 'old'; page = 0; load(); },
    }, h('option', { value: 'new' }, 'Newest first'), h('option', { value: 'old' }, 'Oldest first'));
    load();
    return { sort, body: h('div.rw-videos', {}, grid, pager) };
  };

  const box = (title, extra, ...body) => h('section.rw-box', {},
    h('div.rw-box-head', {}, h('h2', {}, title), extra), h('div.rw-box-body', {}, ...body));

  const featured = async (ctx, list) => {
    const [video] = await list.slice(0, 1);
    if (!video) return null;
    const about = h('p.rw-featured-date');
    RW.engine.videoMeta(video.id).then((m) => {
      if (m) about.textContent = [RW.fmt.long(m.date), m.views && `${RW.fmt.num(m.views)} views`].filter(Boolean).join('  |  ');
    });
    return h('div.rw-featured', {},
      RW.watchLink(video.id, ctx, { class: 'rw-featured-thumb', 'aria-label': `Play ${video.title}` },
        h('img', { src: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`, alt: '' }),
        h('span.rw-featured-play', {}, RW.icon('play'))),
      h('div.rw-featured-info', {}, RW.watchLink(video.id, ctx, { class: 'rw-title' }, video.title), about));
  };

  const facts = (rows) => h('dl.rw-facts', {}, rows.filter(([, v]) => v).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));

  const layouts = {
    // 2005–2008: profile boxes on the left, videos on the right.
    async 2005(ctx, list, videos, c) {
      return h('div.rw-page', {},
        h('h1.rw-channel-title', {}, `${c.handle}'s Channel`),
        h('div.rw-cols', {},
          h('div.rw-left', {},
            box(`${c.name} Channel`, null,
              h('div.rw-profile', {}, h('img.rw-avatar', { src: c.avatar, alt: '' }),
                h('div', {}, h('strong', {}, c.name), RW.subscribeButton('channel'))),
              facts([[`Videos in ${ctx.year}`, RW.fmt.count(list)], ['Subscribers', c.subscribers]]),
              h('p.rw-about', {}, c.about)),
            box(`Connect with ${c.name}`, null, h('p.rw-connect', {}, h('a', { href: 'https://www.youtube.com' + c.url }, 'www.youtube.com' + c.url)))),
          h('div.rw-right', {},
            box('Featured Video', null, await featured(ctx, list)),
            box(`Videos (${RW.fmt.count(list)})`, videos.sort, videos.body))));
    },
    // 2009–2011: coloured wrapper, featured video beside a playlist-style column.
    async 2009(ctx, list, videos, c) {
      return h('div.rw-page', {},
        h('div.rw-channel-bar', {}, h('img.rw-avatar', { src: c.avatar, alt: '' }), h('h1.rw-channel-title', {}, `${c.name}'s Channel`),
          RW.subscribeButton('channel')),
        h('div.rw-stage', {}, await featured(ctx, list),
          h('div.rw-playlist', {}, h('div.rw-playlist-head', {}, h('span', {}, `Uploads (${RW.fmt.count(list)})`), videos.sort), videos.body)),
        h('div.rw-cols', {},
          h('div.rw-left', {}, box('Profile', null,
            facts([['Name:', c.name], [`Videos in ${ctx.year}:`, RW.fmt.count(list)], ['Subscribers:', c.subscribers], ['Website:', 'www.youtube.com' + c.url]]))),
          h('div.rw-right', {}, box(`About ${c.name}`, null, h('p.rw-about', {}, c.about || 'No description.')))));
    },
    // 2012: grey page, tabbed header, feed of large rows.
    async 2012(ctx, list, videos, c) {
      return h('div.rw-page', {},
        h('div.rw-channel-bar', {}, h('img.rw-avatar', { src: c.avatar, alt: '' }), h('h1.rw-channel-title', {}, c.name), RW.subscribeButton('channel'),
          h('div.rw-stat', {}, h('b', {}, RW.fmt.count(list)), h('span', {}, `videos in ${ctx.year}`))),
        h('div.rw-tabs', {}, h('button', { type: 'button', 'aria-current': 'page' }, 'Videos')),
        h('div.rw-cols', {},
          h('div.rw-left', {}, await featured(ctx, list),
            h('div.rw-list-head', {}, h('h2', {}, `${c.name}'s uploads`), videos.sort), videos.body),
          h('div.rw-right', {}, box(`About ${c.name}`, null, h('p.rw-about', {}, c.about),
            facts([['by', c.name], ['Subscribers', c.subscribers]])))));
    },
  };

  // 2013 on: banner, avatar row, tabs. "One Channel" cards, then Material, then today's look.
  const modern = (ctx, list, videos, c) => {
    const uploads = h('div.rw-card-panel.rw-uploads', {},
      h('div.rw-list-head', {}, h('h2', {}, 'Uploads'), h('span.rw-count', {}, `${RW.fmt.count(list)} videos in ${ctx.year}`), videos.sort),
      videos.body);
    const about = h('div.rw-card-panel.rw-about-panel', { hidden: true },
      h('h2', {}, 'Description'), h('p.rw-about', {}, c.about || 'No description.'), h('p', {}, c.subscribers));
    const tab = (label, panel) => h('button', {
      type: 'button',
      'aria-current': panel === uploads && 'page',
      onclick: (e) => {
        for (const p of [uploads, about]) p.hidden = p !== panel;
        for (const b of e.currentTarget.parentNode.children) b.toggleAttribute('aria-current', false);
        e.currentTarget.setAttribute('aria-current', 'page');
      },
    }, label);
    return h('div.rw-page', {},
      h('header.rw-card-panel.rw-header', {},
        c.banner && h('div.rw-banner', { style: `background-image:url(${JSON.stringify(c.banner)})` }),
        h('div.rw-channel-bar', {}, h('img.rw-avatar', { src: c.avatar, alt: '' }),
          h('div.rw-channel-name', {}, h('h1.rw-channel-title', {}, c.name), h('span', {}, c.subscribers)),
          RW.subscribeButton('channel')),
        h('div.rw-tabs', {}, tab('Videos', uploads), tab('About', about))),
      uploads, about);
  };
  layouts[2013] = layouts[2017] = layouts[2022] = async (...args) => modern(...args);

  let root = null;
  let current = null;

  RW.channelPage = {
    async show(ctx) {
      const key = `${ctx.cid}.${ctx.year}`;
      if (current === key && root?.isConnected) return;
      RW.channelPage.hide();
      current = key;
      const manager = await RW.waitFor(() => document.querySelector('ytd-page-manager#page-manager'), 20000);
      if (!manager || current !== key) return;
      root = h('div', { id: 'rw-channel' });
      manager.before(root);
      const mine = root;
      const load = async () => {
        mine.replaceChildren(RW.yearBar(ctx), RW.message(`Rewinding to ${ctx.year}…`));
        try {
          const [channel, list] = await Promise.all([RW.engine.channelInfo(ctx.cid), RW.engine.uploads(ctx.cid).year(ctx.year)]);
          if (current !== key) return;
          ctx.channel = channel;
          // Search-backed years only know their size after the first page.
          if (list.total === Infinity) await list.slice(0, 30);
          const page = await layouts[ctx.layout](ctx, list, videoList(ctx, list), channel);
          if (current !== key) return;
          mine.replaceChildren(...[RW.isRetro(ctx.layout) && RW.masthead(ctx), RW.yearBar(ctx), page].filter(Boolean));
          document.title = `${channel.name} (${ctx.year}) - YouTube`;
        } catch (e) {
          console.warn('[YouTube Rewind]', e);
          if (current === key) mine.replaceChildren(RW.yearBar(ctx), RW.message(`Couldn’t load ${ctx.year}. YouTube may be limiting requests; wait a moment and try again.`, load));
        }
      };
      await load();
    },
    hide() {
      current = null;
      root?.remove();
      root = null;
    },
  };
})();
