// Finds every video a channel published in a given year.
//
// A channel's uploads live in a playlist (UU + channel id) sorted newest to oldest. YouTube's
// playlist continuation tokens are just an encoded offset, so any position can be fetched
// directly. That makes the year's start and end findable by binary search on exact publish
// dates, instead of scrolling through years of videos.
//
// YouTube cuts that playlist off at 20,000 videos. Older years on such channels come from the
// channel's own search with after:/before: filters.
(() => {
  const RW = window.__ytRewind;
  const PAGE = 100;
  const PLAYLIST_CAP = 20000;
  const probeLimit = RW.limiter(8);
  const metaLimit = RW.limiter(3);

  // ---------------------------------------------------------------- Continuation tokens (protobuf)
  const { int, blob, encode, base64 } = RW.proto;
  const offsetToken = (playlistId, offset) => {
    const position = 'PT:' + base64(int(1, offset)).replace(/=+$/, '');
    const params = encodeURIComponent(base64([...int(1, 1), ...blob(15, position)]));
    return encodeURIComponent(encode(blob(80226972, [
      ...blob(2, 'VL' + playlistId), ...blob(3, params), ...blob(35, playlistId),
    ]), true));
  };

  // ---------------------------------------------------------------- Parsing
  const parseLockup = (l) => {
    if (!l.contentId || (l.contentType && !/VIDEO/.test(l.contentType))) return null;
    const rows = RW.findAll(l.metadata, 'metadataParts');
    const viewPart = rows.flat().find((p) => p.leadingIcon) || rows.at(-1)?.[0];
    // Some old livestreams have no view count, which leaves their age in its place.
    const views = viewPart?.text?.content || '';
    const badge = RW.findAll(l.contentImage, 'thumbnailBadgeViewModel').map((b) => b.text).find((t) => /\d:\d\d/.test(t || ''));
    return {
      id: l.contentId,
      title: l.metadata?.lockupMetadataViewModel?.title?.content || '',
      length: badge || '',
      viewsText: /\bago$|^(Streamed|Premiered)\b/i.test(views) ? '' : views,
    };
  };
  const parseRenderer = (v) => v.videoId && {
    id: v.videoId,
    title: RW.text(v.title),
    length: RW.text(v.lengthText),
    viewsText: RW.text(v.shortViewCountText) || RW.text(v.videoInfo),
  };
  const parseVideos = (json) => [
    ...RW.findAll(json, 'lockupViewModel').map(parseLockup),
    ...RW.findAll(json, 'playlistVideoRenderer').map(parseRenderer),
    ...RW.findAll(json, 'videoRenderer').map(parseRenderer),
  ].filter(Boolean);

  // ---------------------------------------------------------------- Exact publish date and views
  const META_CAP = 4000;
  const meta = new Map(RW.local.get('meta') || []);
  let saveTimer;
  const saveMeta = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => RW.local.set('meta', [...meta].slice(-META_CAP)), 1000);
  };
  const pendingMeta = new Map();
  const fromPlayer = async (id) => {
    const p = await RW.api('player', { videoId: id });
    const m = p.microformat?.playerMicroformatRenderer;
    const date = m?.publishDate || m?.uploadDate;
    if (date) {
      return {
        date: date.slice(0, 19),
        views: +(p.videoDetails?.viewCount || m.viewCount) || 0,
        cid: p.videoDetails?.channelId || m.externalChannelId,
      };
    }
    return p.playabilityStatus?.status === 'ERROR' ? { gone: true } : null;
  };
  // Second source for when YouTube throttles the first. English is forced so the date parses.
  const fromWatchPage = async (id) => {
    const client = window.ytcfg.get('INNERTUBE_CONTEXT').client;
    const j = await RW.api('next', { videoId: id, context: { client: { ...client, hl: 'en' } } });
    const text = RW.text(RW.findAll(j, 'dateText')[0]);
    const day = /[A-Z][a-z]{2} \d{1,2}, \d{4}/.exec(text)?.[0];
    if (!day) return null;
    const d = new Date(day + ' 12:00 UTC');
    const views = RW.findAll(j, 'videoViewCountRenderer').map((v) => RW.text(v.viewCount))[0] || '';
    const owner = RW.findAll(j, 'videoOwnerRenderer')[0];
    return {
      date: d.toISOString().slice(0, 19),
      views: +views.replace(/\D/g, '') || 0,
      cid: RW.findAll(owner, 'browseId')[0],
    };
  };
  // Resolves to null only when the video really has no date. A lookup that merely failed
  // rejects, so that throttling can never pass for an answer and shift a year's edges.
  const fetchMeta = async (id) => {
    for (const wait of [0, 700, 2000]) {
      if (wait) await RW.sleep(wait);
      const value = await fromPlayer(id).catch(() => null) || await fromWatchPage(id).catch(() => null);
      if (value?.gone) return null;
      if (value) {
        meta.set(id, value);
        saveMeta();
        return value;
      }
    }
    throw new Error('YouTube is limiting requests right now');
  };
  const getMeta = (id, limit) => {
    if (meta.has(id)) return Promise.resolve(meta.get(id));
    if (!pendingMeta.has(id)) {
      pendingMeta.set(id, limit(() => fetchMeta(id)).finally(() => pendingMeta.delete(id)));
    }
    return pendingMeta.get(id);
  };
  // The visible text shortens long links; the real targets come alongside as ranges.
  const splitLinks = (d) => {
    const out = [];
    let at = 0;
    for (const run of d?.commandRuns || []) {
      const command = run.onTap?.innertubeCommand;
      const url = command?.urlEndpoint?.url || command?.commandMetadata?.webCommandMetadata?.url;
      if (!url || run.startIndex < at) continue;
      out.push({ text: d.content.slice(at, run.startIndex) }, { text: d.content.substr(run.startIndex, run.length), url });
      at = run.startIndex + run.length;
    }
    out.push({ text: (d?.content || '').slice(at) });
    return out.filter((part) => part.text);
  };
  const videoText = async (id) => {
    const j = await RW.api('next', { videoId: id });
    return {
      title: RW.text(RW.findAll(j, 'videoPrimaryInfoRenderer')[0]?.title),
      description: splitLinks(RW.findAll(j, 'attributedDescription')[0]),
    };
  };
  // For cards on screen: low concurrency, never throws.
  const videoMeta = (id) => getMeta(id, metaLimit).catch(() => null);
  const cachedMeta = (id) => meta.get(id);

  // ---------------------------------------------------------------- Channel
  const channels = new Map();
  const resolved = new Map(Object.entries(RW.session.get('urls') || {}));

  const resolveChannel = async (path) => {
    if (resolved.has(path)) return resolved.get(path);
    const direct = /^\/channel\/(UC[\w-]{22})/.exec(path);
    let cid = direct?.[1];
    let url = 'https://www.youtube.com' + path;
    // Some handles answer with a redirect to a second URL.
    for (let hop = 0; !cid && url && hop < 3; hop++) {
      const e = (await RW.api('navigation/resolve_url', { url })).endpoint;
      cid = e?.browseEndpoint?.browseId;
      url = e?.urlEndpoint?.url;
    }
    if (!cid?.startsWith('UC')) return null;
    resolved.set(path, cid);
    RW.session.set('urls', Object.fromEntries([...resolved].slice(-50)));
    return cid;
  };

  const channelInfo = (cid) => {
    if (!channels.has(cid)) {
      const load = async () => {
        const j = await RW.api('browse', { browseId: cid });
        const m = j.metadata?.channelMetadataRenderer || {};
        const vanity = m.vanityChannelUrl && new URL(m.vanityChannelUrl).pathname;
        const parts = RW.findAll(j.header, 'metadataParts').flat();
        const banner = RW.findAll(j.header, 'imageBannerViewModel')[0]?.image?.sources;
        const stats = parts.map((p) => ({ text: p.text?.content || '', label: p.accessibilityLabel || p.text?.content || '' }))
          .filter((p) => /\d/.test(p.text) && !p.text.startsWith('@'));
        return {
          cid,
          name: m.title || '',
          url: vanity || '/channel/' + cid,
          handle: vanity?.startsWith('/@') ? decodeURIComponent(vanity.slice(2)) : m.title || '',
          about: m.description || '',
          avatar: m.avatar?.thumbnails?.[0]?.url || '',
          banner: banner?.at(-1)?.url || '',
          subscribers: (stats[0]?.label || '').split(/,\s/)[0], // "27.2 million subscribers, 2.3K videos"
        };
      };
      channels.set(cid, load().catch((e) => { channels.delete(cid); throw e; }));
    }
    return channels.get(cid);
  };

  // ---------------------------------------------------------------- Uploads playlist
  class Uploads {
    constructor(cid) {
      this.cid = cid;
      this.playlistId = 'UU' + cid.slice(2);
      this.pages = new Map();
      this.bounds = new Map();
    }

    page(n) {
      if (!this.pages.has(n)) {
        const load = probeLimit(() => RW.api('browse', { continuation: offsetToken(this.playlistId, n * PAGE) }))
          .then(parseVideos)
          .catch((e) => { this.pages.delete(n); throw e; });
        this.pages.set(n, load);
      }
      return this.pages.get(n);
    }

    async at(i) {
      return (await this.page(Math.floor(i / PAGE)))[i % PAGE];
    }

    // Publish date at a position. A video without one borrows its older neighbour's.
    async dateAt(i) {
      for (let k = i; k < Math.min(i + 5, this.total); k++) {
        const v = await this.at(k);
        const m = v && (await getMeta(v.id, probeLimit));
        if (m) return m.date;
      }
      return null;
    }

    ready() {
      this.readyPromise ??= this.init().catch((e) => { this.readyPromise = null; throw e; });
      return this.readyPromise;
    }

    async init() {
      const j = await RW.api('browse', { browseId: 'VL' + this.playlistId });
      const videos = parseVideos(j);
      this.pages.set(0, Promise.resolve(videos));
      const digits = (t) => +RW.text(t).replace(/\D/g, '') || 0;
      this.total = videos.length < PAGE ? videos.length
        : digits(RW.findAll(j, 'numVideosText')[0]) || digits(RW.findAll(j, 'playlistSidebarPrimaryInfoRenderer')[0]?.stats?.[0]);
      // Hidden videos make the stated count too high: walk back to the last real one.
      while (this.total > PAGE) {
        const lastPage = Math.floor((this.total - 1) / PAGE);
        const size = (await this.page(lastPage)).length;
        if (size) { this.total = lastPage * PAGE + size; break; }
        this.total = lastPage * PAGE;
      }
      this.capped = this.total >= PLAYLIST_CAP - PAGE;
      if (!this.total) return;
      const [newest, oldest] = await Promise.all([this.dateAt(0), this.dateAt(Math.max(0, this.total - 1))]);
      this.newestYear = +(newest || '').slice(0, 4) || new Date().getFullYear();
      this.oldestYear = +(oldest || '').slice(0, 4) || 2005;
    }

    // First position published before Jan 1 of `year`. Probes several points per round in
    // parallel, first on page edges (cheap to share), then inside the one page left.
    bound(year) {
      if (!this.bounds.has(year)) {
        this.bounds.set(year, this.findBound(year).catch((e) => { this.bounds.delete(year); throw e; }));
      }
      return this.bounds.get(year);
    }

    async findBound(year) {
      if (year > this.newestYear) return 0;
      if (year <= this.oldestYear) return this.total;
      const cutoff = `${year}-01-01`;
      let lo = 0; // known to be on or after the cutoff
      let hi = this.total; // known to be before it (or the end)
      while (hi - lo > 1) {
        const step = hi - lo > PAGE ? Math.max(1, Math.ceil((hi - lo) / PAGE / 6)) * PAGE : Math.max(1, Math.ceil((hi - lo) / 6));
        const base = hi - lo > PAGE ? Math.floor(lo / PAGE) * PAGE : lo;
        const points = [];
        for (let i = base + step; i < hi; i += step) if (i > lo) points.push(i);
        if (!points.length) points.push(Math.floor((lo + hi) / 2));
        const dates = await Promise.all(points.map((i) => this.dateAt(i)));
        if (dates.every((d) => !d)) throw new Error('YouTube did not return publish dates');
        const firstOld = dates.findIndex((d) => d && d < cutoff);
        const newLo = points[(firstOld < 0 ? points.length : firstOld) - 1];
        if (firstOld >= 0) hi = points[firstOld];
        if (newLo !== undefined) lo = newLo;
      }
      return hi;
    }

    // Years with uploads, newest first.
    async years() {
      await this.ready();
      if (!this.total) return [];
      const span = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => from - i);
      const years = span(this.newestYear, this.oldestYear);
      if (!this.capped) return years;
      const older = span(this.oldestYear - 1, 2005);
      const found = await Promise.all(older.map((y) => this.searchYear(y).slice(0, 1).then((v) => v.length > 0, () => false)));
      return [...years, ...older.filter((_, i) => found[i])];
    }

    searchYear(year) {
      this.searches ??= new Map();
      if (!this.searches.has(year)) this.searches.set(year, new SearchYear(this.cid, year));
      return this.searches.get(year);
    }

    async year(year) {
      await this.ready();
      // On capped channels the oldest reachable year is cut off partway, so search it instead.
      if (this.capped && year <= this.oldestYear) return this.searchYear(year);
      const [start, end] = await Promise.all([this.bound(year + 1), this.bound(year)]);
      const list = new IndexedYear(this, start, end);
      await list.dropStrays(year);
      return list;
    }
  }

  // A year as a slice of the uploads playlist.
  class IndexedYear {
    constructor(uploads, start, end) {
      Object.assign(this, { uploads, start, total: Math.max(0, end - start), sortable: true, strays: new Set() });
    }

    // Uploads are sorted almost, but not perfectly, by publish date, so a neighbouring year's
    // video can sit just inside the edges. Those few positions get checked one by one.
    async dropStrays(year) {
      const near = new Set([0, 1, 2, this.total - 3, this.total - 2, this.total - 1].filter((i) => i >= 0 && i < this.total));
      await Promise.all([...near].map(async (i) => {
        const v = await this.uploads.at(this.start + i);
        const m = v && (await getMeta(v.id, probeLimit));
        if (m && +m.date.slice(0, 4) !== year) this.strays.add(v.id);
      }));
    }

    async slice(from, to, oldestFirst) {
      const last = Math.min(to, this.total);
      const idx = [];
      for (let i = Math.max(0, from); i < last; i++) idx.push(this.start + (oldestFirst ? this.total - 1 - i : i));
      return (await Promise.all(idx.map((i) => this.uploads.at(i)))).filter((v) => v && !this.strays.has(v.id));
    }

    // Position of a video within the year (newest first), or -1.
    async indexOf(id) {
      const count = Math.min(this.total, 1000);
      const near = (await Promise.all(Array.from({ length: count }, (_, i) => this.uploads.at(this.start + i)))).findIndex((v) => v?.id === id);
      if (near >= 0 || this.total <= 1000) return near;
      const j = await RW.api('next', { videoId: id, playlistId: this.uploads.playlistId });
      const at = RW.findAll(j, 'playlist').map((p) => p?.currentIndex).find((n) => n >= 0) ?? -1;
      return at >= this.start && at < this.start + this.total ? at - this.start : -1;
    }
  }

  // A year from channel search: YouTube's own order, total unknown until the end is reached.
  class SearchYear {
    constructor(cid, year) {
      Object.assign(this, { cid, year, items: [], total: Infinity, sortable: false, chain: Promise.resolve() });
    }

    async more() {
      const j = await probeLimit(() => RW.api('browse', this.token
        ? { continuation: this.token }
        : { browseId: this.cid, params: 'EgZzZWFyY2jyBgQKAloA', query: `after:${this.year - 1}-12-31 before:${this.year + 1}-01-01` }));
      const seen = new Set(this.items.map((v) => v.id));
      const fresh = parseVideos(j).filter((v) => !seen.has(v.id));
      this.items.push(...fresh);
      this.token = RW.findAll(j, 'continuationCommand')[0]?.token;
      if (!this.token || !fresh.length) this.total = this.items.length;
    }

    slice(from, to) {
      const run = this.chain.then(async () => {
        while (this.items.length < to && this.total === Infinity) await this.more();
        return this.items.slice(from, to);
      });
      this.chain = run.catch(() => {});
      return run;
    }

    async indexOf(id) {
      return (await this.slice(0, 60)).findIndex((v) => v.id === id);
    }
  }

  const uploads = new Map();
  RW.engine = {
    resolveChannel,
    channelInfo,
    videoMeta,
    videoText,
    cachedMeta,
    uploads: (cid) => {
      if (!uploads.has(cid)) uploads.set(cid, new Uploads(cid));
      return uploads.get(cid);
    },
  };
})();
