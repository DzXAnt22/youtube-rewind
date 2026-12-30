// Limits the comments under a rewound video to the ones written in that year.
//
// YouTube has no date filter, but the "Newest" order pages through comments by timestamp: each
// continuation token holds the time to carry on from. A token written for midnight on 1 January
// therefore lands on the year's last comment, and one for any other moment shows which comments
// came before it, which is also how they are dated. YouTube's own comment section still draws
// everything (so likes, replies and posting keep working); only the data it receives is changed.
(() => {
  const RW = window.__ytRewind;
  const { int, blob, encode, decode } = RW.proto;
  const { fetch } = window;
  const PAGE = 20;
  const text = (s) => ({ runs: [{ text: s }] });

  // ---------------------------------------------------------------- Continuation tokens
  // Every position token starts with this header. If YouTube changes it, a current one is read
  // from a real token (see firstPage).
  let head = [10, 8, 8, 128, 4, 21, 23, 183, 209, 56];
  const seconds = (year) => Date.UTC(year, 0, 1) / 1000;
  const position = (kind, sec) => `${kind}--${encode([
    ...head, ...blob(4, blob(1, [...int(1, sec), ...int(2, 0)])), ...int(10, 0), ...int(11, 1),
  ])}`;
  const listToken = (videoId, sec) => encodeURIComponent(encode([
    ...blob(2, blob(2, videoId)), ...int(3, 6),
    ...blob(6, [
      ...(sec == null ? [] : blob(1, position('get_newest_first', sec))),
      ...blob(4, [...blob(4, videoId), ...int(6, 1), ...int(15, sec == null ? 2 : 1)]),
      ...(sec == null ? [] : int(5, 20)),
      ...blob(8, 'comments-section'),
    ]),
  ], true));

  // The fields of a protobuf message: [number, value, raw bytes including the tag].
  const fields = (b) => {
    const out = [];
    let i = 0;
    const varint = () => {
      for (let value = 0, scale = 1; ; scale *= 128) {
        const byte = b[i++];
        if (byte === undefined) throw new Error('Truncated token');
        value += (byte & 127) * scale;
        if (byte < 128) return value;
      }
    };
    while (i < b.length) {
      const start = i;
      const tag = varint();
      let value = null;
      if (tag % 8 === 0) value = varint();
      else if (tag % 8 === 2) { const size = varint(); value = b.slice(i, i + size); i += size; }
      else i += tag % 8 === 5 ? 4 : 8;
      out.push([Math.floor(tag / 8), value, b.slice(start, i)]);
    }
    return out;
  };
  const field = (b, num) => fields(b).find((f) => f[0] === num)?.[1];
  const parse = (token) => fields(decode(decodeURIComponent(token)));
  const inner = (token) => parse(token).find((f) => f[0] === 6)?.[1];
  const videoOf = (token) => String.fromCharCode(...field(parse(token).find((f) => f[0] === 2)[1], 2));
  const cursor = (token) => {
    const name = field(inner(token), 1);
    return name && decode(String.fromCharCode(...name).split('--')[1]);
  };
  const cursorTime = (token) => {
    const c = token && cursor(token);
    return c ? field(field(field(c, 4), 1), 1) : null;
  };
  // Replies run oldest to newest, so the same trick finds the first one written after the year.
  const repliesToken = (token, sec) => {
    const parts = fields(inner(token)).filter((f) => f[0] !== 1 && f[0] !== 5);
    const raw = (list) => list.flatMap((f) => f[2]);
    return encodeURIComponent(encode([
      ...raw(parse(token).filter((f) => f[0] !== 6)),
      ...blob(6, [
        ...blob(1, position('get_comment_with_replies_stream', sec)),
        ...raw(parts.filter((f) => f[0] < 5)), ...int(5, 10), ...raw(parts.filter((f) => f[0] > 5)),
      ]),
    ], true));
  };

  // ---------------------------------------------------------------- Reading responses
  const lists = (json) => (json.onResponseReceivedEndpoints || [])
    .map((e) => e.reloadContinuationItemsCommand || e.appendContinuationItemsAction).filter(Boolean);
  const tokenOf = (item) => RW.findAll(item?.continuationItemRenderer, 'continuationCommand')[0]?.token;
  const nextToken = (items) => tokenOf(items.at(-1));
  const idOf = (item) => {
    const view = item.commentThreadRenderer?.commentViewModel || item.commentViewModel;
    return (view?.commentViewModel || view)?.commentId;
  };
  // Every page starts with a copy of the pinned comment, whatever its date. It also comes up in
  // its proper place, so the copy can go.
  const isPinned = (item) => RW.findAll(item.commentThreadRenderer?.commentViewModel, 'pinnedText').length > 0;
  const commentsIn = (json) => RW.findAll(json, 'commentEntityPayload').filter((c) => c.properties);

  // A page as { entries, next }: each entry holds a comment's list item, its data, and the
  // data records ("mutations") YouTube needs to draw it. `shared` holds records for no one comment.
  const ownerOf = (mutation) => {
    try {
      const key = decode(decodeURIComponent(mutation.entityKey));
      return String.fromCharCode(...key.slice(2, 2 + key[1])).split('/')[0]; // "<comment id>/12"
    } catch { return null; } // not every kind of record has a readable key
  };
  const read = (json) => {
    const items = lists(json).flatMap((l) => l.continuationItems || []);
    const data = new Map(commentsIn(json).map((c) => [c.properties.commentId, c]));
    const records = new Map();
    const shared = [];
    for (const m of json.frameworkUpdates?.entityBatchUpdate?.mutations || []) {
      const id = ownerOf(m);
      if (data.has(id)) records.set(id, [...(records.get(id) || []), m]);
      else shared.push(m);
    }
    return {
      shared,
      entries: items.filter((item) => idOf(item) && !isPinned(item))
        .map((item) => ({ id: idOf(item), item, data: data.get(idOf(item)), records: records.get(idOf(item)) || [] })),
      next: tokenOf(items.at(-1)),
    };
  };
  const limit = RW.limiter(20);
  const load = (token, extra) => limit(async () => read(await RW.api('next', { continuation: token, ...extra })));

  // ---------------------------------------------------------------- Dating
  // YouTube only gives rough ages counted from today. But asking for comments older than a given
  // moment shows which side of it each comment falls on, so checking the moments where the
  // wording changes ("2 months ago" to "3 months ago") dates every comment like the videos.
  const ageSteps = (year) => [1, 2, 3, 4, 5, 6, 7, 14, 21, 28, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]
    .map((days) => Math.floor(RW.fmt.viewedAt(year) / 1000) - days * 86400);
  // `steps` and the comments run newest to oldest. `divide` splits a list at a moment.
  const date = async (entries, year, steps, upper, divide) => {
    if (!entries.length) return;
    if (!steps.length) {
      const ago = RW.fmt.ago(new Date((upper - 1) * 1000).toISOString().slice(0, 19), year);
      for (const { data } of entries) {
        const edited = /\(.*\)$/.exec(data?.properties.publishedTime || '')?.[0];
        if (data) data.properties.publishedTime = [ago, edited].filter(Boolean).join(' ');
      }
      return;
    }
    const middle = steps.length >> 1;
    const [newer, older] = await divide(entries, steps[middle]);
    await Promise.all([
      date(newer, year, steps.slice(0, middle), upper, divide),
      date(older, year, steps.slice(middle + 1), steps[middle], divide),
    ]);
  };
  const splitAt = (entries, ids) => {
    const at = entries.findIndex((e) => ids.has(e.id));
    return at < 0 ? [entries, []] : [entries.slice(0, at), entries.slice(at)];
  };
  const idSet = (page) => new Set(page.entries.map((e) => e.id));

  // ---------------------------------------------------------------- The year's comments
  // The page ending with the year's last comment. An empty answer is double-checked, so a change
  // on YouTube's side is never mistaken for a video without comments.
  const firstPage = async (videoId, end) => {
    const page = await load(listToken(videoId, end));
    if (page.entries.length) return page;
    const { client, ...context } = window.ytcfg.get('INNERTUBE_CONTEXT');
    const newest = await load(listToken(videoId), { context: { ...context, client: { ...client, hl: 'en' } } });
    const real = newest.next && cursor(newest.next);
    if (real) {
      const current = fields(real).find((f) => f[0] === 1)?.[2];
      if (current && String(current) !== String(head)) {
        head = current;
        const retry = await load(listToken(videoId, end));
        if (retry.entries.length) return retry;
      }
    }
    const surelyOlder = newest.entries.some(({ data }) => {
      const years = +/^(\d+) years? ago/.exec(data?.properties.publishedTime)?.[1];
      return years && Date.now() / 1000 - years * 31557600 < end;
    });
    if (surelyOlder) throw new Error('YouTube did not return older comments');
    return page;
  };

  // Reads a video's comments from one year, 20 at a time. "Newest" goes straight back from
  // 31 December. "Top" reads every month side by side and puts the most liked first, so the
  // list isn't just the last hours of the year.
  const openYear = (videoId, year, uploaded, newestFirst) => {
    const start = seconds(year);
    const end = seconds(year + 1);
    const steps = ageSteps(year).filter((t) => t > Math.max(start, uploaded) && t < end);
    const pages = new Map(); // moment -> the page of comments just before it
    const before = (sec) => {
      if (!pages.has(sec)) {
        const page = sec === end ? firstPage(videoId, end) : load(listToken(videoId, sec));
        page.catch(() => pages.delete(sec));
        pages.set(sec, page);
      }
      return pages.get(sec);
    };
    const divide = async (entries, sec) => splitAt(entries, idSet(await before(sec)));

    const stream = (from, to) => {
      let upper = from;
      let page = () => before(from);
      const self = {
        done: false,
        async read() {
          const { entries, next } = await page();
          const [kept, past] = splitAt(entries, idSet(await before(to)));
          const reached = cursorTime(next);
          self.done = past.length > 0 || !next || (reached && reached < to);
          const lower = self.done ? to : reached || to;
          await date(kept, year, steps.filter((t) => t > lower && t < upper), upper, divide);
          upper = lower;
          page = () => load(next);
          return kept;
        },
      };
      return self;
    };

    let streams;
    const pool = [];
    const likes = ({ data }) => {
      const [, n, unit] = /([\d.,]+)\s*([KMB]?)/.exec(data?.toolbar?.likeCountNotliked || '') || [];
      return n ? parseFloat(n.replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[unit] || 1) : 0;
    };
    return {
      year,
      steps,
      async read() {
        if (!streams) {
          const [last] = await Promise.all([before(end), before(start)]);
          const single = newestFirst || !last.next || cursorTime(last.next) < start;
          // Months for most of a year; days and weeks for a video from its last few weeks.
          const months = steps.filter((t) => t <= RW.fmt.viewedAt(year) / 1000 - 30 * 86400);
          const edges = single ? [end, start] : [end, ...(months.length > 2 ? months : steps), start];
          streams = edges.slice(1).map((to, i) => stream(edges[i], to));
        }
        while (pool.length < PAGE && streams.some((s) => !s.done)) {
          const open = streams.filter((s) => !s.done);
          const results = await Promise.allSettled(open.map((s) => s.read()));
          if (results.every((p) => p.status === 'rejected')) throw results[0].reason;
          // Better to miss one month's comments than all of them.
          results.forEach((p, i) => { if (p.status === 'rejected') { open[i].done = true; console.warn('[YouTube Rewind]', p.reason); } });
          const parts = results.map((p) => p.value || []);
          const longest = Math.max(...parts.map((p) => p.length));
          for (let i = 0; i < longest; i++) pool.push(...parts.map((p) => p[i]).filter(Boolean));
          if (!newestFirst) pool.sort((a, b) => likes(b) - likes(a));
        }
        return { entries: pool.splice(0, PAGE), more: pool.length > 0 || streams.some((s) => !s.done) };
      },
    };
  };

  // ---------------------------------------------------------------- Replies
  // YouTube may show replies nested inside each other. Asked without the page's session details,
  // it lists the same replies flat, oldest first, which is what counting and dating need.
  const loadFlat = (token) => {
    const { clientName, clientVersion, hl, gl } = window.ytcfg.get('INNERTUBE_CONTEXT').client;
    return load(token, { context: { client: { clientName, clientVersion, hl, gl } } });
  };
  const REPLY_PAGES = 10;

  // Fetches a thread's first replies, and the first ones written after the year.
  const openThread = async (thread, year) => {
    const [first, after] = await Promise.all([loadFlat(thread.token), loadFlat(repliesToken(thread.token, seconds(year + 1)))]);
    Object.assign(thread, { first, later: idSet(after) });
  };

  // YouTube's reply counts cover every year. Recount for this one, and drop the button at zero.
  const trimReplies = async (item, s) => {
    const replies = item?.replies?.commentRepliesRenderer;
    const token = replies && RW.findAll(replies, 'continuationCommand')[0]?.token;
    if (!token) return;
    let caption = 'Replies';
    const thread = { token };
    s.threads.set(replies.targetId, thread);
    try {
      await openThread(thread, s.year);
      const [kept] = splitAt(thread.first.entries, thread.later);
      if (!kept.length) { delete item.replies; return; }
      if (kept.length < thread.first.entries.length || !thread.first.next) caption = `${kept.length} ${kept.length === 1 ? 'reply' : 'replies'}`;
    } catch (e) {
      console.warn('[YouTube Rewind]', e); // tried again when the thread is opened
    }
    for (const key of ['viewReplies', 'hideReplies']) {
      if (replies[key]?.buttonRenderer) replies[key].buttonRenderer.text = text(caption);
    }
  };

  // Every reply from the year in one thread, as reply id -> age.
  const ages = async (thread, s) => {
    if (!thread.later) await openThread(thread, s.year);
    const { token, first, later } = thread;
    let page = first;
    let [kept, past] = splitAt(first.entries, later);
    for (let i = 1; i < REPLY_PAGES && !past.length && page.next; i++) {
      page = await loadFlat(page.next);
      const [more, rest] = splitAt(page.entries, later);
      kept = [...kept, ...more];
      past = rest;
    }
    await date([...kept].reverse(), s.year, s.reader.steps, seconds(s.year + 1), async (entries, sec) => {
      const after = idSet(await loadFlat(repliesToken(token, sec)));
      const [older, newer] = splitAt([...entries].reverse(), after);
      return [newer.reverse(), older.reverse()];
    });
    return new Map(kept.map((e) => [e.id, e.data?.properties.publishedTime]));
  };

  const onReplies = async (json, list, s, thread) => {
    thread.ages ??= ages(thread, s);
    thread.ages.catch(() => { thread.ages = null; });
    const known = await thread.ages;
    const prune = (items) => {
      const kept = items.filter((item) => !idOf(item) || known.has(idOf(item)));
      for (const { commentThreadRenderer: reply } of kept) {
        const nested = reply?.replies?.commentRepliesRenderer;
        if (!nested?.subThreads) continue;
        nested.subThreads = prune(nested.subThreads);
        if (!nested.subThreads.length && !nested.contents?.length) delete reply.replies;
      }
      // Once a later reply turns up, everything after it is later too.
      return kept.length < items.length ? kept.filter(idOf) : kept;
    };
    list.continuationItems = prune(list.continuationItems);
    if (!list.continuationItems.length) list.continuationItems = [note(`No replies from ${s.year}.`)];
    for (const { properties } of commentsIn(json)) {
      if (known.get(properties.commentId)) properties.publishedTime = known.get(properties.commentId);
    }
  };

  // ---------------------------------------------------------------- Feeding YouTube's comment section
  // One per video, because a slow answer for the last video can arrive after the next has opened.
  const states = new Map(); // video id -> { videoId, year, reader, threads, token, failed }
  let asked = 0;
  const note = (message) => ({ messageRenderer: { text: text(message) } });

  // The invisible last item that makes YouTube fetch more once it's scrolled into view.
  const loader = (token) => ({
    continuationItemRenderer: {
      trigger: 'CONTINUATION_TRIGGER_ON_ITEM_SHOWN',
      continuationEndpoint: {
        commandMetadata: { webCommandMetadata: { sendPost: true, apiUrl: '/youtubei/v1/next' } },
        continuationCommand: { token, request: 'CONTINUATION_REQUEST_TYPE_WATCH_NEXT' },
      },
    },
  });

  // Puts the reader's next 20 comments into a response, in place of what YouTube sent.
  const fill = async (json, list, s) => {
    const { entries, more } = await s.reader.read();
    await Promise.all(entries.map((e) => trimReplies(e.item.commentThreadRenderer, s)));
    list.continuationItems = entries.map((e) => e.item);
    if (more) {
      // What this fetches is thrown away; it only has to be a valid request for more comments.
      const token = listToken(s.videoId, seconds(s.year + 1) + ++asked);
      list.continuationItems.push(loader(token));
    }
    // YouTube's own comments have to go: they'd put today's dates back on ones already shown.
    const mutations = [...read(json).shared, ...entries.flatMap((e) => e.records)];
    json.frameworkUpdates ??= {};
    json.frameworkUpdates.entityBatchUpdate = { ...json.frameworkUpdates.entityBatchUpdate, mutations };
    return entries.length;
  };

  const failure = (s, what) => {
    s.failed = true;
    return note(`Couldn't load ${what} from ${s.year}. Click here to try again.`);
  };

  const onFirstLoad = async (json, header, token, { year, uploaded }) => {
    const list = lists(json).find((l) => !l.continuationItems?.[0]?.commentsHeaderRenderer);
    if (!list) return;
    const videoId = videoOf(token);
    const newestFirst = !!header.sortMenu?.sortFilterSubMenuRenderer?.subMenuItems?.[1]?.selected;
    const s = { videoId, year, token, threads: new Map(), reader: openYear(videoId, year, uploaded, newestFirst) };
    try {
      if (!await fill(json, list, s)) list.continuationItems = [note(`No comments from ${year}.`)];
    } catch (e) {
      console.warn('[YouTube Rewind]', e);
      list.continuationItems = [failure(s, 'comments')];
    }
    header.countText = text(`Comments from ${year}`);
    header.rewound = `${videoId}.${year}`; // see guardComments
    states.set(videoId, s);
  };

  const videoOnPage = () => (location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null);

  // The year this video is rewound to, if it is.
  const rewound = async (videoId) => {
    // Upload times are in YouTube's own time zone, so leave a day's margin.
    const answer = (year, date) => ({ year, uploaded: date ? new Date(date + 'Z') / 1000 - 86400 : 0 });
    const meta = RW.engine.cachedMeta(videoId) || await RW.engine.videoMeta(videoId).catch(() => null);
    if (!meta) {
      const { rwPage, rwYear } = document.documentElement.dataset;
      return rwPage === 'watch' && videoOnPage() === videoId ? answer(+rwYear) : null;
    }
    if (meta.cid !== RW.active?.cid) return null;
    const year = +meta.date.slice(0, 4);
    // The router may still be deciding, so allow it a moment.
    return await RW.waitFor(() => RW.active?.year === year, 1500) ? answer(year, meta.date) : null;
  };

  const rewrite = async (json) => {
    const header = RW.findAll(lists(json), 'commentsHeaderRenderer')[0];
    if (header) {
      const token = RW.findAll(header.sortMenu, 'continuationCommand')[0]?.token;
      const found = token && await rewound(videoOf(token));
      if (!found) return false;
      await onFirstLoad(json, header, token, found);
      return true;
    }
    const list = lists(json)[0];
    if (!list?.continuationItems) return false;
    if (list.targetId === 'comments-section') {
      const next = nextToken(list.continuationItems);
      const s = states.get(next ? videoOf(next) : videoOnPage());
      if (!s) return false;
      try {
        await fill(json, list, s);
      } catch (e) {
        console.warn('[YouTube Rewind]', e);
        list.continuationItems = [failure(s, 'more comments')];
      }
      return true;
    }
    if (!list.targetId?.startsWith('comment-replies-item-')) return false;
    const root = list.targetId.split('.')[0]; // "<comment id>.<reply id>" when nested
    const s = [...states.values()].find((one) => one.threads.has(root));
    if (!s) return false;
    try {
      await onReplies(json, list, s, s.threads.get(root));
    } catch (e) {
      console.warn('[YouTube Rewind]', e);
      list.continuationItems = [note(`Couldn't load replies from ${s.year}.`)];
    }
    return true;
  };

  // ---------------------------------------------------------------- Hook
  window.fetch = async function (input, init) {
    const response = await fetch.call(this, input, init);
    const url = String(input?.url || input);
    if (!RW.active || !response.ok || location.pathname !== '/watch' || !/\/youtubei\/v1\/next\b/.test(url)) return response;
    try {
      const json = await response.clone().json();
      if (!await rewrite(json)) return response;
      const changed = new Response(JSON.stringify(json), { status: response.status, statusText: response.statusText, headers: { 'content-type': 'application/json; charset=UTF-8' } });
      Object.defineProperty(changed, 'url', { value: response.url });
      return changed;
    } catch (e) {
      console.warn('[YouTube Rewind] Comments could not be limited to the year.', e);
      return response; // guardComments keeps these hidden and tries again
    }
  };

  // ---------------------------------------------------------------- Comments already on the page
  const sectionOnPage = () => [...document.querySelectorAll('ytd-comments ytd-item-section-renderer')]
    .find((el) => el.data?.sectionIdentifier === 'comment-item-section' || headerOf(el));
  const headerOf = (section) => RW.findAll(section?.data?.header, 'commentsHeaderRenderer')[0];
  const reload = (section, token) => { section.data = { ...section.data, header: undefined, contents: [loader(token)] }; };

  // Safety net, run while a rewound video is open. Comments stay hidden (see base.css) until
  // they're known to have been filtered; any that got here another way are fetched again.
  const tries = new Map();
  RW.guardComments = (videoId, year) => {
    const section = sectionOnPage();
    const header = headerOf(section);
    const filtered = header?.rewound === `${videoId}.${year}`;
    document.documentElement.toggleAttribute('data-rw-comments', filtered);
    if (!header || filtered) return;
    const token = RW.findAll(header.sortMenu, 'continuationCommand')[0]?.token;
    if (!token || videoOf(token) !== videoId) return; // still the last video's
    const count = (tries.get(videoId) || 0) + 1;
    tries.set(videoId, count);
    console.warn('[YouTube Rewind] Reloading comments that were not filtered.', videoId);
    if (count <= 3) reload(section, token);
    else section.data = { ...section.data, header: undefined, contents: [note(`Couldn't load comments from ${year}.`)] };
  };

  document.addEventListener('yt-navigate-start', () => document.documentElement.removeAttribute('data-rw-comments'));
  document.addEventListener('click', (e) => {
    const s = states.get(videoOnPage());
    if (s?.failed && e.target.closest?.('ytd-comments ytd-message-renderer')) reload(sectionOnPage(), s.token);
  }, true);

  // Puts today's comments back after leaving the rewind without leaving the video.
  RW.restoreComments = () => {
    const s = states.get(videoOnPage());
    const section = sectionOnPage();
    states.clear();
    tries.clear();
    document.documentElement.removeAttribute('data-rw-comments');
    if (s && section) reload(section, s.token);
  };
})();
