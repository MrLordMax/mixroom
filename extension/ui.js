// The panel shown on YouTube Music. look.js has its styles, and draws the turntables, lights and clock.
(() => {
  const D = globalThis.MixDSP;
  const Look = globalThis.MixLook;
  const { icon, art } = Look;
  const engine = new globalThis.MixEngine();
  const room = new globalThis.MixRoomLink(engine);
  const settings = { name: '', zoom: 2 };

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
    button.replaceChildren(icon(name, word ? 16 : 18), ...(word ? [h('span', {}, label)] : []));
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
  ui.who = h('div', { className: 'who' }, ui.people);
  ui.copy = h('button', { 'aria-label': 'Copy code', title: 'Copy the room code', onclick: copyCode }, 'Copy');
  ui.chatButton = h('button', { onclick: () => openChat(chat.hidden) }, 'Chat');
  ui.roomOn = h('div', {},
    h('div', { className: 'row' }, h('div', { className: 'grow' }, ui.code), ui.chatButton, ui.copy, h('button', { onclick: () => room.leave() }, 'Leave')),
    ui.who);

  ui.decks = [new Look.Deck(), new Look.Deck(true)];
  ui.clock = new Look.Clock();
  ui.timer = h('span', { className: 'timer unseen', role: 'timer' });
  ui.meters = h('canvas', { className: 'meters', 'aria-hidden': 'true' });
  ui.session = h('div', { className: 'clock', title: 'How long this session has been running' }, ui.clock.el, ui.timer);
  ui.middle = h('div', { className: 'middle' }, ui.session, ui.meters);
  const booth = h('div', { className: 'booth' }, ui.decks[0].el, ui.middle, ui.decks[1].el);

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
    title: 'Deck A is above and deck B below. Yellow is the bass, and the white marks are the beats. Scroll here to zoom. After Cue, drag this to move the next song.',
  });
  ui.waves = h('div', { className: 'waves' }, ui.wave);
  ui.hint = h('div', { className: 'grow' });
  ui.further = h('button', { className: 'plain', 'aria-label': 'Zoom out', title: 'Zoom out, up to the whole song', onclick: () => zoomBy(1) }, icon('further'));
  ui.closer = h('button', { className: 'plain', 'aria-label': 'Zoom in', title: 'Zoom in', onclick: () => zoomBy(-1) }, icon('closer'));
  ui.zoom = h('div', { className: 'zoom' }, ui.further, ui.closer);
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
  // Opens the window with the playlist. Until there are songs, it says how to get some.
  const HELP = 'Open a playlist, or drag songs here from anywhere on YouTube Music.';
  ui.total = h('span', { className: 'grow dim cut' });
  ui.waiting = h('span', { className: 'badge' });
  ui.songsKey = h('button', { className: 'wide', onclick: () => openSongs(songs.hidden) }, icon('songs', 17), 'Playlist', ui.total, ui.waiting);
  ui.tip = h('div', { className: 'tip dim' }, icon('list', 20), HELP);
  ui.desk = h('div', { className: 'desk' },
    h('div', { className: 'xfade' }, ui.lamps[0], h('div', { className: 'slot' }, ui.fader), ui.lamps[1]),
    h('div', { className: 'row' }, h('div', { className: 'seg' }, ui.auto, ui.manual), ui.play, ui.cue, ui.mix),
    ui.jumps,
    h('div', { className: 'row' }, h('label', { className: 'pick' }, 'Length', ui.beats), h('label', { className: 'pick' }, 'Style', ui.style)),
    h('div', { className: 'row' }, ui.songsKey, ui.tip));

  // For guests: what comes next, and a button for the songs after it.
  ui.next = h('span', { className: 'grow cut' });
  ui.more = h('span', { className: 'dim' });
  ui.soonButton = h('button', { className: 'wide', onclick: () => save({ soon: !settings.soon }) }, h('span', { className: 'dim' }, 'Next'), ui.next, ui.more, icon('open', 16));
  ui.soon = h('div', { className: 'soon', hidden: true }, ui.soonButton);

  ui.version = h('span', {}, `Works best in Brave, with fewer ads. Version ${chrome.runtime.getManifest().version}`);
  ui.showPlayers = h('button', { className: 'plain', onclick: () => ((ui.wantPlayers = !ui.wantPlayers), quick()) }, icon('players', 16));
  ui.footer = h('footer', {}, ui.version, ui.showPlayers);

  ui.body = h('div', { className: 'body' },
    h('div', { className: 'room' }, ui.roomOff, ui.roomOn),
    booth,
    h('div', { className: 'screen' }, h('div', { className: 'tracks' }, ui.tracks.map((c) => c.el)), ui.waves, ui.status),
    ui.desk, ui.soon);
  const panel = h('div', { className: 'panel mixer', role: 'region', 'aria-label': 'MixRoom', hidden: true },
    h('header', {}, Look.logo(), h('b', {}, 'MixRoom'), ui.loud,
      h('button', { className: 'plain', 'aria-label': 'Close panel', title: 'Close', onclick: () => openPanel(false) }, icon('close'))),
    ui.body, ui.footer, ui.note);

  // ---- the playlist ----

  // It has a window of its own beside the panel. Songs that people asked for are at the top, apart from the others.
  // For guests, the list is in the panel instead.
  ui.toPlay = h('div', { className: 'dim' });
  ui.asksHead = h('div', { className: 'count row' }, h('b', {}, 'Requests'), ui.toPlay);
  ui.asks = h('div', { className: 'list wishes', onscroll: () => renderRows() }, h('div', { className: 'rows' }));
  ui.usePage = h('button', { hidden: true, onclick: () => loadPage(true) }, 'Use this playlist');
  ui.clear = h('button', { hidden: true, onclick: () => control({ do: 'clear' }) }, 'Clear played');
  ui.count = h('div', { className: 'dim grow cut' });
  ui.listHead = h('div', { className: 'count row' }, ui.count, ui.usePage, ui.clear);
  ui.empty = h('div', { className: 'empty dim' }, icon('list', 24), HELP);
  ui.list = h('div', { className: 'list', onscroll: () => renderRows() }, h('div', { className: 'rows' }), ui.empty);
  const songs = h('div', { className: 'panel songs', role: 'region', 'aria-label': 'Playlist', hidden: true },
    h('header', {}, h('b', {}, 'Playlist'), h('button', { className: 'plain', 'aria-label': 'Close playlist', title: 'Close', onclick: () => openSongs(false) }, icon('close'))),
    ui.asksHead, ui.asks, ui.listHead, ui.list);

  // ---- chat, dropping songs in, and the players ----

  ui.headcount = h('b', {});
  ui.names = h('div', { className: 'people' });
  ui.rename = h('input', {
    maxLength: 24, title: 'Your name in this room. You can change it here.',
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
        if (track?.put) control(track.put);
        else if (track) addSong(track, next, next);
        else note(group ? "That's an album or playlist. Open it, then drag a song from it." : "That isn't a song.");
      },
    }, icon(picture, 40), label, h('div', { className: 'dim' }, sub));
    return el;
  };
  ui.dropNext = h('div', {}, 'Play next');
  ui.dropAdd = zone('list', 'Add to list', 'Auto will play it when it matches', false);
  ui.dropHelp = h('span', {});
  // One lies over the panel and one over the playlist.
  ui.drop = h('div', { className: 'drop', hidden: true }, zone('record', ui.dropNext, ui.dropHelp, true));
  ui.dropList = h('div', { className: 'drop', hidden: true });
  panel.append(ui.drop);
  songs.append(ui.dropList);
  ui.hoverAdd = h('button', { className: 'main hoveradd', hidden: true, onclick: () => hovered && addSong(trackFromRow(hovered), true) }, 'Play next');
  const dock = h('div', { className: 'dock', style: `--metal: ${Look.metal()}` }, panel, songs, chat);
  root.append(h('style', { textContent: Look.CSS }), dock, ui.players, ui.hoverAdd);
  document.body.append(host);

  // ---- chat ----

  let unread = 0;
  function showChat(open) {
    if (chat.hidden === !open) return;
    chat.hidden = !open;
    raise(chat);
    requestAnimationFrame(place); // by then the panel is as tall as it will be
  }
  function openChat(open) {
    showChat(open);
    if (open) unread = 0;
    renderChat();
    save({ chat: open }); // someone who closes it wants it closed in the next room too
    if (open) ui.log.scrollTop = ui.log.scrollHeight;
  }

  function openPanel(open) {
    panel.hidden = !open;
    render(); // the playlist comes and goes with it
  }
  function openSongs(open) {
    if (open) raise(songs);
    save({ list: open }); // for the next time as well
  }
  // Only for those who control the music, and only when there is something in it.
  function showSongs(open) {
    const changed = songs.hidden === open;
    songs.hidden = !open;
    renderRows();
    if (changed) place();
  }

  function sendMessage() {
    if (room.say(ui.say.value)) ui.say.value = '';
    ui.say.focus();
  }

  const ANSWERS = { next: 'Playing next', added: 'Added to the list', declined: 'Declined' };
  // The same three, as buttons.
  const REPLIES = [['next', 'Play next', 'play'], ['added', 'Add to list', 'plus'], ['declined', 'Decline', 'close']];
  const reply = (m, answer) => control({ do: 'answer', id: m.id, answer });

  // Whoever is reading older messages isn't moved away from them.
  const chatAtEnd = () => ui.log.scrollHeight - ui.log.scrollTop - ui.log.clientHeight < 40;

  function renderChat() {
    readRequests();
    drawnSteps = steps();
    const atEnd = chatAtEnd();
    let last = null; // who wrote the message above. Their name is not repeated.
    ui.log.replaceChildren(...room.messages.map((m) => {
      const again = m.from === last;
      last = m.song ? null : m.from;
      if (!m.from) return h('div', { className: 'event dim' }, m.text);
      const mine = m.from === room.me;
      const className = `msg${mine ? ' mine' : ''}`;
      if (!m.song) return h('div', { className }, h('div', { className: mine ? 'unseen' : 'from', hidden: again }, mine ? 'You' : m.name), h('p', {}, m.text));
      const step = stepOf(m);
      const open = step === 'waiting' && canMix();
      return h('div', { className: `${className} asks` }, h('div', { className: 'from' }, mine ? 'Your song request' : `${m.name} \u00b7 Song request`),
        h('div', { className: `ask ${step}` },
          h('div', { className: 'row' }, art(m.song.id, m.id), h('div', { className: 'grow' }, h('div', { className: 't cut' }, m.song.title), h('div', { className: 'dim cut' }, m.song.artist)),
            !open && h('div', { className: `step ${step}` }, icon(step, 15), STEPS[step])),
          open && h('div', { className: 'row' }, REPLIES.map(([answer, text]) => h('button', { className: answer === 'next' ? 'main' : '', onclick: () => reply(m, answer) }, text)))));
    }));
    if (atEnd) ui.log.scrollTop = ui.log.scrollHeight;
  }

  // ---- requests ----

  // Where a requested song has got to. Each has its own picture.
  const STEPS = { waiting: 'Waiting', declined: 'Declined', listed: 'In the list', next: 'Up next', now: 'Playing now', played: 'Played' };
  let asked = new Map(); // song id -> the newest request for it
  let drawnSteps = '';
  const readRequests = () => (asked = new Map(room.messages.filter((m) => m.song).map((m) => [m.song.id, m])));
  const steps = () => room.messages.filter((m) => m.song).map((m) => m.id + stepOf(m)).join();
  const nextUp = () => (canMix() ? shown().nextId : room.host?.next?.id);

  function stepOf(m) {
    const { id } = m.song;
    if (m.answer === 'declined') return 'declined';
    if (id === engine.cur.id && engine.phase !== 'idle' && asked.get(id) === m) return 'now';
    // Hosts before 1.13.0 don't tick requests off, but everyone knows which songs have been played.
    if (m.played || (m.answer && engine.done.has(id))) return 'played';
    if (!m.answer) return 'waiting';
    return id === nextUp() ? 'next' : 'listed';
  }

  // For whoever controls the music: what still needs an answer comes first, then the songs to come, as they were asked for. Those
  // that have been played come after them, the last one first, and go when the played songs are cleared.
  const ORDER = ['waiting', 'now', 'next', 'listed', 'played'];
  function requests() {
    const played = [...engine.done];
    const cleared = ({ id }) => !engine.done.has(id) || !engine.track(id);
    return room.messages.filter((m) => m.song && asked.get(m.song.id) === m).map((m) => {
      const step = stepOf(m);
      return { m, step, rank: ORDER.indexOf(step), at: step === 'played' ? -played.indexOf(m.song.id) : 0 };
    }).filter(({ m, step, rank }) => rank >= 0 && !(step === 'played' && cleared(m.song)))
      .sort((a, b) => a.rank - b.rank || a.at - b.at);
  }
  // Every song is in one place: with the requests if someone asked for it, or else on the list.
  function sorted() {
    const wishes = requests();
    const theirs = new Set(wishes.map(({ m }) => m.song.id));
    return [wishes, theirs.size ? engine.tracks.filter((t) => !theirs.has(t.id)) : engine.tracks];
  }

  const forWhom = (m) => (m.from === room.me ? 'Your request' : `For ${m.name}`);
  // In the list that guests have, the songs that people are waiting for are marked, until they have been played.
  const wish = (id) => {
    const m = asked.get(id);
    return m && !['declined', 'played'].includes(stepOf(m)) ? forWhom(m) : '';
  };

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

  // From lining up the next song until it has taken over.
  const isMixing = (phase) => ['cueing', 'cued', 'fading'].includes(phase);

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
    if (m.do === 'song') return engine.track(m.id) && choose(m.id, m.load);
    if (m.do === 'add') return addTrack(m.song, m.next, m.load);
    if (m.do === 'list') return useList(m.tracks);
    if (m.do === 'answer') return answer(m.id, m.answer, m.load);
    if (m.do === 'clear') return clearPlayed();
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
      const { rev } = engine;
      const text = await run(action);
      if (text) reply(text);
      if (action.do === 'clear' && engine.rev !== rev) note(`${name} cleared the played songs.`);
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

  function answer(id, answer, load) {
    const m = room.messages.find((x) => x.id === id);
    if (!m?.song || m.answer || m.played) return;
    room.answer(id, answer);
    if (answer !== 'declined') return addTrack(m.song, answer === 'next', load);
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

  function addSong(track, next, load = false) {
    if (!canMix()) return note(room.request(track));
    control({ do: 'add', song: track, next, load });
  }

  function addTrack(track, next, load) {
    const { phase } = engine;
    engine.add(track);
    if (!next) return `Added "${track.title}" to the list.`;
    return choose(track.id, load) ?? (phase === 'idle' ? undefined : `"${track.title}" is next. Press Mix now to bring it in straight away.`);
  }

  // Makes a song the next one, or starts it if nothing is playing. `load` puts it on the free deck straight away.
  // Returns what to say about it, if it isn't simply next.
  function choose(id, load) {
    const { title } = engine.track(id);
    if (engine.phase === 'idle') {
      quietPage();
      engine.playNow(id);
      return;
    }
    if (id === engine.cur.id) return 'That song is already playing.';
    const cued = engine.idle.id;
    const swap = isMixing(engine.phase) && id !== cued;
    engine.pick(id);
    if (swap) return engine.queued === id ? `"${title}" plays after this mix.` : `Cueing "${title}" instead.`;
    if (load) engine.prepare();
  }

  // ---- adding songs from anywhere on YouTube Music ----

  const ROWS = 'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer, ytmusic-card-shelf-renderer';
  let dragged = null; // the song being dragged. One from MixRoom's own list also has the control that puts it on the free deck.
  let held = null; // the row it comes from, in MixRoom's own list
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
    if (panel.hidden) openPanel(true);
    showDrop();
  }
  function showDrop() {
    const guest = !canMix();
    const { phase } = shown();
    const [what, help] = guest ? ['Request this song', 'The host decides what plays']
      : phase === 'idle' ? ['Play now', 'Drop here to start with this song']
      : !isMixing(phase) ? [`Load on deck ${'AB'[1 - engine.live]}`, 'Drop here to play this song next']
      : engine.changeable ? [`Load on deck ${'AB'[1 - engine.live]}`, 'Drop here to cue this song instead']
      : ['Play after this mix', 'The next song is already on its way'];
    ui.dropNext.textContent = what;
    ui.dropHelp.textContent = help;
    // Adding it to the list is done on the playlist, when that is open. A song dragged from there is on the list already.
    ui.dropAdd.hidden = guest || !!held;
    (songs.hidden ? ui.drop : ui.dropList).append(ui.dropAdd);
    ui.drop.hidden = false;
    ui.dropList.hidden = songs.hidden || !!held;
  }
  function endDrag() {
    dragged = null;
    ui.drop.hidden = ui.dropList.hidden = true;
    for (const z of root.querySelectorAll('.zone')) z.classList.remove('over');
    if (!held) return;
    held.classList.remove('held');
    held = null;
    drawn.clear(); // it may have changed meanwhile
    renderRows();
  }

  // A row of MixRoom's own list. `put` is the control that makes it the next song. Dropped on a deck, it is loaded there as well.
  function dragRow(e, put) {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/plain', ''); // no link, or dropping it on the page by mistake would leave the page
    const row = (held = e.currentTarget);
    dragged = { put: { ...put, load: true } };
    // The browser takes a picture of the row first, and would end the drag if something else changed before that.
    setTimeout(() => {
      if (held !== row) return;
      row.classList.add('held');
      showDrop();
    });
  }

  document.addEventListener('mouseover', (e) => {
    if (e.target === host) return; // the mouse is on this panel or the button itself
    hovered = e.target.closest?.(ROWS) ?? null;
    const track = !panel.hidden && trackFromRow(hovered);
    ui.hoverAdd.hidden = !track;
    if (!track) return;
    hovered.draggable = true;
    ui.hoverAdd.textContent = !canMix() ? 'Request' : shown().phase === 'idle' ? 'Play in MixRoom' : 'Play next';
    // At the right end of the song, or as far to the right as the windows leave free.
    const row = hovered.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: height } = ui.hoverAdd;
    const top = row.top + (Math.min(row.height, 64) - height) / 2;
    let left = row.right - 12 - w;
    const boxes = [panel, songs, chat].map((x) => x.getBoundingClientRect()).filter((b) => b.width && b.top < top + height && b.bottom > top);
    for (const b of boxes.sort((a, z) => z.left - a.left)) if (b.left < left + w && b.right > left) left = b.left - 12 - w;
    ui.hoverAdd.style.left = `${Math.max(row.left, left)}px`;
    ui.hoverAdd.style.top = `${top}px`;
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
  for (const el of [panel, songs]) el.addEventListener('dragenter', (e) => e.dataTransfer.types.includes('text/uri-list') && showDrop());

  // Clicking a song on the page would play it over the mix.
  document.addEventListener('play', (e) => {
    if (engine.phase === 'idle' || e.target.ownerDocument !== document) return;
    e.target.pause();
    note(!canMix() ? 'The host is choosing the music. Drag that song here to request it.' : 'To add that song to the mix, drag it here or use its Play next button.');
  }, true);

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
  const cleared = new Set(); // songs taken off the list after they were played. The page still has them.
  function loadPage(force) {
    const list = pageList();
    if (!list || (engine.follower && !(force && room.manager))) return;
    const rows = pageRows();
    if (!force && list === source && rows.length === rowCount) return;
    rowCount = rows.length;
    const found = readPage(rows);
    if (found.length < 2) return force && note('No songs found on this page yet.');
    if (room.manager) return control({ do: 'list', tracks: found });
    // Long playlists load more rows as the page scrolls, so keep adding them.
    const more = !force && list === source;
    const tracks = more ? found.filter((t) => !cleared.has(t.id)) : found;
    const own = engine.tracks.filter((t) => t.added);
    const listed = engine.tracks.length - own.length;
    if (more ? tracks.length <= listed + own.filter((t) => tracks.some((x) => x.id === t.id)).length : !force && listed) return;
    useList(tracks, list);
  }

  // Takes the songs that have been played off the list.
  function clearPlayed() {
    const gone = engine.clearPlayed();
    for (const id of gone) cleared.add(id);
    return !gone.length ? 'No songs to clear yet.' : gone.length === 1 ? 'Cleared 1 played song.' : `Cleared ${gone.length} played songs.`;
  }

  // The button for using the playlist on the page. Not needed while its songs are on the list, apart from the ones on the decks.
  function offerPage() {
    if (!canMix()) return;
    const list = pageList();
    const used = () => list === source && engine.tracks.some((t) => !t.added && t.id !== engine.cur.id && t.id !== engine.idle.id);
    ui.usePage.hidden = !list || (!room.manager && (engine.follower || used()));
  }

  // Swaps the playlist, keeping songs added by hand, requests that were accepted, and the ones already on the decks.
  function useList(tracks, from = null) {
    source = from; // null for one from a manager: it isn't the one on this page
    for (const t of tracks) cleared.delete(t.id);
    const listed = new Set(tracks.map((t) => t.id));
    const onDeck = (t) => !listed.has(t.id) && (t.id === engine.cur.id || t.id === engine.idle.id);
    const promised = ({ id }) => asked.has(id) && ['listed', 'next'].includes(stepOf(asked.get(id)));
    const keep = engine.tracks.filter((t) => t.added || onDeck(t) || promised(t)).map((t) => ({ ...t, added: true }));
    engine.setTracks([...keep, ...tracks]);
  }
  setInterval(() => {
    loadPage(false);
    const { hidden } = ui.usePage;
    offerPage();
    if (ui.usePage.hidden !== hidden) render(); // it may be all there is in the playlist's window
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

  // For a guest: the host's next song, and then the others that haven't been played in this round.
  function upcoming() {
    const { next, track } = room.host ?? {};
    const rest = engine.tracks.filter((t) => t.id !== next?.id && t.id !== track?.id && t.id !== engine.cur.id && !engine.played.has(t.id));
    return next ? [next, ...rest] : rest;
  }

  // Only the songs in view are drawn, so a playlist of thousands is as quick as a short one.
  const ROW = 46;
  const drawn = new Map(); // what each list shows
  function drawRows(list, items, describe) {
    const box = list.firstChild;
    const tall = `${items.length * ROW}px`;
    if (box.style.height !== tall) {
      box.style.height = tall;
      list.style.setProperty('--rows', tall);
    }
    const first = Math.max(0, Math.floor(list.scrollTop / ROW) - 6);
    const last = Math.ceil((list.scrollTop + list.clientHeight) / ROW) + 6;
    const rows = items.slice(first, last).map((x, i) => ({ top: (first + i) * ROW, ...describe(x) }));
    const sig = JSON.stringify(rows);
    if (sig === drawn.get(list)) return;
    drawn.set(list, sig);
    // A row that hasn't changed stays as it is, so that a click or a drag which has begun on it isn't lost.
    const old = new Map([...box.children].map((el) => [el.key, el]));
    const now = rows.map((row) => {
      const was = old.get(row.key);
      const same = JSON.stringify(row);
      if (was && (was === held || was.same === same)) return was;
      return Object.assign(songRow(row), { key: row.key, same });
    });
    if (held?.parentNode === box && !now.includes(held)) now.push(held);
    for (const el of old.values()) if (!now.includes(el)) el.remove();
    now.forEach((el, i) => box.children[i] !== el && box.insertBefore(el, box.children[i] ?? null));
  }

  function renderRows() {
    const { cur, info, done } = engine;
    const nextId = nextUp();
    const line = (...parts) => parts.filter(Boolean).join(' \u00b7 ');
    if (!canMix()) {
      return drawRows(ui.list, upcoming(), ({ id, title, artist }) => {
        const state = id === nextId ? 'next' : '';
        return { key: id, id, title, by: line(wish(id), artist), guest: true, state, tag: state && 'Next' };
      });
    }
    if (songs.hidden) return;
    const from = info[cur.id];
    const { queued } = shown();
    const about = ({ id, title, artist }, state) => {
      const m = from && info[id] && id !== cur.id ? D.match(from, info[id]) : null;
      const tag = { now: 'Playing', next: 'Next', done: 'Played' }[state] ?? (id === queued ? 'After this mix' : m ? `${Math.round(m.score * 100)}% match` : '');
      return { key: id, id, title, by: artist, state, about: facts(id), tag };
    };
    const [wishes, rest] = sorted();
    drawRows(ui.asks, wishes, ({ m, step }) =>
      ({ ...about(m.song, { now: 'now', next: 'next', played: 'done' }[step] ?? ''), key: m.id, by: line(forWhom(m), m.song.artist), step, song: m.song }));
    drawRows(ui.list, rest, (t) => about(t, t.id === cur.id ? 'now' : t.id === nextId ? 'next' : done.has(t.id) ? 'done' : ''));
  }

  // A song in the list, or a request for one: that has a `step` and a `song`, and its message as `key`.
  function songRow({ key, top, id, title, by, guest, state, about, tag, step, song }) {
    const look = { className: `song ${state}`, style: `top:${top}px` };
    // The chat may show the same picture, and an element can only be in one place.
    const parts = [art(id, step ? `row ${key}` : id), h('div', { className: 'grow' }, h('div', { className: 't cut' }, title), h('div', { className: 'dim cut' }, by))];
    if (guest) return h('div', look, parts, tag && h('div', { className: 'n dim' }, h('div', {}), h('div', {}, tag)));
    if (step === 'waiting') {
      return h('div', { ...look, draggable: true, title: 'Drag it onto a deck, or answer here', ondragstart: (e) => dragRow(e, { do: 'answer', id: key, answer: 'next' }) }, parts,
        REPLIES.map(([answer, label, picture]) => h('button', { className: answer === 'next' ? 'main' : '', title: label, 'aria-label': `${label}: ${title}`, onclick: () => reply({ id: key }, answer) }, icon(picture, 15))));
    }
    // A song that was asked for may not be on the list any more.
    const put = () => (song && !engine.track(id) ? { do: 'add', song, next: true } : { do: 'song', id });
    return h('button', {
      ...look, draggable: state !== 'now', title: state === 'now' ? '' : 'Play this next, or drag it onto a deck',
      onclick: () => control(put()), ondragstart: (e) => dragRow(e, put()),
    }, parts, h('div', { className: 'n dim' }, h('div', {}, about || '\u2013'), h('div', {}, state === 'done' && icon('played', 12), tag)));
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
  let wasGuest = false;
  function render() {
    const inRoom = room.status === 'on';
    if (inRoom) keepRoom();
    if (inRoom && !wasOn) {
      showChat(settings.chat !== false);
      ui.rename.value = room.name;
    }
    if (!room.role) {
      showChat(false);
      unread = 0;
    }
    // Losing the connection for a moment keeps the chat as it was.
    wasOn = inRoom || (wasOn && !!room.role);
    readRequests();
    if (steps() !== drawnSteps) renderChat();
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
    if (guest !== wasGuest) {
      wasGuest = guest;
      dock.classList.toggle('listen', guest);
      // In the small panel for guests, some things have another place.
      if (guest) {
        ui.who.append(ui.session);
        ui.soon.after(ui.listHead, ui.list);
      } else {
        ui.middle.prepend(ui.session);
        ui.asks.after(ui.listHead, ui.list);
      }
      (guest ? ui.soon : ui.footer).append(ui.showPlayers);
    }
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
    ui.people.title = ui.people.textContent;
    ui.desk.hidden = guest;
    ui.soon.hidden = !guest;
    face(ui.play, now.playing ? 'pause' : 'play', phase === 'idle' ? 'Start' : now.playing ? 'Pause' : 'Play', true);
    ui.play.classList.toggle('go', phase === 'idle' && engine.tracks.length > 0);
    const canStart = phase === 'playing' && engine.tracks.length >= 2;
    ui.cue.disabled = !now.playing || !canStart;
    ui.cue.classList.toggle('wait', phase === 'cueing' || !!now.wanted);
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
    ui.further.disabled = whole();
    ui.closer.disabled = !settings.zoom;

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

    if (guest) {
      const list = upcoming();
      const more = list.length - (room.host?.next ? 1 : 0);
      put(ui.next, room.host?.next?.title ?? (more ? 'Not decided yet' : 'Nothing yet'));
      put(ui.more, more ? `${more} more` : '');
      const open = !!settings.soon && more > 0;
      ui.soonButton.disabled = !more;
      ui.soonButton.title = more ? (open ? 'Hide the songs to come' : 'Show the songs to come') : '';
      ui.soonButton.setAttribute('aria-expanded', open);
      ui.soonButton.lastChild.toggleAttribute('hidden', !more);
      ui.listHead.hidden = ui.list.hidden = !open;
      songs.hidden = ui.usePage.hidden = ui.clear.hidden = ui.empty.hidden = true;
      put(ui.count, room.host?.auto === false ? 'In any order. The host chooses the next one.' : 'In any order. The best match plays next.');
      if (open) renderRows();
    } else {
      ui.listHead.hidden = ui.list.hidden = false;
      offerPage();
      const [wishes, rest] = sorted();
      const count = (...steps) => wishes.filter(({ step }) => steps.includes(step)).length;
      const [waiting, left, played] = [count('waiting'), count('waiting', 'next', 'listed'), count('played')];
      ui.asksHead.hidden = ui.asks.hidden = !wishes.length;
      put(ui.toPlay, left ? `${left} still to play` : played === wishes.length ? 'All played' : '');
      // Those that haven't been played, and the last one that has.
      ui.asks.style.setProperty('--keep', `${Math.min(wishes.length, wishes.length - played + 1.5) * ROW}px`);
      const { length } = rest;
      const scanned = rest.reduce((n, t) => n + (engine.info[t.id] ? 1 : 0), 0);
      const many = (n) => (n === 1 ? '1 song' : `${n} songs`);
      put(ui.count, !length ? (wishes.length ? 'No other songs' : 'No songs yet') : scanned < length ? `${scanned} of ${length} scanned` : many(length));
      ui.empty.hidden = length > 0;
      // Hosts before 1.12.0 don't say how many can be cleared, because they can't do it.
      const over = room.manager ? room.host?.clear : engine.over.length;
      ui.clear.hidden = !engine.tracks.length || over === undefined;
      ui.clear.disabled = !over;
      ui.clear.title = !over ? 'Takes songs off the list once they have been played' : over === 1 ? 'Takes 1 played song off the list' : `Takes ${over} played songs off the list`;
      const any = engine.tracks.length > 0 || wishes.length > 0 || !ui.usePage.hidden;
      showSongs(any && !panel.hidden && settings.list !== false);
      ui.songsKey.hidden = !any;
      ui.tip.hidden = any;
      // With the window closed, using the playlist on the page is offered beside its key. It only moves when it has to: a click that
      // has begun on it would be lost.
      const home = songs.hidden ? ui.songsKey : ui.count;
      if (ui.usePage.previousSibling !== home) home.after(ui.usePage);
      put(ui.total, many(engine.tracks.length));
      ui.songsKey.title = songs.hidden ? 'Show the playlist and the requests' : 'Hide the playlist';
      ui.songsKey.setAttribute('aria-expanded', !songs.hidden);
      put(ui.waiting, String(waiting));
      ui.waiting.hidden = !waiting || !songs.hidden; // in the window, they can be seen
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
      // Guests see one of the two: the one that is louder.
      for (const el of [c.el, ui.decks[i].el]) el.classList.toggle('shown', i === Math.round(engine.fade));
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
      idle: !canMix() ? 'Waiting for the host to start.' : engine.tracks.length ? 'Press Start, or click a song.' : 'Open a playlist to begin.',
      loading: 'Loading…',
      cueing: mixInfo?.matched ? 'Matching the beat…' : 'Tempos too far apart, so a plain fade.',
      cued: !mixInfo?.matched ? "Ready. The tempos don't match." : whole() ? 'Ready. Press Mix now.' : 'Ready. Drag the waves, or Mix now.',
      fading: 'Mixing…',
      playing: !now.playing ? 'Paused.'
        : now.wanted ? 'Loading the next song…'
        : !canMix() ? (room.host?.phase === 'idle' ? 'Waiting for the host to start.' : engine.ended && !room.host?.next ? 'That was the last song.' : 'In sync with the host.')
        : !now.nextId ? (engine.tracks.length > 1 ? 'Looking for the next song…' : engine.ended ? 'That was the last song. Add some more.' : 'This is the last song. Add some more.')
        : !Number.isFinite(left) ? ''
        : now.auto ? `Next mix in ${clock(Math.max(0, left))}.`
        : `${clock(Math.max(0, left))} left. Then it mixes by itself.`,
    };
    const zoomed = performance.now() < zoomNote && (whole() ? 'Both songs, from start to end' : `${span()} seconds across`);
    put(ui.hint, zoomed || (ad ? 'An ad is playing. The mix continues after it.' : texts[phase]));
    ui.status.classList.toggle('on', phase !== 'idle' && now.playing);
  }

  // ---- waveforms ----

  const NOW = 0.35; // where the line for this moment is, from the left
  const BASS = '#ffd23f';
  const REST = '#8a8a94';
  // How many seconds fit across. One step further out than these, both songs are there from start to end.
  const SPANS = [4, 8, 16, 32, 64];
  const WHOLE = SPANS.length;
  const whole = () => settings.zoom === WHOLE;
  const span = () => SPANS[Math.min(settings.zoom, WHOLE - 1)];
  let zoom = 2; // what is drawn. It glides to the chosen one.
  let zoomAt = 0; // when it last moved
  let zoomNote = 0; // until then, the line below says how much is shown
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

  function zoomBy(steps) {
    zoomNote = performance.now() + 1500;
    save({ zoom: Math.max(0, Math.min(WHOLE, settings.zoom + steps)) });
  }

  // Returns true while the zoom is still moving.
  function glideZoom(now) {
    const off = settings.zoom - zoom;
    zoom += Math.abs(off) < 0.02 || Look.still.matches ? off : off * (1 - Math.exp(-Math.min(50, now - zoomAt) / 70));
    zoomAt = now;
    return off !== 0;
  }

  // Both songs against the same clock. A grows up from the middle and B down, so beats that match meet there.
  // Zoomed all the way out, each song has the whole width, and a line of its own for where it is.
  function drawWaves() {
    const { g, w, height } = canvas(ui.wave);
    const mid = height / 2;
    if (engine.phase === 'idle') {
      g.fillStyle = '#ffffff24';
      for (let x = NOW * w - 0.5; x < w; x += w / 16) g.fillRect(x, mid - 5, 1.5, 10);
      for (let x = NOW * w - 0.5; x > 0; x -= w / 16) g.fillRect(x, mid - 5, 1.5, 10);
      g.fillStyle = '#ff5c5c80';
      g.fillRect(NOW * w - 1, 0, 2, height);
      return;
    }
    const near = Math.min(zoom, WHOLE - 1);
    const far = zoom - near; // from 0, a stretch of time moving past, to 1, the whole songs
    const secs = SPANS[0] * 2 ** near;
    const left = 20 * far; // room for the letters
    const across = w - left - 8 * far;
    const lines = engine.decks.slice(0, 2).map((d, i) => {
      const wave = waveOf(d);
      const view = views[i];
      let at = placeOf(d, view);
      const id = d.id ?? engine.look?.next;
      const { bpm, conf } = engine.info[id] ?? {};
      if (pull && d === engine.idle) at += pull.beats * engine.mixInfo.beat;
      const up = i === 0;
      if (!wave) return NOW * w * (1 - far) + left;
      const start = (at - NOW * secs * d.rate) * (1 - far);
      const long = secs * d.rate * (1 - far) + wave.dur * far;
      const x = (s) => left + ((s - start) / long) * across;
      const from = Math.max(0, start);
      const to = Math.min(wave.dur, start + long);
      // Always the same points together, so the picture doesn't flicker as it moves.
      const point = across / long / 100;
      const step = 2 ** Math.max(0, Math.ceil(Math.log2(1.6 / point)));
      const tall = (mid - 12) / wave.peak;
      for (const [part, colour] of [[wave.high, REST], [wave.low, BASS]]) {
        g.fillStyle = colour;
        for (let k = Math.floor((from * 100) / step) * step; k < to * 100; k += step) {
          const size = wave.bar(part, k, step) * tall;
          if (size > 0.3) g.fillRect(x(k / 100), up ? mid - 5 - size : mid + 5, step * point - 0.4, size);
        }
      }
      if (bpm && conf >= 0.3) {
        const beat = 60 / bpm;
        // The place of the beats hardly changes, so work it out again only now and then.
        if (view.of !== id || !(Math.abs(view.near - at) < 2) || view.known === null) {
          view.known = wave.beat(at + 1, beat);
          Object.assign(view, { of: id, near: at });
        }
        // Too close together they would only be a grey line.
        const clear = Math.min(1, (beat * 100 * point - 6) / 3);
        if (view.known !== null && clear > 0) {
          g.globalAlpha = clear;
          g.fillStyle = '#fff';
          for (let b = view.known + Math.ceil((from - view.known) / beat) * beat; b < to; b += beat) g.fillRect(x(b) - 0.75, up ? mid - 5 : mid, 1.5, 5);
          g.globalAlpha = 1;
        }
      }
      return x(at);
    });
    g.fillStyle = '#131315b0'; // what has already been heard
    lines.forEach((x, i) => g.fillRect(0, i * mid, x, mid));
    // Fading out at both ends.
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = 1 - far;
    for (const [from, to] of [[0, 20], [w, w - 20]]) {
      const fade = g.createLinearGradient(from, 0, to, 0);
      fade.addColorStop(0, '#000');
      fade.addColorStop(1, '#0000');
      g.fillStyle = fade;
      g.fillRect(Math.min(from, to), 0, 20, height);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const font = 'Bahnschrift, Roboto, system-ui, sans-serif';
    engine.decks.slice(0, 2).forEach((d, i) => {
      g.fillStyle = '#c9c9d0';
      g.font = `700 10px ${font}`;
      g.fillText('AB'[i], 8, i === 0 ? 14 : height - 7);
      const song = d.id || (d === engine.idle && engine.look?.next);
      if (!waveOf(d)) {
        g.font = `400 12px ${font}`;
        g.fillText(song ? 'Reading the song\u2026' : 'Pick a song or press Cue to see it', lines[i] + 10, i === 0 ? mid / 2 + 4 : mid * 1.5 + 4);
      }
      g.globalAlpha = song ? 1 : 1 - far;
      g.fillStyle = '#ff5c5c';
      g.fillRect(lines[i] - 0.75, i * mid, 1.5, mid);
      g.beginPath();
      g.moveTo(lines[i] - 4, i * height);
      g.lineTo(lines[i] + 4, i * height);
      g.lineTo(lines[i], i ? height - 5 : 5);
      g.fill();
      g.globalAlpha = 1;
    });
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
    engine.look = on ? { next: engine.idle.id ?? (now.decided ? now.nextId : null), ahead: whole() ? 0 : (1 - NOW) * span(), whole: whole() } : null;
    ui.waves.hidden = ui.zoom.hidden = !canMix();
    for (const c of ui.tracks) c.whole.hidden = !on;
    stale = true;
    if (!on) return;
    ui.wave.classList.toggle('grab', canPull());
    ui.tracks.forEach((c, i) => drawWhole(c.whole, engine.decks[i]));
  }

  // ---- where the windows are ----

  // The windows float over the page, and are moved by their headers. A place is kept as distances from the nearest edges of the tab,
  // so it still makes sense when the tab changes size. Until they are moved themselves, the playlist and the chat stay with the panel.
  const EDGE = 8;
  const GAP = 10;
  const TALK = 264; // how tall the chat is for guests, if there is room
  const LEAST = 280; // the panel with the controls is at least this tall, and so is a long playlist
  const usual = () => ({ right: 16, top: dock.clientHeight > 760 ? 72 : EDGE });
  const stack = [songs, panel, chat]; // the one used last lies on top of the others
  const raise = (el) => stack.push(...stack.splice(stack.indexOf(el), 1));
  const beside = new Map(); // for those that stay with the panel: which window they were next to last, and on which side

  // How large each is when there is room for all of it, or when it may only be so tall.
  const sizes = new Map();
  function measure(el, tall) {
    el.style.height = '';
    el.style.removeProperty('--less');
    if (tall) el.style.setProperty('--tall', `${tall}px`);
    else el.style.removeProperty('--tall');
    sizes.set(el, [el.offsetWidth, el.offsetHeight]);
  }

  // The left and top for one of them, inside the tab. The panel with the controls is nearly as tall as the tab, so it may be moved
  // lower than it fits: it gets shorter, and then slides out below until only its header is left. A long playlist does the same.
  function fit(el, { left, right, top, bottom }) {
    const { clientWidth: W, clientHeight: H } = dock;
    const [w, height] = sizes.get(el);
    const within = (v, max) => Math.max(EDGE, Math.min(v, max));
    const slides = (el === songs && height > LEAST) || (el === panel && (canMix() || height > H - 2 * EDGE));
    return [within(left ?? W - w - right, W - w - EDGE), within(top ?? H - height - bottom, slides ? H - 60 : H - height - EDGE)];
  }

  function place() {
    const atEnd = chatAtEnd();
    const scrolled = [ui.body, ui.asks, ui.list, ui.log].map((el) => [el, el.scrollTop]); // measuring the windows would lose this
    arrange();
    for (const [el, top] of scrolled) el.scrollTop = top;
    if (atEnd) ui.log.scrollTop = ui.log.scrollHeight;
  }

  function arrange() {
    const { clientWidth: W, clientHeight: H } = dock;
    const taken = []; // where the windows are that have their place
    const lay = (el, [x, y]) => {
      const [w, height] = sizes.get(el);
      const tall = el === chat ? height : Math.min(height, Math.max(LEAST, H - EDGE - y));
      if (tall < height) {
        el.style.setProperty('--tall', `${tall}px`);
        el.style.setProperty('--less', `${height - tall}px`);
      }
      const s = devicePixelRatio || 1; // on whole dots of the screen, so that text stays sharp
      el.style.left = `${Math.round(x * s) / s}px`;
      el.style.top = `${Math.round(y * s) / s}px`;
      if (w) taken.push({ el, x, y, w, tall });
      return tall;
    };
    // Next to one of the others, where it covers them least. It changes sides only when it has to.
    const join = (el, top) => {
      const [w, tall] = sizes.get(el);
      const was = beside.get(el);
      const ways = taken.flatMap((b) => [['left', b.x - GAP - w], ['right', b.x + b.w + GAP]].map(([side, left]) => {
        const at = fit(el, { left, top });
        const over = taken.reduce((sum, o) => sum + Math.max(0, Math.min(at[0] + w, o.x + o.w) - Math.max(at[0], o.x))
          * Math.max(0, Math.min(at[1] + tall, o.y + o.tall) - Math.max(at[1], o.y)), 0);
        return { by: b.el, side, at, over, same: b.el === was?.by && side === was.side };
      }));
      const [best] = ways.sort((a, b) => a.over - b.over || b.same - a.same);
      beside.set(el, best);
      lay(el, best.at);
    };

    stack.forEach((el, i) => (el.style.zIndex = i));
    measure(panel);
    const [w, height] = sizes.get(panel);
    const spot = settings.spot ?? usual();
    const [x, y] = fit(panel, spot);
    const tall = lay(panel, [x, y]);
    const end = y + tall;
    ui.players.classList.toggle('right', w > 0 && x + w / 2 < W / 2); // they go where there is more room
    if (!songs.hidden) measure(songs, height); // it is never taller than the panel
    if (!chat.hidden) measure(chat);
    // Those that were moved come first, and the others go around them.
    const alone = settings.chatSpot ?? (w ? null : spot); // without the panel, the chat takes its place
    if (!songs.hidden && settings.listSpot) lay(songs, fit(songs, settings.listSpot));
    if (!chat.hidden && alone) lay(chat, fit(chat, alone));
    if (!songs.hidden && !settings.listSpot) join(songs, y);
    if (chat.hidden || alone) return;
    if (!canMix()) {
      // Below the panel or above it, and a little shorter if it has to be.
      const below = H - EDGE - GAP - end;
      const above = y - GAP - EDGE;
      const left = Math.min(TALK, below >= TALK || below >= above ? below : above);
      if (left >= 170) {
        chat.style.height = `${left}px`;
        chat.style.zIndex = left <= below ? stack.length : -1; // the shadow of the upper one mustn't darken the lower one
        return void lay(chat, [x, left <= below ? end + GAP : y - GAP - left]);
      }
    }
    join(chat, Math.min(end, H - EDGE) - sizes.get(chat)[1]);
  }

  function movable(el, key) {
    const bar = el.querySelector('header');
    bar.title = 'Drag to move. Double-click to put it back.';
    const own = (e) => !e.target.closest('button, input'); // not something in the header
    let grab = null; // where the window is held
    el.addEventListener('pointerdown', () => {
      if (stack.at(-1) === el) return;
      raise(el);
      place();
    }, true);
    bar.addEventListener('pointerdown', (e) => {
      if (e.button || !own(e)) return;
      grab = { x: e.clientX - el.offsetLeft, y: e.clientY - el.offsetTop, from: [e.clientX, e.clientY] };
      bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!grab || (!grab.moved && Math.hypot(e.clientX - grab.from[0], e.clientY - grab.from[1]) < 4)) return;
      grab.moved = true;
      const [w, height] = sizes.get(el);
      const [left, top] = fit(el, { left: e.clientX - grab.x, top: e.clientY - grab.y });
      const right = dock.clientWidth - left - w;
      const bottom = dock.clientHeight - top - height;
      settings[key] = { ...(left < right ? { left } : { right }), ...(bottom >= 0 && bottom < top ? { bottom } : { top }) };
      place();
    });
    const drop = () => {
      if (grab?.moved) save({});
      grab = null;
    };
    bar.addEventListener('pointerup', drop);
    bar.addEventListener('pointercancel', drop);
    bar.addEventListener('dblclick', (e) => {
      if (!own(e)) return;
      save({ [key]: null });
      place();
    });
  }
  movable(panel, 'spot');
  movable(songs, 'listSpot');
  movable(chat, 'chatSpot');
  const watch = new ResizeObserver(place);
  for (const el of [dock, panel, songs]) watch.observe(el);
  // A list that gets taller has more songs in view.
  const lists = new ResizeObserver(() => renderRows());
  for (const el of [ui.asks, ui.list]) lists.observe(el);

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
    const view = views[engine.live];
    const { bpm } = engine.info[engine.cur.id] ?? {};
    if (!bpm || view.of !== engine.cur.id || view.known === null) return 0;
    const since = ((placeOf(engine.cur, view) - view.known) * bpm) / 60;
    return 1 - (since - Math.floor(since));
  }

  let litAt = 0;
  requestAnimationFrame(function frame(now) {
    const busy = !panel.hidden && (engine.playing || stale || levels[0] || levels[1]);
    const gliding = busy && glideZoom(now);
    // The wait leaves out every other picture on a very fast screen. Nothing looks different, and it is half the work.
    // Zoomed out, the picture hardly moves from one to the next, so it can wait longer.
    const slow = ui.waves.hidden || (whole() && !gliding) ? 28 : gliding ? 9 : Math.max(9, Math.min(28, span() * 0.75));
    setTimeout(() => requestAnimationFrame(frame), busy ? slow : 100);
    if (!busy) return;
    const changed = stale;
    stale = false;
    if (!ui.waves.hidden && (changed || gliding || !whole())) drawWaves();
    if (now - litAt < 32) return;
    litAt = now;
    readLevels();
    const { g, w, height } = canvas(ui.meters);
    Look.drawMeters(g, w, height, levels);
    ui.flash.style.opacity = isCued() && !Look.still.matches ? (beatNow() ** 3 * 0.6).toFixed(2) : 0;
  });
  window.addEventListener('resize', () => render());

  // Dragging the next song moves it by whole beats, like the buttons do.
  const isCued = () => canMix() && engine.phase === 'cued' && shown().phase === 'cued' && engine.playing;
  const canPull = () => isCued() && !whole();
  ui.wave.addEventListener('pointerdown', (e) => {
    if (e.button || !canPull()) return;
    ui.wave.setPointerCapture(e.pointerId);
    pull = { x: e.clientX, beats: 0 };
  });
  ui.wave.addEventListener('pointermove', (e) => {
    if (!pull) return;
    if (!canPull()) return void (pull = null);
    const secs = ((pull.x - e.clientX) / ui.wave.clientWidth) * span();
    pull.beats = Math.max(-32, Math.min(32, Math.round((secs * engine.mixInfo.rate) / engine.mixInfo.beat)));
  });
  ui.wave.addEventListener('pointerup', () => {
    const beats = pull?.beats;
    pull = null;
    if (beats && canPull()) control({ do: 'jump', beats });
  });
  ui.wave.addEventListener('pointercancel', () => (pull = null));

  // The mouse wheel zooms, a step at a time. A trackpad sends many small moves, which are added up.
  let rolled = 0;
  let rolledAt = 0;
  ui.waves.addEventListener('wheel', (e) => {
    e.preventDefault(); // the page must not scroll
    const now = performance.now();
    if (now - rolledAt > 250 || rolled * e.deltaY < 0) rolled = 0;
    rolledAt = now;
    rolled += e.deltaMode ? e.deltaY * 40 : e.deltaY;
    if (Math.abs(rolled) < 60) return;
    zoomBy(Math.sign(rolled));
    rolled = 0;
  }, { passive: false });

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
    openPanel(panel.hidden);
    showChat(!panel.hidden && !!room.role && settings.chat !== false);
  });

  chrome.storage.local.get(null).then((all) => {
    Object.assign(settings, all.settings);
    for (const [k, v] of Object.entries(all)) if (k.startsWith('song:')) engine.info[k.slice(5)] = v;
    engine.auto = settings.auto ?? true;
    engine.beats = settings.beats ?? 16;
    engine.style = settings.style ?? 'smooth';
    engine.setVolume(settings.volume ?? 1, settings.muted ?? false);
    ui.name.value = settings.name;
    // Versions before 1.12.0 only had closer (true) or not.
    if (typeof settings.zoom !== 'number') settings.zoom = settings.zoom ? 0 : 2;
    zoom = settings.zoom;
    // After a refresh, the way back into the room is one click.
    const last = settings.lastRoom;
    if (last && Date.now() - last.at < 12 * 3600_000) {
      ui.join.value = last.code;
      note(`Press Join to go back to room ${last.code}${settings.rooms?.[last.code] ? ' as its host' : ''}.`);
    }
    panel.hidden = false;
    render();
    place();
  });

  chrome.runtime.sendMessage('update?').then((found) => {
    if (!found) return;
    ui.footer.className = 'update';
    ui.version.replaceChildren(`Version ${found.version} is out. `, h('a', { href: found.page, target: '_blank', rel: 'noopener' }, 'Get the update'),
      ` (you have ${chrome.runtime.getManifest().version})`);
  }, () => {});

  globalThis.MixRoom = { engine, room };
})();
