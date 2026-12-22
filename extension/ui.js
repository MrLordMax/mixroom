// The panel shown on YouTube Music.
(() => {
  const D = globalThis.MixDSP;
  const engine = new globalThis.MixEngine();
  const room = new globalThis.MixRoomLink(engine);
  const settings = { name: '' };

  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v);
    }
    el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return el;
  }

  // The same drawing as icons/logo.svg.
  function logo() {
    const make = (tag, props, ...kids) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
      el.append(...kids);
      return el;
    };
    return make('svg', { viewBox: '0 0 128 128', width: 26, height: 26, 'aria-hidden': 'true', style: 'flex-shrink:0' },
      make('path', { fill: '#ffd23f', d: 'M34 4H94A30 30 0 0 1 124 34V78A30 30 0 0 1 94 108H60L36 125V108H34A30 30 0 0 1 4 78V34A30 30 0 0 1 34 4Z' }),
      make('path', { fill: 'none', stroke: '#1b1b1e', 'stroke-width': 12, 'stroke-linecap': 'round', d: 'M28 28V84M46 32V52M64 50V70M82 32V52M100 28V84' }));
  }

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .panel, .players { font: 14px/1.4 Roboto, system-ui, sans-serif; color: #f1f1f1; color-scheme: dark; }
    .panel { position: fixed; top: 72px; right: 16px; bottom: 88px; width: 360px; z-index: 2147483000;
      display: flex; flex-direction: column; background: #1b1b1e; border: 1px solid #38383d; border-radius: 12px;
      box-shadow: 0 12px 40px #000a; overflow: hidden auto; }
    [hidden] { display: none !important; }
    header { display: flex; align-items: center; gap: 8px; padding: 12px 8px 12px 16px; }
    header b { font-size: 16px; flex: 1; }
    header, section, footer, .note { flex-shrink: 0; }
    section { padding: 12px 16px; border-top: 1px solid #2d2d31; }
    .row { display: flex; gap: 8px; align-items: center; }
    .grow { flex: 1; min-width: 0; }
    .dim { color: #a9a9b0; font-size: 12px; }
    .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    button, input, select { font: inherit; color: inherit; border-radius: 8px; border: 1px solid #45454b; background: #28282c;
      padding: 6px 12px; min-height: 34px; }
    input { min-width: 0; width: 100%; }
    button { cursor: pointer; white-space: nowrap; }
    button:hover:not(:disabled) { background: #35353a; }
    button:disabled, input:disabled { opacity: .45; cursor: default; }
    button.main { background: #ffd23f; border-color: #ffd23f; color: #1b1b1e; font-weight: 600; }
    button.main:hover:not(:disabled) { background: #ffdf73; }
    button.plain { border: 0; background: none; padding: 6px 8px; color: #a9a9b0; }
    :focus-visible { outline: 2px solid #ffd23f; outline-offset: 1px; }
    .decks { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .deck { background: #242428; border: 1px solid #38383d; border-radius: 8px; padding: 8px 10px; min-width: 0; }
    .deck.live { border-color: #ffd23f; }
    .deck .t { font-weight: 600; }
    .bar { height: 3px; background: #45454b; border-radius: 2px; margin-top: 8px; overflow: hidden; }
    .bar i { display: block; height: 100%; width: 0; background: #ffd23f; }
    .fader { display: flex; align-items: center; gap: 10px; margin: 12px 0; }
    .fader input { padding: 0; accent-color: #ffd23f; border: 0; background: none; }
    .volume { display: flex; align-items: center; gap: 8px; margin-top: 8px; white-space: nowrap; }
    .volume input { padding: 0; min-height: 28px; accent-color: #ffd23f; border: 0; background: none; }
    .volume button { flex: 0 0 66px; min-height: 28px; padding: 2px 0; }
    .timer { font-variant-numeric: tabular-nums; color: #ffd23f; }
    .seg { display: flex; }
    .seg button { border-radius: 0; flex: 1; padding: 6px 10px; }
    .seg button:first-child { border-radius: 8px 0 0 8px; }
    .seg button:last-child { border-radius: 0 8px 8px 0; border-left: 0; }
    .seg button[aria-pressed=true] { background: #f1f1f1; color: #1b1b1e; border-color: #f1f1f1; }
    label { display: block; }
    label select { width: 100%; margin-top: 2px; }
    .code { font: 600 22px/1.2 ui-monospace, Consolas, monospace; letter-spacing: 3px; user-select: all; }
    .list { flex: 1; min-height: 48px; overflow-y: auto; padding: 0 8px 8px; }
    .song { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; border: 0; background: none; padding: 6px 8px; }
    .song .n { text-align: right; font-variant-numeric: tabular-nums; }
    .song.now .t, .song.next .t { color: #ffd23f; }
    .song.done { opacity: .5; }
    .drop { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; gap: 12px; padding: 12px; background: #1b1b1ef2; }
    .zone { flex: 1; display: grid; place-content: center; text-align: center; border: 2px dashed #6b6b73; border-radius: 10px; font-size: 16px; font-weight: 600; }
    .zone * { pointer-events: none; }
    .zone.over { border-color: #ffd23f; background: #ffd23f22; color: #ffd23f; }
    .hoveradd { position: fixed; z-index: 2147482999; font: 600 13px/1.2 Roboto, system-ui, sans-serif; color: #1b1b1e; background: #ffd23f; border-color: #ffd23f; }
    .hoveradd:hover:not(:disabled) { background: #ffdf73; }
    .chat { position: fixed; right: 384px; bottom: 88px; width: 300px; height: min(460px, calc(100vh - 160px)); z-index: 2147483000; }
    .panel.chat { top: auto; }
    .people { display: flex; flex-wrap: wrap; gap: 4px 6px; margin: 6px 0 10px; max-height: 76px; overflow-y: auto; }
    .people span { max-width: 100%; padding: 2px 8px; font-size: 12px; background: #2d2d31; border-radius: 10px; }
    .people .host { background: #ffd23f; color: #1b1b1e; font-weight: 600; }
    .log { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 16px; display: flex; flex-direction: column; gap: 8px; overflow-wrap: anywhere; }
    .log .by { font-weight: 600; font-size: 12px; color: #c9c9d0; }
    .ask { margin-top: 2px; padding: 8px 10px; background: #242428; border: 1px solid #45454b; border-radius: 8px; }
    .ask .row { margin-top: 8px; gap: 6px; flex-wrap: wrap; }
    .ask button { font-size: 12px; min-height: 28px; padding: 3px 9px; }
    .badge { display: inline-block; min-width: 18px; margin-left: 6px; padding: 0 5px; font-size: 11px; line-height: 18px; text-align: center; color: #1b1b1e; background: #ffd23f; border-radius: 9px; }
    @media (max-width: 760px) { .chat { right: 16px; } }
    footer { margin-top: auto; padding: 8px 16px; border-top: 1px solid #2d2d31; }
    .note { padding: 8px 16px; font-size: 13px; background: #2f2b1c; color: #ffe28a; }
    .update { font-size: 13px; background: #ffd23f; color: #1b1b1e; }
    .update a { color: inherit; font-weight: 600; }
    .players { position: fixed; left: 16px; bottom: 88px; z-index: 2147483000; display: flex; gap: 8px; padding: 8px;
      background: #1b1b1e; border: 1px solid #38383d; border-radius: 12px; }
    .players.away { left: -3000px; }
    .players iframe { width: 340px; height: 440px; border: 0; border-radius: 6px; background: #000; }
    .players iframe:last-child { display: none; }
    @media (max-height: 700px) { .panel { top: 8px; bottom: 8px; } }
  `;

  const host = h('div', { id: 'mixroom' });
  const root = host.attachShadow({ mode: 'open' });
  // Stop YouTube Music's keyboard shortcuts from firing while someone types here.
  for (const type of ['keydown', 'keyup', 'keypress']) host.addEventListener(type, (e) => e.stopPropagation());

  const ui = {};
  const deckCard = (name) => {
    const c = { title: h('div', { className: 't cut' }), sub: h('div', { className: 'dim cut' }), fill: h('i') };
    c.el = h('div', { className: 'deck' }, h('div', { className: 'dim' }, `Deck ${name}`), c.title, c.sub, h('div', { className: 'bar' }, c.fill));
    return c;
  };
  const act = (fn) => () => Promise.resolve(fn()).catch((e) => note(e.message));

  ui.note = h('div', { className: 'note', role: 'status', hidden: true });
  ui.footer = h('footer', { className: 'dim' }, `Works best in Brave, with fewer ads. Version ${chrome.runtime.getManifest().version}`);
  ui.cards = [deckCard('A'), deckCard('B')];
  ui.fader = h('input', {
    type: 'range', min: 0, max: 1, step: 0.005, value: 0, 'aria-label': 'Crossfader',
    oninput: () => engine.setFader(Number(ui.fader.value)),
  });
  ui.play = h('button', { onclick: act(playButton) });
  ui.cue = h('button', { title: 'Start the next song silently, in time with this one', onclick: act(() => engine.cue()) }, 'Cue');
  ui.mix = h('button', { className: 'main grow', onclick: act(() => engine.mixNow()) }, 'Mix now');
  ui.auto = h('button', { onclick: () => setAuto(true) }, 'Auto');
  ui.manual = h('button', { onclick: () => setAuto(false) }, 'Manual');
  ui.beats = h('select', { onchange: () => save({ beats: (engine.beats = Number(ui.beats.value)) }) },
    [8, 16, 32].map((n) => h('option', { value: n }, `${n} beats`)));
  ui.style = h('select', { onchange: () => save({ style: (engine.style = ui.style.value) }) },
    [['smooth', 'Smooth'], ['rise', 'Rise'], ['bass', 'Bass swap']].map(([v, t]) => h('option', { value: v }, t)));
  ui.hint = h('div', { className: 'dim', style: 'margin-top:8px' });
  ui.usePage = h('button', { hidden: true, onclick: () => loadPage(true) }, 'Use this playlist');
  ui.count = h('div', { className: 'dim grow' });
  ui.list = h('div', { className: 'list' });

  ui.name = h('input', { placeholder: 'Needed to join a room', maxLength: 24, onchange: () => save({ name: ui.name.value.trim() }) });
  ui.join = h('input', { placeholder: 'Room code', 'aria-label': 'Room code', onkeydown: (e) => e.key === 'Enter' && join() });
  ui.roomOff = h('div', {},
    h('div', { className: 'row' }, h('div', { className: 'grow' }, ui.join), h('button', { onclick: join }, 'Join'),
      h('button', { className: 'main', onclick: create }, 'Create room')),
    h('label', { className: 'dim row', style: 'margin-top:8px' }, h('span', { style: 'white-space:nowrap' }, 'Your name'), ui.name));
  ui.code = h('div', { className: 'code' });
  ui.people = h('div', { className: 'dim cut' });
  ui.copy = h('button', { onclick: copyCode }, 'Copy code');
  ui.chatButton = h('button', { onclick: () => openChat(chat.hidden) }, 'Chat');
  ui.roomOn = h('div', {},
    h('div', { className: 'row' }, h('div', { className: 'grow' }, ui.code), ui.chatButton, ui.copy, h('button', { onclick: () => room.leave() }, 'Leave')),
    ui.people);

  ui.controls = h('div', {},
    h('div', { className: 'row' }, ui.play, ui.cue, ui.mix),
    h('div', { className: 'row', style: 'margin-top:10px;align-items:end' },
      h('div', { className: 'seg' }, ui.auto, ui.manual),
      h('label', { className: 'dim grow' }, 'Length', ui.beats),
      h('label', { className: 'dim grow' }, 'Style', ui.style)));
  ui.mute = h('button', { onclick: () => setVolume(engine.volume || 0.5, !engine.muted && engine.volume > 0) });
  ui.volume = h('input', {
    type: 'range', min: 0, max: 100, step: 1, 'aria-label': 'Your volume',
    oninput: () => setVolume(Number(ui.volume.value) / 100, false),
  });
  ui.percent = h('span', { style: 'width:34px;text-align:right' });
  ui.timer = h('span', { className: 'timer', role: 'timer', title: 'How long this session has been running' });
  ui.listHead = h('section', { className: 'row' }, ui.count, ui.usePage);
  ui.showPlayers = h('button', { className: 'plain', onclick: () => ((ui.wantPlayers = !ui.wantPlayers), quick()) }, 'Show players');
  const panel = h('div', { className: 'panel', role: 'region', 'aria-label': 'MixRoom', hidden: true },
    h('header', {}, logo(), h('b', {}, 'MixRoom'), ui.timer, ui.showPlayers,
      h('button', { className: 'plain', 'aria-label': 'Close panel', onclick: () => (panel.hidden = true) }, '✕')),
    ui.note,
    h('section', {}, ui.roomOff, ui.roomOn),
    h('section', {}, h('div', { className: 'decks' }, ui.cards.map((c) => c.el)),
      ui.faderRow = h('div', { className: 'fader dim' }, 'A', ui.fader, 'B'), ui.controls, ui.hint,
      h('div', { className: 'volume dim', title: 'Only changes what you hear' }, 'Your volume', ui.volume, ui.percent, ui.mute)),
    ui.listHead, ui.list,
    ui.footer);
  ui.headcount = h('b', {});
  ui.names = h('div', { className: 'people' });
  ui.rename = h('input', {
    maxLength: 24,
    onkeydown: (e) => e.key === 'Enter' && ui.rename.blur(),
    onchange: () => {
      const name = ui.rename.value.trim();
      if (name) {
        ui.name.value = name;
        save({ name });
        room.rename(name);
      }
      ui.rename.value = room.name;
    },
  });
  ui.log = h('div', { className: 'log', role: 'log', 'aria-label': 'Chat messages' });
  ui.say = h('input', { placeholder: 'Message', 'aria-label': 'Message', maxLength: 300, onkeydown: (e) => e.key === 'Enter' && sendMessage() });
  const chat = h('div', { className: 'panel chat', role: 'region', 'aria-label': 'Room chat', hidden: true },
    h('header', {}, ui.headcount, h('button', { className: 'plain', 'aria-label': 'Close chat', onclick: () => openChat(false) }, '✕')),
    h('section', { style: 'padding-top:8px' }, ui.names,
      h('label', { className: 'dim row' }, h('span', { style: 'white-space:nowrap' }, 'Change your name'), ui.rename)),
    ui.log,
    h('section', { className: 'row' }, ui.say, h('button', { className: 'main', onclick: sendMessage }, 'Send')));
  ui.players = h('div', { className: 'players away' }, engine.decks.map((d) => d.frame));
  const zone = (label, sub, next) => {
    const el = h('div', {
      className: 'zone',
      ondragover: (e) => (e.preventDefault(), el.classList.add('over')),
      ondragleave: () => el.classList.remove('over'),
      ondrop: (e) => {
        e.preventDefault();
        const track = dragged ?? trackFromLink(e.dataTransfer);
        const group = /\/(browse|playlist)\b/.test(e.dataTransfer.getData('text/uri-list'));
        endDrag();
        if (track) addSong(track, next);
        else note(group ? "That's an album or playlist. Open it, then drag a song from it." : "That isn't a song.");
      },
    }, label, h('div', { className: 'dim' }, sub));
    return el;
  };
  ui.dropNext = h('div', {}, 'Play next');
  ui.dropAdd = zone('Add to list', 'Auto will play it when it matches', false);
  ui.dropHelp = h('span', {});
  ui.drop = h('div', { className: 'drop', hidden: true }, zone(ui.dropNext, ui.dropHelp, true), ui.dropAdd);
  panel.append(ui.drop);
  ui.hoverAdd = h('button', { className: 'hoveradd', hidden: true, onclick: () => hovered && addSong(trackFromRow(hovered), true) }, 'Play next');
  root.append(h('style', { textContent: CSS }), panel, chat, ui.players, ui.hoverAdd);
  document.body.append(host);

  // ---- chat ----

  let unread = 0;
  function openChat(open) {
    chat.hidden = !open;
    if (open) unread = 0;
    renderChat();
    render();
    if (open) ui.log.scrollTop = ui.log.scrollHeight;
  }

  function sendMessage() {
    if (room.say(ui.say.value)) ui.say.value = '';
    ui.say.focus();
  }

  function accept(m, next) {
    addSong(m.song, next);
    room.answer(m.id, next ? 'next' : 'added');
  }

  const ANSWERS = { next: 'Playing next', added: 'Added to the list', declined: 'Declined' };

  function renderChat() {
    const atEnd = ui.log.scrollHeight - ui.log.scrollTop - ui.log.clientHeight < 40;
    ui.log.replaceChildren(...room.messages.map((m) => {
      if (!m.from) return h('div', { className: 'dim' }, m.text);
      const by = h('div', { className: 'by' }, m.from === room.me ? 'You' : m.name);
      if (!m.song) return h('div', {}, by, m.text);
      return h('div', {}, by, h('div', { className: 'ask' },
        h('div', { className: 'dim' }, 'Song request'), h('div', { className: 't' }, m.song.title), h('div', { className: 'dim' }, m.song.artist),
        m.answer ? h('div', { className: 'dim', style: 'margin-top:4px' }, ANSWERS[m.answer] ?? '')
          : room.role === 'host' ? h('div', { className: 'row' },
            h('button', { className: 'main', onclick: () => accept(m, true) }, 'Play next'),
            h('button', { onclick: () => accept(m, false) }, 'Add to list'),
            h('button', { onclick: () => room.answer(m.id, 'declined') }, 'Decline'))
          : h('div', { className: 'dim', style: 'margin-top:4px' }, 'Waiting for the host')));
    }));
    if (atEnd) ui.log.scrollTop = ui.log.scrollHeight;
  }

  room.addEventListener('chat', ({ detail: m }) => {
    const mine = m?.from === room.me;
    if (m?.answered) {
      if (mine) note(`"${m.song.title}": ${ANSWERS[m.answer].toLowerCase()}.`);
    } else if (m?.from && !mine) {
      if (chat.hidden) unread++;
      if (m.song && room.role === 'host') note(`${m.name} requested "${m.song.title}".`);
    }
    renderChat();
    render();
  });

  // ---- actions ----

  let noteTimer;
  function note(text) {
    ui.note.textContent = text;
    ui.note.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => (ui.note.hidden = true), 6000);
  }

  function save(change) {
    Object.assign(settings, change);
    chrome.storage.local.set({ settings });
    render();
  }

  function setVolume(volume, muted) {
    engine.setVolume(volume, muted);
    save({ volume: engine.volume, muted });
  }

  function setAuto(on) {
    engine.auto = on;
    save({ auto: on });
  }

  function quietPage() {
    document.querySelector('video')?.pause();
  }

  function playButton() {
    if (engine.phase !== 'idle') return engine.toggle();
    if (!engine.tracks.length) return note('Open a playlist first.');
    quietPage();
    return engine.playNow(engine.tracks[0].id);
  }

  function addSong(track, next) {
    if (room.role === 'guest') return note(room.request(track));
    engine.add(track);
    if (!next) return note(`Added "${track.title}" to the list.`);
    if (engine.phase === 'idle') return clickSong(track.id);
    if (track.id === engine.cur.id) return note('That song is already playing.');
    engine.pick(track.id);
    note(`"${track.title}" is next. Press Mix now to bring it in straight away.`);
  }

  // ---- adding songs from anywhere on YouTube Music ----

  const ROWS = 'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer, ytmusic-card-shelf-renderer';
  let dragged = null; // the song being dragged
  let hovered = null; // the page row under the mouse

  // Song links look like watch?v=ID. YouTube Music files some songs under podcast/ID instead.
  function songId(href) {
    const u = new URL(href, location.origin);
    const id = u.searchParams.get('v') ?? u.pathname.match(/^\/podcast\/([^/]+)$/)?.[1];
    return /^[\w-]{11}$/.test(id ?? '') ? id : null;
  }

  function trackFromRow(row) {
    if (!row || row.hasAttribute('unplayable')) return null;
    let id = null;
    for (const a of row.querySelectorAll('a[href]')) if ((id = songId(a.getAttribute('href')))) break;
    if (!id) return null;
    const text = (el) => el?.textContent.trim().replace(/\s+/g, ' ') || '';
    return {
      id,
      title: text(row.querySelector('.title')) || 'Untitled',
      artist: text(row.querySelector('a[href*="channel/"]')) || text(row.querySelector('.secondary-flex-columns, .subtitle')),
    };
  }

  // A YouTube link dragged in from another tab or window.
  function trackFromLink(data) {
    try {
      const u = new URL((data.getData('text/uri-list') || data.getData('text/plain')).split('\n')[0].trim());
      if (!/(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname)) return null;
      const id = songId(u.hostname.endsWith('youtu.be') ? `/watch?v=${u.pathname.slice(1)}` : u.href);
      return id ? { id, title: 'Song from a link', artist: '', fromLink: true } : null;
    } catch {
      return null;
    }
  }

  function startDrag(track) {
    dragged = track;
    ui.hoverAdd.hidden = true;
    panel.hidden = false;
    showDrop();
  }
  function showDrop() {
    const guest = room.role === 'guest';
    ui.dropNext.textContent = guest ? 'Request this song' : engine.phase === 'idle' ? 'Play now' : 'Play next';
    ui.dropHelp.textContent = guest ? 'The host decides what plays' : 'Drop here to choose this song';
    ui.dropAdd.hidden = guest;
    ui.drop.hidden = false;
  }
  function endDrag() {
    dragged = null;
    ui.drop.hidden = true;
    for (const z of ui.drop.children) z.classList.remove('over');
  }

  document.addEventListener('mouseover', (e) => {
    if (e.target === host) return; // the mouse is on this panel or the button itself
    hovered = e.target.closest?.(ROWS) ?? null;
    const track = !panel.hidden && trackFromRow(hovered);
    ui.hoverAdd.hidden = !track;
    if (!track) return;
    hovered.draggable = true;
    ui.hoverAdd.textContent = room.role === 'guest' ? 'Request' : engine.phase === 'idle' ? 'Play in MixRoom' : 'Play next';
    const row = hovered.getBoundingClientRect();
    const right = Math.min(row.right, (chat.hidden ? panel : chat).getBoundingClientRect().left) - 12;
    ui.hoverAdd.style.left = `${right - ui.hoverAdd.offsetWidth}px`;
    ui.hoverAdd.style.top = `${row.top + (Math.min(row.height, 64) - ui.hoverAdd.offsetHeight) / 2}px`;
  });
  window.addEventListener('scroll', () => (ui.hoverAdd.hidden = true), true);
  document.addEventListener('dragstart', (e) => {
    if (e.target === host) return;
    const track = trackFromRow(e.target.closest?.(ROWS) ?? e.target.parentElement?.closest(ROWS));
    if (!track) return;
    e.dataTransfer.setData('text/uri-list', `https://music.youtube.com/watch?v=${track.id}`);
    e.dataTransfer.effectAllowed = 'copyLink';
    startDrag(track);
  }, true);
  document.addEventListener('dragend', endDrag, true);
  document.addEventListener('dragleave', (e) => !e.relatedTarget && !dragged && endDrag());
  panel.addEventListener('dragenter', (e) => e.dataTransfer.types.includes('text/uri-list') && showDrop());

  // Clicking a song on the page would play it over the mix.
  document.addEventListener('play', (e) => {
    if (engine.phase === 'idle' || e.target.ownerDocument !== document) return;
    e.target.pause();
    note(room.role === 'guest' ? 'The host is choosing the music. Drag that song here to request it.' : 'To add that song to the mix, drag it here or use its Play next button.');
  }, true);

  function clickSong(id) {
    if (engine.phase === 'idle') {
      quietPage();
      engine.playNow(id);
    } else engine.pick(id);
  }

  // Everyone in a room has a name, so people know who is there.
  function myName() {
    const name = ui.name.value.trim();
    if (name) save({ name });
    else {
      note('Enter your name first.');
      ui.name.focus();
    }
    return name;
  }

  function create() {
    const name = myName();
    if (name) room.create(name);
  }

  function join() {
    const code = ui.join.value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) return note('Room codes have 6 letters or numbers.');
    const name = myName();
    if (!name) return;
    quietPage();
    engine.stop();
    engine.setTracks([]);
    engine.start(); // needs this click to be allowed to play sound
    room.join(code, name);
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(room.code);
      note('Code copied.');
    } catch {
      note(`Copy this code: ${room.code}`);
    }
  }

  // ---- reading the playlist from the page ----

  const pageList = () => {
    const u = new URL(location.href);
    return u.pathname === '/playlist' ? u.searchParams.get('list') : u.pathname.startsWith('/browse/') ? u.pathname : null;
  };

  function readPage() {
    const rows = document.querySelectorAll(
      ':is(ytmusic-playlist-shelf-renderer, ytmusic-shelf-renderer) ytmusic-responsive-list-item-renderer'
    );
    return [...rows].flatMap((r) => {
      const href = r.querySelector('a[href*="watch?v="]')?.getAttribute('href');
      const id = href && new URL(href, location.origin).searchParams.get('v');
      if (!id || r.hasAttribute('unplayable')) return [];
      return [{
        id,
        title: r.querySelector('.title')?.textContent.trim() || 'Untitled',
        artist: r.querySelector('.secondary-flex-columns')?.textContent.trim().replace(/\s+/g, ' ') || '',
      }];
    });
  }

  let source = null;
  function loadPage(force) {
    const list = pageList();
    if (!list || engine.follower) return;
    const tracks = readPage();
    if (tracks.length < 2) return force && note('No songs found on this page yet.');
    // Long playlists load more rows as the page scrolls, so keep adding them.
    const own = engine.tracks.filter((t) => t.added);
    const listed = engine.tracks.length - own.length;
    const grew = list === source && tracks.length > listed + own.filter((t) => tracks.some((x) => x.id === t.id)).length;
    if (!force && !grew && listed) return;
    source = list;
    engine.setTracks([...own, ...tracks]);
  }
  setInterval(() => {
    loadPage(false);
    ui.usePage.hidden = engine.follower || !pageList() || pageList() === source;
  }, 1500);

  // ---- drawing ----

  const facts = (id) => {
    const i = engine.info[id];
    if (i) return `${Math.round(i.bpm)} BPM · ${i.camelot}`;
    if (engine.scanning === id) return 'Scanning…';
    return engine.failed.has(id) ? "Can't play" : engine.unscanned.has(id) ? 'No BPM' : '';
  };

  let listSig = '';
  let wasOn = false;
  function render() {
    const inRoom = room.status === 'on';
    if (inRoom && !wasOn) {
      chat.hidden = false;
      ui.rename.value = room.name;
    }
    if (!room.role) {
      chat.hidden = true;
      unread = 0;
    }
    // Losing the connection for a moment keeps the chat as it was.
    wasOn = inRoom || (wasOn && !!room.role);
    const count = room.people.length;
    ui.headcount.textContent = !inRoom ? 'Reconnecting…' : count === 1 ? '1 person here' : `${count} people here`;
    ui.names.replaceChildren(...room.people.map((p) =>
      h('span', { className: p.host ? 'cut host' : 'cut' }, p.name + (p.host ? ' · host' : '') + (p.id === room.me ? ' (you)' : ''))));
    ui.say.disabled = ui.rename.disabled = !inRoom;
    ui.chatButton.replaceChildren('Chat', ...(unread ? [h('span', { className: 'badge' }, String(unread))] : []));
    const guest = room.role === 'guest';
    const { phase } = engine;
    ui.roomOff.hidden = !!room.role;
    ui.roomOn.hidden = !room.role;
    ui.code.textContent = room.status === 'on' ? room.code : room.recovering ? 'Reconnecting…' : 'Connecting…';
    ui.copy.hidden = room.status !== 'on';
    ui.people.textContent = room.people.length
      ? `${count === 1 ? '1 person' : `${count} people`} here: ${room.people.map((p) => p.name + (p.host ? ' (host)' : '')).join(', ')}`
      : room.found ? 'Found the room. Connecting to the host…' : 'Finding the room…';
    ui.controls.hidden = ui.faderRow.hidden = guest;
    ui.listHead.hidden = ui.list.hidden = guest;
    ui.play.textContent = phase === 'idle' ? 'Start' : engine.playing ? 'Pause' : 'Play';
    ui.cue.disabled = ui.mix.disabled = phase !== 'playing' || !engine.playing || engine.tracks.length < 2;
    ui.auto.setAttribute('aria-pressed', engine.auto);
    ui.manual.setAttribute('aria-pressed', !engine.auto);
    ui.beats.value = engine.beats;
    ui.style.value = engine.style;
    const silent = engine.muted || engine.volume === 0;
    ui.volume.value = engine.muted ? 0 : Math.round(engine.volume * 100);
    ui.percent.textContent = `${ui.volume.value}%`;
    ui.mute.textContent = silent ? 'Unmute' : 'Mute';

    const next = guest ? room.host?.next : engine.track(engine.nextId);
    ui.cards.forEach((c, i) => {
      const live = i === engine.live;
      const t = engine.track(engine.decks[i].id) ?? (live ? null : next);
      c.el.classList.toggle('live', live && phase !== 'idle');
      c.title.textContent = c.title.title = t?.title ?? (live ? 'Nothing playing' : 'Next song');
      c.sub.textContent = t ? facts(t.id) || t.artist : '\u00a0';
    });

    if (!guest) {
      const from = engine.info[engine.cur.id];
      const scanned = engine.tracks.filter((t) => engine.info[t.id]).length;
      ui.count.textContent = engine.tracks.length
        ? `${engine.tracks.length} songs, ${scanned} scanned`
        : 'Open a playlist, or drag songs in from anywhere on YouTube Music.';
      const rows = engine.tracks.map((t) => {
        const m = from && engine.info[t.id] && t.id !== engine.cur.id ? D.match(from, engine.info[t.id]) : null;
        const state = t.id === engine.cur.id ? 'now' : t.id === engine.nextId ? 'next' : engine.played.has(t.id) ? 'done' : '';
        const tag = state === 'now' ? 'Playing' : state === 'next' ? 'Next' : m ? `${Math.round(m.score * 100)}% match` : '';
        return [t, state, facts(t.id), tag];
      });
      const sig = JSON.stringify(rows);
      if (sig !== listSig) {
        listSig = sig;
        const top = ui.list.scrollTop;
        ui.list.replaceChildren(...rows.map(([t, state, info, tag]) =>
          h('button', { className: `song ${state}`, title: 'Play this next', onclick: () => clickSong(t.id) },
            h('div', { className: 'grow' }, h('div', { className: 't cut' }, t.title), h('div', { className: 'dim cut' }, t.artist)),
            h('div', { className: 'n dim' }, h('div', {}, info || '\u2013'), h('div', {}, tag)))));
        ui.list.scrollTop = top;
      }
    }
    showTimer();
    quick();
  }

  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // The room's age, or how long you've been mixing on your own.
  function showTimer() {
    const since = room.role ? room.startedAt : engine.phase === 'idle' ? null : engine.startedAt;
    ui.timer.hidden = since === null;
    if (since === null) return;
    const s = Math.max(0, Math.floor(((room.role ? room.now() : Date.now()) - since) / 1000));
    const two = (n) => String(n).padStart(2, '0');
    const hours = Math.floor(s / 3600);
    ui.timer.textContent = `${hours ? `${hours}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`;
  }
  setInterval(showTimer, 500);

  // The parts that move all the time.
  function quick() {
    const { phase, mixInfo } = engine;
    const canFade = phase === 'cued' || phase === 'fading';
    ui.fader.disabled = room.role === 'guest' || !canFade;
    if (root.activeElement !== ui.fader || phase !== 'cued') ui.fader.value = engine.fade;
    ui.cards.forEach((c, i) => {
      const d = engine.decks[i];
      const len = d.video?.duration;
      c.fill.style.width = d.ready && len ? `${Math.min(100, Math.max(0, (d.position() / len) * 100))}%` : '0';
    });
    const ad = engine.decks.slice(0, 2).some((d) => d.id && d.inAd());
    for (const d of engine.decks) d.frame.style.visibility = d.id ? '' : 'hidden';
    ui.players.classList.toggle('away', !ui.wantPlayers && !ad);
    ui.showPlayers.textContent = ui.wantPlayers ? 'Hide players' : 'Show players';
    const left = phase === 'playing' ? engine.timeLeft() : Infinity;
    const texts = {
      idle: room.role === 'guest' ? 'Waiting for the host to start the music.' : 'Press Start, or click a song.',
      loading: 'Loading…',
      cueing: mixInfo?.matched ? 'Matching the beat…' : 'Starting the next song. Tempos are too far apart to match, so this will be a plain fade.',
      cued: 'Ready. Drag the crossfader to mix.',
      fading: 'Mixing…',
      playing: !engine.playing ? 'Paused.'
        : room.role === 'guest' ? 'In sync with the host.'
        : !engine.nextId ? 'Looking for the next song…'
        : !Number.isFinite(left) ? ''
        : engine.auto ? `Next mix in ${clock(Math.max(0, left))}.`
        : `${clock(Math.max(0, left))} until this song runs out. If you haven't mixed by then, it will mix by itself.`,
    };
    ui.hint.textContent = ad ? 'An ad is playing in a player. The mix continues after it.' : texts[phase];
  }

  engine.addEventListener('change', render);
  engine.addEventListener('tick', () => !panel.hidden && quick());
  engine.addEventListener('note', (e) => note(e.detail));
  engine.addEventListener('scanned', (e) => chrome.storage.local.set({ [`song:${e.detail}`]: engine.info[e.detail] }));
  room.addEventListener('change', render);
  chrome.runtime.onMessage.addListener((m) => {
    if (m !== 'toggle') return;
    panel.hidden = !panel.hidden;
    chat.hidden = panel.hidden || !room.role;
  });

  chrome.storage.local.get(null).then((all) => {
    Object.assign(settings, all.settings);
    for (const [k, v] of Object.entries(all)) if (k.startsWith('song:')) engine.info[k.slice(5)] = v;
    engine.auto = settings.auto ?? true;
    engine.beats = settings.beats ?? 16;
    engine.style = settings.style ?? 'smooth';
    engine.setVolume(settings.volume ?? 1, settings.muted ?? false);
    ui.name.value = settings.name;
    panel.hidden = false;
    render();
  });

  chrome.runtime.sendMessage('update?').then((found) => {
    if (!found) return;
    ui.footer.className = 'update';
    ui.footer.replaceChildren(`Version ${found.version} is out. `, h('a', { href: found.page, target: '_blank', rel: 'noopener' }, 'Get the update'),
      ` (you have ${chrome.runtime.getManifest().version})`);
  }, () => {});

  globalThis.MixRoom = { engine, room };
})();
