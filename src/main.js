// Decides what the current page is and which rewind pieces belong on it.
(() => {
  const RW = window.__ytRewind;
  const html = document.documentElement;

  // ---------------------------------------------------------------- Theme
  // Retro designs only existed in light mode. YouTube reloads the page if its own dark flag on
  // <html> changes, so that stays, and a `light` flag further down overrides its colours.
  const forceLight = async (on) => {
    const app = await RW.waitFor(() => document.querySelector('ytd-app'), 20000);
    if (on === html.hasAttribute('data-rw-retro')) app?.toggleAttribute('light', on);
  };

  const theme = (page, year) => {
    const era = page && RW.eraFor(year);
    const values = page ? { page, year, era: era.layout, player: era.player } : {};
    for (const name of ['page', 'year', 'era', 'player']) {
      if (page) html.setAttribute('data-rw-' + name, values[name]);
      else html.removeAttribute('data-rw-' + name);
    }
    const retro = !!page && RW.isRetro(era.layout);
    html.toggleAttribute('data-rw-retro', retro);
    forceLight(retro);
    return era;
  };

  // ---------------------------------------------------------------- Routing
  const channelPath = () => {
    const m = /^\/(?:@[^/]+|(?:channel|c|user)\/[^/]+)/.exec(location.pathname);
    if (m) return m[0];
    // Old short addresses such as /smosh look like any other page until YouTube has loaded them.
    const single = /^\/[^/]+$/.exec(location.pathname);
    return single && document.querySelector('ytd-browse[page-subtype="channels"]:not([hidden])') ? single[0] : null;
  };

  const clear = () => {
    RW.channelPage.hide();
    RW.watchPage.hide();
    RW.picker.hide();
    theme(null);
  };

  let viaHistory = false;
  let run = 0;
  const route = async () => {
    const mine = ++run;
    const active = RW.active;
    const path = channelPath();
    const videoId = location.pathname === '/watch' && new URLSearchParams(location.search).get('v');
    try {
      if (path) {
        RW.watchPage.hide();
        const cid = await RW.engine.resolveChannel(path);
        if (mine !== run) return;
        if (!cid) { clear(); return; }
        if (active?.cid === cid) {
          RW.picker.hide();
          const era = theme('channel', active.year);
          await RW.channelPage.show({ cid, year: active.year, layout: era.layout });
        } else {
          clear();
          RW.picker.show(cid);
        }
      } else if (videoId && active) {
        RW.channelPage.hide();
        RW.picker.hide();
        // A video already known to match is themed at once, avoiding a flash of modern YouTube.
        const meta = RW.engine.cachedMeta(videoId) || await RW.engine.videoMeta(videoId);
        if (mine !== run) return;
        const year = meta?.cid === active.cid && +meta.date.slice(0, 4);
        // Back and Forward return to the year that page was showing.
        if (year && year !== active.year && viaHistory) RW.setActive({ cid: active.cid, year });
        if (year !== RW.active.year) { clear(); return; }
        const era = theme('watch', year);
        await RW.watchPage.show(videoId, { cid: active.cid, year, layout: era.layout });
      } else clear();
    } catch (e) {
      console.warn('[YouTube Rewind]', e);
      if (mine === run) clear();
    }
  };

  RW.enter = (cid, year) => {
    RW.setActive({ cid, year });
    if (location.pathname === '/watch') {
      // Changing year from a video: that video isn't from the new year, so go to the channel.
      RW.engine.channelInfo(cid).then((c) => RW.goChannel(c));
      return;
    }
    route();
    scrollTo(0, 0);
  };
  RW.exit = () => {
    RW.setActive(null);
    RW.restoreComments();
    const title = document.querySelector('ytd-browse:not([hidden]) yt-page-header-renderer h1')?.textContent.trim();
    route();
    if (title) document.title = `${title} - YouTube`;
    window.dispatchEvent(new Event('resize'));
  };

  document.addEventListener('yt-navigate-finish', () => route().then(() => { viaHistory = false; }));
  window.addEventListener('popstate', () => { viaHistory = true; setTimeout(route); }, true);
  route();
})();
