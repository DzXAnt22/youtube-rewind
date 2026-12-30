// The "Rewind" button next to Subscribe on a normal channel page, and its year menu.
(() => {
  const RW = window.__ytRewind;
  const { h } = RW;
  let menu = null;
  let opener = null;

  const closeMenu = () => {
    if (!menu) return;
    menu.remove();
    menu = null;
    opener?.setAttribute('aria-expanded', 'false');
  };
  document.addEventListener('pointerdown', (e) => {
    if (menu && !menu.contains(e.target) && !opener?.contains(e.target)) closeMenu();
  }, true);
  window.addEventListener('resize', closeMenu);
  window.addEventListener('scroll', closeMenu, { passive: true });

  const onMenuKey = (e) => {
    const items = [...menu.querySelectorAll('button')];
    const at = items.indexOf(document.activeElement);
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (e.key === 'Escape') { closeMenu(); opener?.focus(); }
    else if (move !== undefined) items.at(move % items.length)?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const openMenu = async (button, cid) => {
    opener = button;
    const list = h('div.rw-menu-list', {}, h('div.rw-menu-note', { role: 'status' }, 'Finding years…'));
    const mine = menu = h('div.rw-menu', { role: 'menu', 'aria-label': 'Rewind to year', onkeydown: onMenuKey },
      h('div.rw-menu-title', {}, 'Rewind to'), list);
    const box = button.getBoundingClientRect();
    menu.style.top = `${Math.round(box.bottom + 8)}px`;
    menu.style.left = `${Math.round(Math.min(box.left, innerWidth - 200))}px`;
    menu.style.maxHeight = `${Math.max(180, Math.round(innerHeight - box.bottom - 24))}px`;
    document.body.append(menu);
    button.setAttribute('aria-expanded', 'true');
    try {
      const years = await RW.engine.uploads(cid).years();
      if (menu !== mine) return;
      if (!years.length) { list.replaceChildren(h('div.rw-menu-note', {}, 'No public videos')); return; }
      list.replaceChildren(...years.map((y) => h('button.rw-menu-item', {
        type: 'button', role: 'menuitem', onclick: () => { closeMenu(); RW.enter(cid, y); },
      }, y)));
      list.firstChild.focus({ preventScroll: true });
    } catch (e) {
      console.warn('[YouTube Rewind]', e);
      if (menu === mine) list.replaceChildren(h('div.rw-menu-note', {}, 'Couldn’t load the years. Close this and try again.'));
    }
  };

  const makeButton = (cid) => {
    const button = h('button.rw-picker-button', {
      type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'See this channel as it was in a past year',
      onclick: () => (menu ? closeMenu() : openMenu(button, cid)),
    }, RW.icon('rewind'), h('span', {}, 'Rewind'), RW.icon('caret'));
    return button;
  };

  const place = (cid) => {
    const page = document.querySelector('ytd-browse[page-subtype="channels"]:not([hidden])');
    if (!page) return;
    const existing = document.querySelector('.rw-picker');
    if (existing && page.contains(existing) && existing.dataset.cid === cid) return;
    // Current header, then the older one some accounts still get.
    const actions = page.querySelector('yt-flexible-actions-view-model') || page.querySelector('#channel-header #buttons, #inner-header-container #buttons');
    if (!actions) return;
    existing?.remove();
    actions.append(h('div.rw-picker.ytFlexibleActionsViewModelAction', { 'data-cid': cid }, makeButton(cid)));
  };

  // YouTube re-renders the header at will, so keep checking while a channel page is open.
  let timer = null;
  RW.picker = {
    show(cid) {
      RW.picker.hide();
      place(cid);
      timer = setInterval(() => place(cid), 500);
    },
    hide() {
      clearInterval(timer);
      closeMenu();
      document.querySelector('.rw-picker')?.remove();
    },
  };
})();
