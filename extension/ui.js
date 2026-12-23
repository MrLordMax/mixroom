// The panel shown on YouTube Music. look.js has its styles, and draws the turntables, lights and clock.
(() => {
  const D = globalThis.MixDSP;
  const Look = globalThis.MixLook;
  const { icon, art } = Look;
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

  // For things updated many times a second: the page has no work to do unless they really change.
  const put = (el, text) => el.textContent !== text && (el.textContent = text);
  // What a button shows: a picture, with its name for screen readers and as a tip, or a picture and a word.
  function face(button, name, label, word) {
    if (button.face === name + label) return;
    button.face = name + label;
    button.replaceChildren(icon(name, word ? 17 : 18), ...(word ? [h('span', {}, label)] : []));
    if (!word) button.ariaLabel = button.title = label;
  }

  const host = h('div', { id: 'mixroom' });
  const root = host.attachShadow({ mode: 'open' });
  // quiet.js keeps every key pressed here away from YouTube Music, and passes it to this instead.
  globalThis.MixRoomKey = (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const field = e.composedPath()[0];
    if (field === ui.join) join();
    else if (field === ui.rename) ui.rename.blur();
    else if (field === ui.say) sendMessage();
  };

  const ui = {};

  // ---- the panel, from top to bottom ----

  ui.note = h('div', { className: 'note', role: 'status', hidden: true });
  ui.mute = h('button', { className: 'plain', onclick: () => setVolume(engine.volume || 0.5, !engine.muted && engine.volume > 0) });
  ui.volume = h('input', {
    type: 'range', min: 0, max: 100, step: 1, 'aria-label': 'Your volume',
    oninput: () => setVolume(Number(ui.volume.value) / 100, false),
  });
  ui.loud = h('div', { className: 'volume', title: 'Your volume. It only changes what you hear.' }, ui.mute, ui.volume);

  ui.name = h('input', { placeholder: 'Needed to join a room', maxLength: 24, onchange: () => save({ name: ui.name.value.trim() }) });
  ui.join = h('input', { placeholder: 'Room code', 'aria-label': 'Room code' });
  ui.roomOff = h('div', {},
    h('label', { className: 'row dim' }, h('span', {}, 'Your name'), ui.name),
    h('div', { className: 'row' }, h('div', { className: 'grow' }, ui.join), h('button', { onclick: join }, 'Join'),
      h('button', { className: 'main', onclick: create }, 'Create room')));
  ui.code = h('div', { className: 'code' });
  ui.people = h('div', { className: 'here dim cut' });
  ui.copy = h('button', { 'aria-label': 'Copy code', title: 'Copy the room code', onclick: copyCode }, 'Copy');
  ui.chatButton = h('button', { onclick: () => openChat(chat.hidden) }, 'Chat');
  ui.roomOn = h('div', {},
    h('div', { className: 'row' }, h('div', { className: 'grow' }, ui.code), ui.chatButton, ui.copy, h('button', { onclick: () => room.leave() }, 'Leave')),
    ui.people);

  ui.decks = [new Look.Deck(), new Look.Deck(true)];
  ui.clock = new Look.Clock();
  ui.timer = h('span', { className: 'timer unseen', role: 'timer' });
  ui.meters = h('canvas', { className: 'meters', 'aria-hidden': 'true' });
  const booth = h('div', { className: 'booth' }, ui.decks[0].el,
    h('div', { className: 'middle' }, h('div', { className: 'clock', title: 'How long this session has been running' }, ui.clock.el, ui.timer), ui.meters),
    ui.decks[1].el);

  ui.tracks = ['A', 'B'].map((name) => {
    const c = {
      title: h('div', { className: 't cut' }), by: h('div', { className: 'by dim cut' }), facts: h('span', { className: 'cut' }), time: h('span', { className: 'time' }),
      whole: h('canvas', { className: 'whole', 'aria-hidden': 'true' }), fill: h('i'),
    };
    c.el = h('div', { className: 'track' }, h('div', { className: 'name' }, h('span', { className: 'tag', title: `Deck ${name}` }, name), c.title), c.by,
      h('div', { className: 'about' }, c.facts, c.time), c.whole, h('div', { className: 'bar' }, c.fill));
    return c;
  });
  ui.wave = h('canvas', {
    role: 'img', 'aria-label': 'Waveforms of both songs. The red line is now.',
    title: 'Deck A is above and deck B below. Yellow is the bass, and the white marks are the beats. After Cue, drag this to move the next song.',
  });
  ui.waves = h('div', { className: 'waves' }, ui.wave);
  ui.hint = h('div', { className: 'grow' });
  ui.zoom = h('button', { className: 'plain', onclick: () => save({ zoom: !settings.zoom }) });
  ui.status = h('div', { className: 'status' }, ui.hint, ui.zoom);

  ui.lamps = ['A', 'B'].map((name) => h('span', { className: 'lamp', 'aria-hidden': 'true' }, name));
  ui.fader = h('input', { type: 'range', min: 0, max: 1, step: 0.005, value: 0, 'aria-label': 'Crossfader', oninput: moveFader });
  ui.auto = h('button', { title: 'Picks the best match and mixes as each song ends', onclick: () => control({ do: 'auto', on: true }) }, 'Auto');
  ui.manual = h('button', { title: 'You choose when to mix', onclick: () => control({ do: 'auto', on: false }) }, 'Manual');
  ui.play = h('button', { className: 'round', onclick: () => control({ do: 'play', on: !shown().playing }) });
  ui.cue = h('button', { className: 'round cue', title: 'Start the next song silently, in time with this one', onclick: () => control({ do: 'cue' }) }, 'Cue');
  ui.flash = h('i');
  ui.mix = h('button', { className: 'main mix', onclick: () => control({ do: 'mix' }) }, ui.flash, h('span', {}, 'Mix now'));
  const jumpButton = (beats, label, ...show) => h('button', { title: label, 'aria-label': label, onclick: () => control({ do: 'jump', beats }) }, ...show);
  ui.place = h('output', { title: 'Where the cued song is' });
  const [back, on] = [[-8, -4, -1], [1, 4, 8]].map((some) => some.map((n) =>
    jumpButton(n, `${n < 0 ? 'Back' : 'Forward'} ${Math.abs(n) === 1 ? '1 beat' : `${Math.abs(n)} beats`}`, n < 0 ? `\u2212${-n}` : `+${n}`)));
  ui.jumps = h('div', { className: 'jumps row off', role: 'group', 'aria-label': 'Move the cued song' },
    jumpButton(0, 'Start the cued song again on the next bar', icon('start', 15)), back, ui.place, on);
  ui.beats = h('select', { onchange: () => control({ do: 'beats', beats: Number(ui.beats.value) }) },
    [8, 16, 32].map((n) => h('option', { value: n }, `${n} beats`)));
  ui.style = h('select', { onchange: () => control({ do: 'style', style: ui.style.value }) },
    Object.entries(globalThis.MixEngine.STYLES).map(([v, t]) => h('option', { value: v }, t)));
  ui.desk = h('div', { className: 'desk' },
    h('div', { className: 'xfade' }, ui.lamps[0], h('div', { className: 'slot' }, ui.fader), ui.lamps[1]),
    h('div', { className: 'row' }, h('div', { className: 'seg' }, ui.auto, ui.manual), ui.play, ui.cue, ui.mix),
    ui.jumps,
    h('div', { className: 'row' }, h('label', { className: 'pick' }, 'Length', ui.beats), h('label', { className: 'pick' }, 'Style', ui.style)));

  ui.usePage = h('button', { hidden: true, onclick: () => loadPage(true) }, 'Use this playlist');
  ui.count = h('div', { className: 'dim grow' });
  ui.listHead = h('div', { className: 'count row' }, ui.count, ui.usePage);
  ui.rows = h('div', { className: 'rows' });
  ui.empty = h('div', { className: 'empty dim' }, icon('list', 24), 'Open a playlist, or drag songs here from anywhere on YouTube Music.');
  ui.list = h('div', { className: 'list', onscroll: () => renderRows() }, ui.rows, ui.empty);

  ui.version = h('span', {}, `Works best in Brave, with fewer ads. Version ${chrome.runtime.getManifest().version}`);
  ui.showPlayers = h('button', { className: 'plain', onclick: () => ((ui.wantPlayers = !ui.wantPlayers), quick()) }, icon('players', 16));
  ui.footer = h('footer', {}, ui.version, ui.showPlayers);

  const panel = h('div', { className: 'panel', role: 'region', 'aria-label': 'MixRoom', hidden: true },
    h('header', {}, Look.logo(), h('b', {}, 'MixRoom'), ui.loud,
      h('button', { className: 'plain', 'aria-label': 'Close panel', title: 'Close', onclick: () => (panel.hidden = true) }, icon('close'))),
    h('div', { className: 'body' },
      h('div', { className: 'room' }, ui.roomOff, ui.roomOn),
      booth,
      h('div', { className: 'screen' }, h('div', { className: 'tracks' }, ui.tracks.map((c) => c.el)), ui.waves, ui.status),
      ui.desk, ui.listHead, ui.list),
    ui.footer, ui.note);

  // ---- chat, dropping songs in, and the players ----

  ui.headcount = h('b', {});
  ui.names = h('div', { className: 'people' });
  ui.rename = h('input', {
    maxLength: 24,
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
  ui.say = h('input', { placeholder: 'Message', 'aria-label': 'Message', maxLength: 300 });
  const chat = h('div', { className: 'panel chat', role: 'region', 'aria-label': 'Room chat', hidden: true },
    h('header', {}, ui.headcount, h('button', { className: 'plain', 'aria-label': 'Close chat', title: 'Close', onclick: () => openChat(false) }, icon('close'))),
    h('div', { className: 'names' }, ui.names, h('label', { className: 'row dim' }, h('span', {}, 'Change your name'), ui.rename)),
    ui.log,
    h('div', { className: 'write' }, ui.say, h('button', { className: 'main', onclick: sendMessage }, 'Send')));
  ui.players = h('div', { className: 'players away' }, engine.decks.map((d) => d.frame));
  const zone = (picture, label, sub, next) => {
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
    }, icon(picture, 40), label, h('div', { className: 'dim' }, sub));
    return el;
  };
  ui.dropNext = h('div', {}, 'Play next');
  ui.dropAdd = zone('list', 'Add to list', 'Auto will play it when it matches', false);
  ui.dropHelp = h('span', {});
  ui.drop = h('div', { className: 'drop', hidden: true }, zone('record', ui.dropNext, ui.dropHelp, true), ui.dropAdd);
  panel.append(ui.drop);
  ui.hoverAdd = h('button', { className: 'main hoveradd', hidden: true, onclick: () => hovered && addSong(trackFromRow(hovered), true) }, 'Play next');
  const dock = h('div', { className: 'dock', style: `--metal: ${Look.metal()}` }, panel, chat);
  root.append(h('style', { textContent: Look.CSS }), dock, ui.players, ui.hoverAdd);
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

  const ANSWERS = { next: 'Playing next', added: 'Added to the list', declined: 'Declined' };

  // Whoever is reading older messages isn't moved away from them.
  const chatAtEnd = () => ui.log.scrollHeight - ui.log.scrollTop - ui.log.clientHeight < 40;

  function renderChat() {
    const atEnd = chatAtEnd();
    let last = null; // who wrote the message above. Their name is not repeated.
    ui.log.replaceChildren(...room.messages.map((m) => {
      const again = m.from === last;
      last = m.song ? null : m.from;
      if (!m.from) return h('div', { className: 'event dim' }, m.text);
      const mine = m.from === room.me;
      const className = `msg${mine ? ' mine' : ''}`;
      if (!m.song) return h('div', { className }, h('div', { className: mine ? 'unseen' : 'from', hidden: again }, mine ? 'You' : m.name), h('p', {}, m.text));
      return h('div', { className: `${className} asks` }, h('div', { className: 'from' }, mine ? 'Your song request' : `${m.name} \u00b7 Song request`),
        h('div', { className: 'ask' },
          h('div', { className: 'row' }, art(m.song.id, m.id), h('div', { className: 'grow' }, h('div', { className: 't cut' }, m.song.title), h('div', { className: 'dim cut' }, m.song.artist)),
            m.answer || !canMix() ? h('div', { className: 'dim' }, m.answer ? ANSWERS[m.answer] ?? '' : 'Waiting') : null),
          !m.answer && canMix() ? h('div', { className: 'row' }, [['next', 'Play next'], ['added', 'Add to list'], ['declined', 'Decline']].map(([answer, text]) =>
            h('button', { className: answer === 'next' ? 'main' : '', onclick: () => control({ do: 'answer', id: m.id, answer }) }, text))) : null));
    }));
    if (atEnd) ui.log.scrollTop = ui.log.scrollHeight;
  }

  room.addEventListener('chat', ({ detail: m }) => {
    const mine = m?.from === room.me;
    if (m?.answered) {
      if (mine) note(`"${m.song.title}": ${ANSWERS[m.answer].toLowerCase()}.`);
    } else if (m?.from && !mine) {
      if (chat.hidden) unread++;
      if (m.song && canMix()) note(`${m.name} requested "${m.song.title}".`);
    }
    renderChat();
    render();
  });

  // ---- actions ----

  // The host and managers control the music, and so does anyone mixing on their own.
  const canMix = () => room.role !== 'guest' || room.manager;

  // What the controls show: this player, or the host's for a manager.
  function shown() {
    if (!room.manager) return engine;
    const s = room.host;
    if (!s) return { phase: 'idle', playing: false, nextId: null, auto: true, beats: 16, style: 'smooth' };
    return { ...s, playing: s.playing || s.phase === 'loading', nextId: s.next?.id ?? null };
  }

  // Every music control goes through here. A manager's are carried out by the host's browser.
  async function control(action) {
    try {
      const text = room.manager ? room.control(action) : await run(action);
      if (text) note(text);
    } catch (e) {
      note(e.message);
    }
  }

  // Carries out a control on this player. Returns a message for whoever used it, if there is one.
  function run(m) {
    if (m.do === 'play') return play(m.on);
    if (m.do === 'jump') return engine.jump(m.beats);
    if (m.do === 'cue') return engine.cue();
    if (m.do === 'mix') return engine.mixNow();
    if (m.do === 'song') return engine.track(m.id) && clickSong(m.id);
    if (m.do === 'add') return addTrack(m.song, m.next);
    if (m.do === 'list') return useList(m.tracks);
    if (m.do === 'answer') return answer(m.id, m.answer);
    if (m.do === 'fader') {
      // A late message must not move the fader of the mix after it.
      if (m.id === engine.idle.id) engine.setFader(engine.live === 0 ? m.p : 1 - m.p);
      return;
    }
    // The rest are settings: auto, beats and style.
    const value = m.do === 'auto' ? m.on : m[m.do];
    engine[m.do] = value;
    save({ [m.do]: value });
    engine.changed(); // lets the room know
  }

  room.addEventListener('control', async ({ detail: { name, action, reply } }) => {
    try {
      const text = await run(action);
      if (text) reply(text);
      if (action.do === 'add') note(`${name} added "${action.song.title}".`);
      if (action.do === 'list') note(`${name} changed the playlist.`);
    } catch (e) {
      reply(e.message);
    }
  });

  // A manager's crossfader sends its newest position a few times a second.
  let faderTimer = null;
  let faderAt = 0;
  function moveFader() {
    faderAt = Number(ui.fader.value);
    if (!room.manager) return void engine.setFader(faderAt);
    faderTimer ??= setTimeout(() => {
      faderTimer = null;
      // Which deck is live can differ between people, so send how far the mix has come instead.
      if (room.manager && room.host?.loaded) control({ do: 'fader', id: room.host.loaded, p: engine.live === 0 ? faderAt : 1 - faderAt });
    }, 60);
  }

  function answer(id, answer) {
    const m = room.messages.find((x) => x.id === id);
    if (!m?.song || m.answer) return;
    room.answer(id, answer);
    if (answer !== 'declined') return addTrack(m.song, answer === 'next');
  }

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

  function quietPage() {
    document.querySelector('video')?.pause();
  }

  function play(on) {
    if (engine.phase !== 'idle') return on === engine.playing ? undefined : engine.toggle(on);
    if (!engine.tracks.length) return 'Open a playlist first.';
    quietPage();
    return engine.playNow(engine.tracks[0].id);
  }

  function addSong(track, next) {
    if (!canMix()) return note(room.request(track));
    control({ do: 'add', song: track, next });
  }

  function addTrack(track, next) {
    engine.add(track);
    if (!next) return `Added "${track.title}" to the list.`;
    if (engine.phase === 'idle') return clickSong(track.id);
    if (track.id === engine.cur.id) return 'That song is already playing.';
    engine.pick(track.id);
    return `"${track.title}" is next. Press Mix now to bring it in straight away.`;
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
    const guest = !canMix();
    ui.dropNext.textContent = guest ? 'Request this song' : shown().phase === 'idle' ? 'Play now' : 'Play next';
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
    ui.hoverAdd.textContent = !canMix() ? 'Request' : shown().phase === 'idle' ? 'Play in MixRoom' : 'Play next';
    const row = hovered.getBoundingClientRect();
    const right = Math.min(row.right, dock.getBoundingClientRect().left) - 12;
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
    note(!canMix() ? 'The host is choosing the music. Drag that song here to request it.' : 'To add that song to the mix, drag it here or use its Play next button.');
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
    room.join(code, name, settings.rooms?.[code]);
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

  const pageRows = () => document.querySelectorAll(
    ':is(ytmusic-playlist-shelf-renderer, ytmusic-shelf-renderer) ytmusic-responsive-list-item-renderer');
  // Reading a row is slow, so each is read once, unless the page puts another song in it.
  const seenRows = new WeakMap();

  function readPage(rows = pageRows()) {
    return [...rows].flatMap((r) => {
      const href = r.querySelector('a[href*="watch?v="]')?.getAttribute('href');
      if (!href || r.hasAttribute('unplayable')) return [];
      const seen = seenRows.get(r);
      if (seen?.href === href) return [seen.track];
      const id = new URL(href, location.origin).searchParams.get('v');
      if (!id) return [];
      const track = {
        id,
        title: r.querySelector('.title')?.textContent.trim() || 'Untitled',
        artist: r.querySelector('.secondary-flex-columns')?.textContent.trim().replace(/\s+/g, ' ') || '',
      };
      seenRows.set(r, { href, track });
      return [track];
    });
  }

  let source = null;
  let rowCount = 0; // rows on the page when it was last read
  function loadPage(force) {
    const list = pageList();
    if (!list || (engine.follower && !(force && room.manager))) return;
    const rows = pageRows();
    if (!force && list === source && rows.length === rowCount) return;
    rowCount = rows.length;
    const tracks = readPage(rows);
    if (tracks.length < 2) return force && note('No songs found on this page yet.');
    if (room.manager) return control({ do: 'list', tracks });
    // Long playlists load more rows as the page scrolls, so keep adding them.
    const own = engine.tracks.filter((t) => t.added);
    const listed = engine.tracks.length - own.length;
    const grew = list === source && tracks.length > listed + own.filter((t) => tracks.some((x) => x.id === t.id)).length;
    if (!force && !grew && listed) return;
    useList(tracks);
    source = list;
  }

  // Swaps the playlist, keeping songs added by hand and the ones already on the decks.
  function useList(tracks) {
    source = null; // a manager's playlist isn't the one on this page
    const listed = new Set(tracks.map((t) => t.id));
    const onDeck = (t) => !listed.has(t.id) && (t.id === engine.cur.id || t.id === engine.idle.id);
    const keep = engine.tracks.filter((t) => t.added || onDeck(t)).map((t) => ({ ...t, added: true }));
    engine.setTracks([...keep, ...tracks]);
  }
  setInterval(() => {
    loadPage(false);
    ui.usePage.hidden = !pageList() || (!room.manager && (engine.follower || pageList() === source));
  }, 1500);

  // ---- drawing ----

  const facts = (id) => {
    const i = engine.info[id];
    if (i) return `${Math.round(i.bpm)} BPM · ${i.camelot}`;
    if (engine.scanning === id) return 'Scanning…';
    return engine.failed.has(id) ? "Can't play" : engine.unscanned.has(id) ? 'No BPM' : '';
  };

  // The host gets a button beside each guest. Redrawn only when it changes, so clicks aren't lost.
  let peopleSig = '';
  function renderPeople() {
    const hosting = room.role === 'host';
    const sig = JSON.stringify([hosting, room.me, room.people]);
    if (sig === peopleSig) return;
    peopleSig = sig;
    const atEnd = chatAtEnd();
    ui.names.classList.toggle('manage', hosting);
    ui.names.replaceChildren(...room.people.map((p) => {
      const job = p.host ? 'host' : p.manager ? 'manager' : '';
      const chip = h('span', { className: `cut ${job}` }, p.name + (job && ` · ${job}`) + (p.id === room.me ? ' (you)' : ''));
      if (!hosting || p.host) return chip;
      return h('div', { className: 'person' }, chip, h('button', {
        title: p.manager ? 'They will only be able to chat and request songs' : 'Lets them choose songs, mix and answer requests',
        'aria-label': p.manager ? `Remove ${p.name} as manager` : `Make ${p.name} a manager`,
        onclick: () => {
          const problem = room.setManager(p.id, !p.manager);
          if (problem) note(problem);
        },
      }, p.manager ? 'Remove manager' : 'Make manager'));
    }));
    if (atEnd) ui.log.scrollTop = ui.log.scrollHeight; // a longer list leaves less room for the chat
  }

  // Only the songs in view are drawn, so a playlist of thousands is as quick as a short one.
  const ROW = 46;
  let rowsSig = '';
  function renderRows() {
    const { tracks, cur, info, played } = engine;
    const from = info[cur.id];
    const { nextId } = shown();
    const first = Math.max(0, Math.floor(ui.list.scrollTop / ROW) - 6);
    const last = Math.ceil((ui.list.scrollTop + ui.list.clientHeight) / ROW) + 6;
    const rows = tracks.slice(first, last).map((t) => {
      const m = from && info[t.id] && t.id !== cur.id ? D.match(from, info[t.id]) : null;
      const state = t.id === cur.id ? 'now' : t.id === nextId ? 'next' : played.has(t.id) ? 'done' : '';
      const tag = state === 'now' ? 'Playing' : state === 'next' ? 'Next' : m ? `${Math.round(m.score * 100)}% match` : '';
      return [t.id, t.title, t.artist, state, facts(t.id), tag];
    });
    const sig = JSON.stringify([first, tracks.length, rows]);
    if (sig === rowsSig) return;
    rowsSig = sig;
    ui.rows.style.height = `${tracks.length * ROW}px`;
    ui.rows.replaceChildren(...rows.map(([id, title, artist, state, about, tag], i) =>
      h('button', { className: `song ${state}`, style: `top:${(first + i) * ROW}px`, title: 'Play this next', onclick: () => control({ do: 'song', id }) },
        art(id), h('div', { className: 'grow' }, h('div', { className: 't cut' }, title), h('div', { className: 'dim cut' }, artist)),
        h('div', { className: 'n dim' }, h('div', {}, about || '\u2013'), h('div', {}, tag)))));
  }

  // Remembers the room, so whoever created it is still its owner after a refresh.
  function keepRoom() {
    const { code, owner, me, key } = room;
    if (settings.lastRoom?.code === code && (owner !== me || settings.rooms?.[code] === key)) return;
    if (owner === me) {
      const others = Object.entries(settings.rooms ?? {}).filter(([c]) => c !== code);
      settings.rooms = Object.fromEntries([...others.slice(-19), [code, key]]);
    }
    settings.lastRoom = { code, at: Date.now() };
    chrome.storage.local.set({ settings });
    ui.join.value = code;
  }

  let wasOn = false;
  let wasManager = false;
  function render() {
    const inRoom = room.status === 'on';
    if (inRoom) keepRoom();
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
    renderPeople();
    if (room.manager !== wasManager) {
      wasManager = room.manager;
      if (room.role === 'guest') note(wasManager ? "You're a manager now. You can choose songs and mix." : "You're no longer a manager.");
      renderChat();
    }
    ui.say.disabled = ui.rename.disabled = !inRoom;
    ui.chatButton.replaceChildren('Chat', ...(unread ? [h('span', { className: 'badge' }, String(unread))] : []));
    ui.chatButton.setAttribute('aria-expanded', !chat.hidden);
    const guest = !canMix();
    dock.classList.toggle('listen', guest);
    const now = shown();
    const { phase } = now;
    ui.roomOff.hidden = !!room.role;
    ui.roomOn.hidden = !room.role;
    ui.code.textContent = inRoom ? room.code : room.recovering ? 'Reconnecting…' : 'Connecting…';
    ui.code.classList.toggle('wait', !inRoom);
    ui.copy.hidden = !inRoom;
    ui.people.textContent = room.people.length
      ? `${count === 1 ? '1 person' : `${count} people`} here: ${room.people.map((p) => p.name + (p.host ? ' (host)' : p.manager ? ' (manager)' : '')).join(', ')}`
      : room.found ? 'Found the room. Connecting to the host…' : 'Finding the room…';
    ui.desk.hidden = ui.listHead.hidden = ui.list.hidden = guest;
    face(ui.play, now.playing ? 'pause' : 'play', phase === 'idle' ? 'Start' : now.playing ? 'Pause' : 'Play', true);
    ui.play.classList.toggle('go', phase === 'idle' && engine.tracks.length > 0);
    const canStart = phase === 'playing' && engine.tracks.length >= 2;
    ui.cue.disabled = !now.playing || !canStart;
    ui.cue.classList.toggle('wait', phase === 'cueing');
    ui.cue.classList.toggle('on', phase === 'cued');
    // Mix now also finishes a mix that was started with Cue.
    ui.mix.disabled = !now.playing || !(canStart || phase === 'cued' || (phase === 'cueing' && engine.mixInfo?.manual));
    ui.auto.setAttribute('aria-pressed', now.auto);
    ui.manual.setAttribute('aria-pressed', !now.auto);
    ui.beats.value = now.beats;
    ui.style.value = now.style;
    const silent = engine.muted || engine.volume === 0;
    ui.volume.value = engine.muted ? 0 : Math.round(engine.volume * 100);
    ui.volume.style.setProperty('--v', `${ui.volume.value}%`);
    ui.loud.classList.toggle('silent', silent);
    face(ui.mute, silent ? 'silent' : 'sound', silent ? 'Unmute' : 'Mute');
    face(ui.zoom, settings.zoom ? 'further' : 'closer', settings.zoom ? 'Zoom out' : 'Zoom in');

    const next = room.role === 'guest' ? room.host?.next : engine.track(engine.nextId);
    ui.tracks.forEach((c, i) => {
      const live = i === engine.live;
      const { id } = engine.decks[i];
      const t = engine.track(id) ?? (live ? null : next);
      ui.decks[i].el.classList.toggle('ready', !live && phase === 'cued');
      ui.decks[i].song(t?.id ?? null, !!id);
      put(c.title, t?.title ?? (live ? 'Nothing playing' : 'Next song'));
      c.title.title = c.title.textContent;
      put(c.by, t?.artist || '\u00a0');
      put(c.facts, (t && facts(t.id)) || '\u00a0');
    });

    if (!guest) {
      const scanned = engine.tracks.reduce((n, t) => n + (engine.info[t.id] ? 1 : 0), 0);
      ui.count.textContent = engine.tracks.length ? `${engine.tracks.length} songs, ${scanned} scanned` : 'No songs yet';
      ui.empty.hidden = engine.tracks.length > 0;
      renderRows();
    }
    showTimer();
    quick();
    showWaves();
  }

  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // The room's age, or how long you've been mixing on your own.
  function showTimer() {
    const since = room.role ? room.startedAt : engine.phase === 'idle' ? null : engine.startedAt;
    ui.timer.hidden = since === null;
    if (since === null) return ui.clock.show('');
    const s = Math.max(0, Math.floor(((room.role ? room.now() : Date.now()) - since) / 1000));
    const two = (n) => String(n).padStart(2, '0');
    const hours = Math.floor(s / 3600);
    put(ui.timer, `${hours ? `${hours}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`);
    ui.clock.show(ui.timer.textContent);
  }
  setInterval(showTimer, 500);

  // The parts that move all the time.
  function quick() {
    const { mixInfo } = engine;
    const now = shown();
    const { phase } = now;
    const canFade = phase === 'cued' || phase === 'fading';
    ui.fader.disabled = !canMix() || !canFade;
    if (root.activeElement !== ui.fader || phase !== 'cued') ui.fader.value = engine.fade;
    ui.tracks.forEach((c, i) => {
      const d = engine.decks[i];
      const len = d.video?.duration;
      const at = d.ready && len ? Math.max(0, d === engine.idle && engine.phase === 'cued' ? engine.cuePosition() : d.position()) : null;
      const part = at === null ? null : Math.min(1, at / len);
      // Lit while it can be heard, so both are during a mix.
      const heard = phase !== 'idle' && (i === 0 ? engine.fade < 0.99 : engine.fade > 0.01);
      for (const el of [c.el, ui.decks[i].el, ui.lamps[i]]) el.classList.toggle('live', heard);
      c.fill.style.width = `${(part ?? 0) * 100}%`;
      put(c.time, at === null ? '' : `${clock(at)} / ${clock(len)}`);
      ui.decks[i].needle(part);
      ui.decks[i].turn(d.ready && d.wantPlay && engine.playing ? d.rate : 0);
      const wave = waveOf(d);
      ui.decks[i].draw(wave && ((n) => wave.parts(n)), wave?.rev);
    });
    const ad = engine.decks.slice(0, 2).some((d) => d.id && d.inAd());
    for (const d of engine.decks) d.frame.style.visibility = d.id ? '' : 'hidden';
    ui.players.classList.toggle('away', !ui.wantPlayers && !ad);
    ui.showPlayers.ariaPressed = !!ui.wantPlayers;
    ui.showPlayers.ariaLabel = ui.showPlayers.title = ui.wantPlayers ? 'Hide players' : 'Show players';
    // Rewinding the cued song. `engine` has to be cued too, as a manager's player may still be catching up.
    const cued = phase === 'cued' && engine.phase === 'cued' && canMix();
    ui.jumps.classList.toggle('off', !cued);
    for (const b of ui.jumps.querySelectorAll('button')) b.disabled = !cued || !now.playing;
    const beats = cued ? engine.cueBeats() : 0;
    put(ui.place, !cued ? 'Beat' : beats < -0.05 ? `Starts in ${Math.ceil(-beats - 0.05)}` : `Beat ${Math.floor(beats + 0.05) + 1}`);
    const left = phase === 'playing' ? engine.timeLeft(now) : Infinity;
    const texts = {
      idle: !canMix() ? 'Waiting for the host to start the music.' : engine.tracks.length ? 'Press Start, or click a song.' : 'Open a playlist to begin.',
      loading: 'Loading…',
      cueing: mixInfo?.matched ? 'Matching the beat…' : 'Tempos too far apart. This will be a plain fade.',
      cued: mixInfo?.matched ? 'Ready. Drag the waves to adjust, or Mix now.' : "Ready. The tempos don't match.",
      fading: 'Mixing…',
      playing: !now.playing ? 'Paused.'
        : !canMix() ? 'In sync with the host.'
        : !now.nextId ? 'Looking for the next song…'
        : !Number.isFinite(left) ? ''
        : now.auto ? `Next mix in ${clock(Math.max(0, left))}.`
        : `${clock(Math.max(0, left))} left. Then it mixes by itself.`,
    };
    put(ui.hint, ad ? 'An ad is playing. The mix continues after it.' : texts[phase]);
    ui.status.classList.toggle('on', phase !== 'idle' && now.playing);
  }

  // ---- waveforms ----

  const NOW = 0.35; // where the line for this moment is, from the left
  const BASS = '#ffd23f';
  const REST = '#8a8a94';
  const seconds = () => (settings.zoom ? 4 : 8); // how much time fits across
  const views = [{}, {}]; // for each deck: the place drawn last, and its beats
  let pull = null; // while the next song is being dragged: { x, beats }
  let stale = true;

  function canvas(el) {
    const scale = devicePixelRatio || 1;
    const [w, height] = [el.clientWidth, el.clientHeight];
    if (el.width !== Math.round(w * scale) || el.height !== Math.round(height * scale)) {
      el.width = Math.round(w * scale);
      el.height = Math.round(height * scale);
    }
    const g = el.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, w, height);
    return { g, w, height };
  }

  const waveOf = (d) => engine.wave(d.id ?? (d === engine.idle ? engine.look?.next : null));

  // A player reports its position a little unevenly, so follow it smoothly.
  function placeOf(d, view) {
    const want = engine.wavePosition(d);
    const t = engine.ctx?.currentTime ?? 0;
    const moving = d === engine.cur || ['cued', 'fading'].includes(engine.phase) || (engine.phase === 'cueing' && engine.mixInfo.begin);
    const guess = view.id === d.id && moving ? view.at + (t - view.t) * d.rate : want;
    const off = want - guess;
    Object.assign(view, { id: d.id, t, at: Math.abs(off) > 0.08 ? want : guess + off * 0.06 });
    return view.at;
  }

  // Both songs against the same clock. A grows up from the middle and B down, so beats that match meet there.
  function drawWaves() {
    const { g, w, height } = canvas(ui.wave);
    const mid = height / 2;
    const perSec = w / seconds();
    if (engine.phase === 'idle') {
      g.fillStyle = '#ffffff24';
      for (let x = NOW * w - 0.5; x < w; x += perSec / 2) g.fillRect(x, mid - 5, 1.5, 10);
      for (let x = NOW * w - 0.5; x > 0; x -= perSec / 2) g.fillRect(x, mid - 5, 1.5, 10);
      g.fillStyle = '#ff5c5c80';
      g.fillRect(NOW * w - 1, 0, 2, height);
      return;
    }
    engine.decks.slice(0, 2).forEach((d, i) => {
      const wave = waveOf(d);
      const view = views[i];
      let at = placeOf(d, view);
      const id = d.id ?? engine.look?.next;
      const { bpm, conf } = engine.info[id] ?? {};
      if (pull && d === engine.idle) at += pull.beats * engine.mixInfo.beat;
      const up = i === 0 ? -1 : 1;
      if (wave) {
        const x = (s) => NOW * w + ((s - at) / d.rate) * perSec;
        const from = Math.max(0, at - NOW * seconds() * d.rate);
        const to = Math.min(wave.dur, at + (1 - NOW) * seconds() * d.rate);
        // Always the same points together, so the picture doesn't flicker as it moves.
        const step = settings.zoom ? 2 : 4;
        const wide = (step / 100 / d.rate) * perSec;
        const tall = (mid - 12) / wave.peak;
        for (const [part, colour] of [[wave.high, REST], [wave.low, BASS]]) {
          g.fillStyle = colour;
          for (let k = Math.floor((from * 100) / step) * step; k < to * 100; k += step) {
            let v = 0;
            for (let j = k; j < k + step; j++) v = Math.max(v, part[j] ?? 0);
            const size = v * tall;
            if (size > 0.3) g.fillRect(x(k / 100), up < 0 ? mid - 5 - size : mid + 5, wide - 0.4, size);
          }
        }
        if (bpm && conf >= 0.3) {
          const beat = 60 / bpm;
          // The place of the beats hardly changes, so work it out again only now and then.
          if (view.of !== id || !(Math.abs(view.near - at) < 2) || view.known === null) {
            view.known = wave.beat(at + 1, beat);
            Object.assign(view, { of: id, near: at });
          }
          if (view.known !== null) {
            g.fillStyle = '#fff';
            for (let b = view.known + Math.ceil((from - view.known) / beat) * beat; b < to; b += beat) g.fillRect(x(b) - 0.75, up < 0 ? mid - 5 : mid, 1.5, 5);
          }
        }
      }
    });
    g.fillStyle = '#131315b0'; // what has already been heard
    g.fillRect(0, 0, NOW * w, height);
    // Fading out at both ends.
    g.globalCompositeOperation = 'destination-out';
    for (const [from, to] of [[0, 20], [w, w - 20]]) {
      const fade = g.createLinearGradient(from, 0, to, 0);
      fade.addColorStop(0, '#000');
      fade.addColorStop(1, '#0000');
      g.fillStyle = fade;
      g.fillRect(Math.min(from, to), 0, 20, height);
    }
    g.globalCompositeOperation = 'source-over';
    const font = 'Bahnschrift, Roboto, system-ui, sans-serif';
    engine.decks.slice(0, 2).forEach((d, i) => {
      g.fillStyle = '#c9c9d0';
      g.font = `700 10px ${font}`;
      g.fillText('AB'[i], 8, i === 0 ? 14 : height - 7);
      if (waveOf(d)) return;
      const text = d.id || (d === engine.idle && engine.look?.next) ? 'Reading the song\u2026' : 'Pick a song or press Cue to see it';
      g.font = `400 12px ${font}`;
      g.fillText(text, NOW * w + 10, i === 0 ? mid / 2 + 4 : mid * 1.5 + 4);
    });
    g.fillStyle = '#ff5c5c';
    g.fillRect(NOW * w - 0.75, 0, 1.5, height);
    g.beginPath();
    for (const y of [0, height]) {
      g.moveTo(NOW * w - 4, y);
      g.lineTo(NOW * w + 4, y);
      g.lineTo(NOW * w, Math.abs(y - 5));
    }
    g.fill();
  }

  // A whole song under its name, with the part already played darker.
  function drawWhole(el, d) {
    const { g, w, height } = canvas(el);
    const wave = waveOf(d);
    if (!wave) return;
    const parts = wave.parts(Math.floor(w / 2));
    const played = (engine.wavePosition(d) / wave.dur) * parts.length;
    parts.forEach((v, i) => {
      const size = Math.max(1, v * height);
      g.fillStyle = i < played ? '#6b6b73' : '#d9d9de';
      g.fillRect(i * 2, height - size, 1.4, size);
    });
  }

  function showWaves() {
    const on = !panel.hidden && canMix() && engine.phase !== 'idle';
    const now = shown();
    engine.look = on ? { next: engine.idle.id ?? (now.decided ? now.nextId : null) } : null;
    ui.waves.hidden = ui.zoom.hidden = !canMix();
    for (const c of ui.tracks) c.whole.hidden = !on;
    stale = true;
    if (!on) return;
    ui.wave.classList.toggle('grab', canPull());
    ui.tracks.forEach((c, i) => drawWhole(c.whole, engine.decks[i]));
  }

  // ---- the lights ----

  // How loud each deck is in the mix right now, from 0 to 1. Rises at once and falls slowly, like the lights on a mixer.
  const levels = [0, 0];
  function readLevels() {
    levels.forEach((was, i) => {
      const d = engine.decks[i];
      const gain = engine.playing && d.ready && d.wantPlay ? d.fader.gain.value * d.trim.gain.value : 0;
      const peak = gain > 0.001 ? gain * d.recent(0.05, d.lag).reduce((a, x) => Math.max(a, Math.abs(x)), 0) : 0;
      levels[i] = Math.max(peak > 0 ? Math.min(1, 1 + (20 * Math.log10(peak)) / 40) : 0, was - 0.05, 0);
    });
  }

  // 1 on each beat of the song being heard, falling to 0 before the next one.
  function beatNow() {
    const { known, at } = views[engine.live];
    const { bpm } = engine.info[engine.cur.id] ?? {};
    if (!bpm || known === null || known === undefined) return 0;
    const since = ((at - known) * bpm) / 60;
    return 1 - (since - Math.floor(since));
  }

  let litAt = 0;
  requestAnimationFrame(function frame(now) {
    const busy = !panel.hidden && (engine.playing || stale || levels[0] || levels[1]);
    // The wait leaves out every other picture on a very fast screen. Nothing looks different, and it is half the work.
    setTimeout(() => requestAnimationFrame(frame), !busy ? 100 : ui.waves.hidden ? 28 : 9);
    if (!busy) return;
    stale = false;
    if (!ui.waves.hidden) drawWaves();
    if (now - litAt < 32) return;
    litAt = now;
    readLevels();
    const { g, w, height } = canvas(ui.meters);
    Look.drawMeters(g, w, height, levels);
    ui.flash.style.opacity = canPull() && !Look.still.matches ? (beatNow() ** 3 * 0.6).toFixed(2) : 0;
  });
  window.addEventListener('resize', () => render());

  // Dragging the next song moves it by whole beats, like the buttons do.
  const canPull = () => canMix() && engine.phase === 'cued' && shown().phase === 'cued' && engine.playing;
  ui.wave.addEventListener('pointerdown', (e) => {
    if (e.button || !canPull()) return;
    ui.wave.setPointerCapture(e.pointerId);
    pull = { x: e.clientX, beats: 0 };
  });
  ui.wave.addEventListener('pointermove', (e) => {
    if (!pull) return;
    if (!canPull()) return void (pull = null);
    const secs = ((pull.x - e.clientX) / ui.wave.clientWidth) * seconds();
    pull.beats = Math.max(-32, Math.min(32, Math.round((secs * engine.mixInfo.rate) / engine.mixInfo.beat)));
  });
  ui.wave.addEventListener('pointerup', () => {
    const beats = pull?.beats;
    pull = null;
    if (beats && canPull()) control({ do: 'jump', beats });
  });
  ui.wave.addEventListener('pointercancel', () => (pull = null));

  engine.addEventListener('change', render);
  engine.addEventListener('tick', () => {
    if (!panel.hidden) quick();
    showWaves();
  });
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
    // After a refresh, the way back into the room is one click.
    const last = settings.lastRoom;
    if (last && Date.now() - last.at < 12 * 3600_000) {
      ui.join.value = last.code;
      note(`Press Join to go back to room ${last.code}${settings.rooms?.[last.code] ? ' as its host' : ''}.`);
    }
    panel.hidden = false;
    render();
  });

  chrome.runtime.sendMessage('update?').then((found) => {
    if (!found) return;
    ui.footer.className = 'update';
    ui.version.replaceChildren(`Version ${found.version} is out. `, h('a', { href: found.page, target: '_blank', rel: 'noopener' }, 'Get the update'),
      ` (you have ${chrome.runtime.getManifest().version})`);
  }, () => {});

  globalThis.MixRoom = { engine, room };
})();
