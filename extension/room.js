// Keeps everyone in a room on the same song, position and mix. Each person plays the audio themselves.
//
// The host's browser runs the room. Messages normally go through MixRoom's own room server (cloud.js),
// where the code leads to the host. If that can't be reached, guests connect straight to the host instead,
// after PeerJS's public service has introduced the two browsers. A host can be reached both ways at once.
// When the host leaves, the next person takes over the code, so it keeps working.
//
// The host can make guests managers. A manager's buttons send the host's browser an action, and it
// presses the same button there. Only the host's player leads, so everyone stays in step.
//
// The room belongs to whoever created it. If they leave and come back, whoever is host by then hands over to them.
(() => {
  const PREFIX = 'mixroom-v1-';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes such as O and 0
  const MAX_GUESTS = 20;
  const SILENT_MS = 12_000; // no word from the host for this long means they are gone
  const REOPEN_MS = SILENT_MS + 3000; // how long someone looks for their own room before opening it again
  const TURN_MS = 6000; // head start each person in line gets before the next one tries to take over
  const GIVE_UP_MS = 90_000;
  const CLOUD_ONLY_MS = 4000; // after losing a host on the room server, expect the next one there for this long
  // PeerJS's free service now and then ignores a request. Asking again usually works at once.
  const ANSWER_MS = 4000;
  const TRIES = 4;
  const CALL_AGAIN_MS = 2000;
  // How long to wait for the host to answer, and then for a route between the two networks.
  const HOST_MS = 8000;
  const ROUTE_MS = 15_000;
  const PING_MS = 3000;
  const REMIND_MS = 30_000; // the host repeats the full state this often, in case a guest missed something
  // PeerJS's own list names relay servers that no longer exist, so MixRoom brings its own.
  const ICE_SERVERS = [
    // Tells each browser its public address, so the two can connect directly.
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
    // Passes messages on when a network blocks direct connections, as many offices do. What it carries is encrypted.
    // This login is public by design: it only allows use of the relay's free monthly allowance.
    {
      urls: ['turn:global.relay.metered.ca:80', 'turns:global.relay.metered.ca:443?transport=tcp'],
      username: '35d78c2aac879532494dee07',
      credential: '4GuxwubQt/vJui6m',
    },
  ];

  const KEEP_MESSAGES = 100;
  const PIECE = 150; // songs per message, so a long playlist doesn't hold up everything else
  // What this version understands. 2: songs can be taken off the list. 3: a cued song can be changed for another.
  // Versions before 1.12.0 don't say.
  const SPEAKS = 3;
  const MAX_LIST = 5000; // songs in a playlist sent by a manager

  // Text from other people: one line, no control characters, limited length.
  const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
  const cleanName = (s) => clean(s, 24) || 'Guest';
  // Requests that are still open: waiting for an answer, or for their song to be played.
  const isOpen = (m) => !!m.song && !m.played && m.answer !== 'declined';
  const cleanSong = (s) =>
    /^[\w-]{11}$/.test(s?.id)
      ? { id: s.id, title: clean(s.title, 200) || 'Untitled', artist: clean(s.artist, 200), ...(s.fromLink === true && { fromLink: true }) }
      : null;

  // What a manager may ask the host's browser to do. Returns a checked copy, or null.
  function cleanAction(m) {
    const { do: what, id } = m;
    const song = (x) => typeof x === 'string' && /^[\w-]{11}$/.test(x);
    const load = m.load === true && { load: true }; // onto the free deck straight away
    if (what === 'cue' || what === 'mix' || what === 'clear') return { do: what };
    if (what === 'play') return { do: what, on: m.on === true };
    if (what === 'song') return song(id) ? { do: what, id, ...load } : null;
    if (what === 'add') return cleanSong(m.song) && { do: what, song: cleanSong(m.song), next: m.next === true, ...load };
    if (what === 'fader') return song(id) && m.p >= 0 && m.p <= 1 ? { do: what, id, p: Number(m.p) } : null;
    if (what === 'jump') return Number.isInteger(m.beats) && Math.abs(m.beats) <= 32 ? { do: what, beats: Number(m.beats) } : null;
    if (what === 'auto') return { do: what, on: m.on === true };
    if (what === 'beats') return [8, 16, 32].includes(m.beats) ? { do: what, beats: m.beats } : null;
    if (what === 'style') return Object.hasOwn(globalThis.MixEngine.STYLES, m.style) ? { do: what, style: m.style } : null;
    if (what === 'answer') return ['next', 'added', 'declined'].includes(m.answer) ? { do: what, id: String(id), answer: m.answer, ...load } : null;
    if (what === 'list' && Array.isArray(m.tracks)) {
      const tracks = m.tracks.slice(0, MAX_LIST).map(cleanSong).filter(Boolean);
      return tracks.length ? { do: what, tracks } : null;
    }
    return null;
  }

  // Everyone can see each other's id, so it can't prove who someone is. It is made from a key that only
  // the host is shown, which stops a guest from posing as a manager.
  async function idFor(key) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
    return Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // True if fewer than `max` things happened in the last 5 seconds, counting this one.
  function allow(times, max) {
    const now = performance.now();
    while (times.length && now - times[0] >= 5000) times.shift();
    if (times.length >= max) return false;
    times.push(now);
    return true;
  }

  // A short fingerprint of a playlist, so someone who already has it isn't sent it again.
  function fingerprint(ids) {
    let x = 2166136261;
    for (const c of ids.join()) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
    return `${ids.length}:${x >>> 0}`;
  }
  const idsOf = (tracks) => tracks.map((t) => t.id);

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const newCode = () =>
    Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => LETTERS[n % LETTERS.length]).join('');

  // Registers with the introduction service under `id`.
  function openPeer(id) {
    return new Promise((ok, fail) => {
      const peer = new globalThis.Peer(id, { debug: 0, config: { iceServers: ICE_SERVERS } });
      const stop = (e) => {
        clearTimeout(timer);
        peer.destroy();
        fail(e);
      };
      const timer = setTimeout(() => stop(new Error('The connection service did not answer.')), ANSWER_MS);
      peer.once('error', stop);
      peer.once('open', () => {
        clearTimeout(timer);
        peer.off('error', stop);
        peer.on('error', () => {}); // later errors are handled where they matter
        ok(peer);
      });
    });
  }

  class Room extends EventTarget {
    constructor(engine) {
      super();
      this.engine = engine;
      this.session = 0;
      this.jumpTime = 0.35;
      this.clear();
      engine.addEventListener('change', () => {
        this.tickOff();
        this.castState();
      });
      engine.addEventListener('scanned', (e) => this.cast({ k: 'info', id: e.detail, info: engine.info[e.detail] }));
      engine.addEventListener('prepare', (e) =>
        this.cast({ k: 'prepare', track: engine.track(e.detail.id), info: engine.info[e.detail.id] })
      );
      engine.addEventListener('mix', (e) => {
        const { begin, ...plan } = e.detail;
        this.cast({ k: 'mix', plan, at: this.now() + (begin - engine.ctx.currentTime) * 1000 });
      });
      engine.addEventListener('aligned', (e) => {
        const { begin, ...songs } = e.detail;
        this.cast({ k: 'aligned', ...songs, at: this.now() + (begin - engine.ctx.currentTime) * 1000 });
      });
      engine.addEventListener('go', (e) => {
        const { begin, ...plan } = e.detail;
        this.cast({ k: 'go', ...plan, at: this.now() + (begin - engine.ctx.currentTime) * 1000 });
      });
      engine.addEventListener('named', (e) => this.cast({ k: 'more', tracks: [e.detail] }));
      engine.addEventListener('again', (e) => this.cast({ k: 'again', id: e.detail }));
      engine.addEventListener('jump', (e) => this.cast({ k: 'jump', ...e.detail }));
      // Older versions still have the song that was cued before. They must not fade over to it, so they change with the song instead.
      engine.addEventListener('uncued', () => (this.recued = true));
      engine.addEventListener('swapped', () => (this.recued = false));
      engine.addEventListener('fader', (e) => this.cast({ k: 'fader', p: e.detail.p }, this.recued ? 3 : 0));
      engine.addEventListener('tick', () => this.follow());
      setInterval(() => this.heartbeat(), PING_MS);
      // Closing the tab hands the room over straight away.
      window.addEventListener('pagehide', () => this.role && this.leave());
    }

    clear() {
      this.role = null; // host or guest
      this.code = null;
      this.status = 'off'; // off, connecting, on
      this.people = []; // in the order they joined, host first: { id, name, host, manager }
      this.guests = new Map(); // host only: connection -> { id, name, heard, proven }
      this.managers = new Set(); // host only: ids of the people who may control the music
      this.peer = null; // for direct connections
      this.cloud = null; // host only: the line to the room server
      this.via = null; // how the host was last reached: cloud or peer
      this.term = null; // host only: changes each time this browser becomes the host
      this.link = null; // guest only: the connection to the host
      this.me = null;
      this.key = null; // `me` is made from this. Only the host is ever sent it.
      this.owner = null; // id of the person who created the room
      this.handedBack = false; // the host is handing the room back to its owner
      this.listSize = 0; // guest only: how many songs the host's list has
      this.host = null; // last state heard from the host
      this.sent = null; // host only: last state sent to the guests
      this.messages = []; // { id, from, name, text } or { ..., song, answer, played }; notices have no sender
      this.recued = false; // host only: the cued song has been changed for another
      this.gone = new Set(); // host only: people announced as having left
      this.listRev = -1; // host only: the version of the list the guests are being sent
      this.pings = [];
      this.offset = 0;
      this.startedAt = null; // when the room was created, by the host's clock
      this.recovering = false;
      this.plan = this.lined = null; // guest only: the host's latest mix
      this.found = false; // guest only: the host has answered, but there is no connection yet
    }

    changed() {
      this.dispatchEvent(new Event('change'));
    }
    // Whether this person is a guest who may control the music.
    get manager() {
      return this.role === 'guest' && !!this.people.find((p) => p.id === this.me)?.manager;
    }
    // The host's clock.
    now() {
      return Date.now() + this.offset;
    }

    // ---- joining and leaving ----

    async create(name) {
      this.leave();
      const session = this.session;
      this.name = cleanName(name);
      this.role = 'host';
      this.status = 'connecting';
      this.changed();
      for (let tries = 1; ; tries++) {
        try {
          return await this.serve(newCode(), session);
        } catch (e) {
          if (session !== this.session) return;
          if (tries >= TRIES) return this.leave("Couldn't create the room. Check your connection.");
        }
      }
    }

    // `key` proves this person created the room, if they did.
    async join(code, name, key = null) {
      this.leave();
      const session = this.session;
      this.key = key;
      this.name = cleanName(name);
      this.code = code;
      this.role = 'guest';
      this.engine.follower = true;
      this.status = 'connecting';
      this.changed();
      const t0 = performance.now();
      for (let tries = 1; ; tries++) {
        try {
          return await this.attach(code, session);
        } catch (e) {
          if (session !== this.session) return;
          if (e.type === 'peer-unavailable') {
            if (!key) return this.leave('No room has that code.');
            // It's this person's own room. If their browser crashed, the others may only now be noticing and
            // about to take over, so keep looking for longer than that takes before opening it again.
            if (performance.now() - t0 > REOPEN_MS) {
              try {
                await this.serve(code, session, true);
                return this.engine.note('Nobody was left in your room, so it is open again with the same code.');
              } catch {
                if (session !== this.session) return;
              }
            }
            await wait(1000);
            if (session !== this.session) return;
            if (performance.now() - t0 < REOPEN_MS * 2) continue;
          }
          if (e.full) return this.leave('That room is full.');
          if (e.noRoute && tries >= 2) {
            return this.leave("Found the room, but your network and the host's can't connect. Try another network, such as a phone hotspot.");
          }
          if (tries >= TRIES) return this.leave("The host isn't answering. Ask if they're still online, then try again.");
        }
      }
    }

    leave(text) {
      const { role } = this;
      const session = ++this.session;
      if (role === 'host') this.sendAll({ t: 'bye' });
      if (role === 'guest' && this.link?.open) this.link.send(JSON.stringify({ t: 'bye' }));
      this.hangUp(150); // a moment for the goodbye to arrive
      this.clear();
      this.engine.follower = false;
      if (role === 'guest') this.engine.stop();
      if (text) this.engine.note(text);
      if (session === this.session) this.changed();
    }

    hangUp(ms) {
      const { peer, cloud, link } = this;
      this.peer = this.cloud = this.link = this.term = null;
      setTimeout(() => {
        peer?.destroy();
        cloud?.destroy();
        link?.close();
      }, ms);
    }

    // ---- names, chat and requests ----
    // Guests send these to the host, whose browser checks them and passes them on.

    toHost(m) {
      if (this.link?.open) this.link.send(JSON.stringify(m));
    }

    rename(name) {
      const old = this.name;
      this.name = cleanName(name);
      if (this.status !== 'on' || this.name === old) return;
      if (this.role === 'guest') return this.toHost({ t: 'name', name: this.name });
      this.post({ text: `${old} is now ${this.name}.` });
      this.castPeople();
    }

    say(text) {
      text = clean(text, 300);
      if (!text || this.status !== 'on') return false;
      if (this.role === 'host') this.post({ from: this.me, name: this.name, text });
      else this.toHost({ t: 'say', text });
      return true;
    }

    // Whether someone has asked for this song and it hasn't been played since. Hosts before 1.13.0 don't tick requests off,
    // but everyone knows which songs have been played.
    asked(id) {
      return this.messages.some((m) => m.song?.id === id && isOpen(m) && !(m.answer && this.engine.done.has(id)));
    }

    // Guests ask for a song. Only the host can put it in the mix.
    request(song) {
      if (this.role !== 'guest' || this.status !== 'on') return 'You are not connected to the room.';
      if (this.asked(song.id)) return 'That song has already been requested.';
      this.toHost({ t: 'request', song: cleanSong(song) });
      return `Requested "${song.title}".`;
    }

    answer(id, answer) {
      const m = this.messages.find((x) => x.id === id);
      if (this.role !== 'host' || !m?.song || m.answer || m.played) return;
      m.answer = answer;
      this.sendAll({ t: 'answer', id, answer });
      this.dispatchEvent(new CustomEvent('chat'));
    }

    // A requested song is being played, so its request is done. Everyone sees that in the chat.
    tickOff() {
      const { cur, phase } = this.engine;
      if (this.role !== 'host' || this.status !== 'on' || phase === 'idle' || phase === 'loading') return;
      for (const m of this.messages) {
        if (m.song?.id !== cur.id || !isOpen(m)) continue;
        m.played = true;
        this.sendAll({ t: 'played', id: m.id });
        this.dispatchEvent(new CustomEvent('chat'));
      }
    }

    post(m) {
      this.keep({ id: crypto.randomUUID(), ...m });
      this.sendAll({ t: 'chat', m: this.messages.at(-1) });
    }

    // Older messages go, but open requests stay for longer.
    keep(m) {
      const all = [...this.messages, m];
      const old = all.length - KEEP_MESSAGES;
      this.messages = all.filter((x, i) => i >= old || isOpen(x)).slice(-2 * KEEP_MESSAGES);
      this.dispatchEvent(new CustomEvent('chat', { detail: m }));
    }

    // ---- managers ----

    isManager(guest) {
      return guest.proven && this.managers.has(guest.id);
    }

    // The host gives someone control of the music, or takes it back. Returns a problem to show, if any.
    setManager(id, on) {
      const guest = [...this.guests.values()].find((g) => g.id === id);
      if (this.role !== 'host' || !guest || this.isManager(guest) === on) return null;
      if (!guest.proven) return `${guest.name} needs the newest version of MixRoom to be a manager.`;
      if (on) this.managers.add(id);
      else this.managers.delete(id);
      this.post({ text: on ? `${guest.name} is a manager now.` : `${guest.name} is no longer a manager.` });
      this.castPeople();
      return null;
    }

    // A manager's buttons. Returns a problem to show, if any.
    control(action) {
      if (!this.manager || this.status !== 'on' || !this.link?.open) return 'You are not connected to the room right now.';
      this.toHost({ ...action, t: 'do' });
      return null;
    }

    // The person who created the room is back and in step with the music, so they take over from here.
    // They are put first in line, and then this browser joins them as a guest.
    handBack(guest) {
      this.seats = [guest.id, ...this.seats.filter((id) => id !== guest.id)];
      this.castPeople();
      this.sendAll({ t: 'bye', back: true });
      this.via = this.cloud ? 'cloud' : 'peer';
      this.hangUp(300); // a moment for the message to arrive
      this.guests = new Map();
      this.role = 'guest';
      this.engine.follower = true;
      this.host = null;
      this.recover();
    }

    // Everything a guest is allowed to do. Anything else they send is ignored.
    fromGuest(conn, guest, m) {
      if (m.t === 'do') {
        // Dragging the crossfader sends many of these.
        if (!this.isManager(guest) || !allow(guest.actions, 150)) return;
        const action = cleanAction(m);
        const reply = (text) => conn.open && conn.send(JSON.stringify({ t: 'note', text }));
        if (action) this.dispatchEvent(new CustomEvent('control', { detail: { name: guest.name, action, reply } }));
        return;
      }
      if (!allow(guest.recent, 10)) return; // flooding
      if (m.t === 'say') {
        const text = clean(m.text, 300);
        if (text) this.post({ from: guest.id, name: guest.name, text });
      } else if (m.t === 'request') {
        const song = cleanSong(m.song);
        if (song && !this.asked(song.id)) {
          this.post({ from: guest.id, name: guest.name, song });
          this.tickOff(); // it may be playing right now
        }
      } else if (m.t === 'claim') {
        if (guest.proven && guest.id === this.owner && ['playing', 'idle'].includes(this.engine.phase)) this.handBack(guest);
      } else if (m.t === 'name') {
        const old = guest.name;
        guest.name = cleanName(m.name);
        if (guest.name === old) return;
        this.post({ text: `${old} is now ${guest.name}.` });
        this.castPeople();
      }
    }

    // ---- host ----

    // Becomes the server for `code`. Fails if someone else already is.
    async serve(code, session, reopen = false) {
      await this.identify(session);
      const { cloud, peer } = await this.register(code);
      if (session !== this.session) {
        cloud?.destroy();
        return peer.then((p) => p.destroy(), () => {});
      }
      const before = this.people;
      const promoted = this.role === 'guest' && !reopen;
      if (!promoted) this.owner = (reopen ? null : this.owner) ?? this.me;
      this.hangUp(0);
      this.code = code;
      this.role = 'host';
      this.status = 'on';
      this.guests = new Map();
      this.seats = before.map((p) => p.id); // keeps the joining order when people reconnect
      this.managers = new Set(before.filter((p) => p.manager).map((p) => p.id));
      this.pings = [];
      this.listRev = this.engine.rev;
      // The timer carries on under a new host, moved over to their clock.
      this.startedAt = this.startedAt === null ? Date.now() : this.startedAt - this.offset;
      this.offset = 0;
      const term = (this.term = {});
      this.takeCloud(cloud, session, term);
      this.takePeer(peer, session, term);
      const e = this.engine;
      e.follower = false;
      if (promoted) {
        if (!e.nextId && this.host?.next) e.pick(this.host.next.id, false);
        if (e.phase === 'playing') e.settle();
        if (this.handedBack && this.owner === this.me) {
          e.note("Welcome back. You're the host again.");
          this.post({ text: `${this.name} is back as the host.` });
        } else {
          e.note("The host left, so you're the host now.");
          const old = before.find((p) => p.host);
          if (old) this.gone.add(old.id);
          this.post({ text: `${old?.name ?? 'The host'} left. ${this.name} is the host now.` });
        }
      }
      this.handedBack = false;
      this.host = null;
      this.castPeople();
      this.changed();
    }

    // Claims `code` on the room server and for direct connections. Either will do, but neither may have a host already.
    // Resolves to the line to the room server, if it answered, and a promise of the other.
    async register(code) {
      const peer = openPeer(PREFIX + code);
      peer.catch(() => {}); // may fail before anyone is waiting for it
      const dropPeer = () => peer.then((p) => p.destroy(), () => {});
      const cloud = await globalThis.MixCloud.host(code).catch((e) => e);
      if (cloud.type === 'unavailable-id') {
        dropPeer();
        throw cloud;
      }
      if (cloud.type) {
        await peer;
        return { cloud: null, peer };
      }
      // PeerJS's service can take a minute to notice that a host is gone. The room server knows at once, so if the
      // last host was there, its word is enough.
      if (this.via !== 'cloud') {
        const other = await Promise.race([peer.catch((e) => e), wait(1500)]);
        if (other?.type === 'unavailable-id') {
          cloud.destroy();
          throw other;
        }
      }
      return { cloud, peer };
    }

    // Lets guests in through the room server, now or once it can be reached.
    async takeCloud(cloud, session, term) {
      while (!cloud) {
        await wait(60_000);
        if (term !== this.term) return;
        cloud = await globalThis.MixCloud.host(this.code).catch(() => null);
      }
      if (term !== this.term) return cloud.destroy();
      this.cloud = cloud;
      cloud.on('connection', (c) => this.welcome(c, session));
      cloud.on('lost', () => term === this.term && this.recover()); // someone took over while this browser was offline
    }

    // Lets guests in directly, now or once PeerJS's service allows it.
    async takePeer(opening, session, term) {
      let peer;
      while (!(peer = await opening.catch(() => null))) {
        await wait(5000);
        if (term !== this.term) return;
        opening = openPeer(PREFIX + this.code);
      }
      if (term !== this.term) return peer.destroy();
      this.peer = peer;
      peer.on('connection', (c) => this.welcome(c, session));
      peer.on('disconnected', () => {
        // Only the introduction service dropped. Guests are still connected, but new ones need it.
        setTimeout(() => this.peer === peer && !peer.destroyed && peer.reconnect(), 2000);
      });
      peer.on('error', (e) => {
        // Someone took over while this browser was offline. If the room server still has this host, it is a leftover.
        if (e.type !== 'unavailable-id' || this.peer !== peer) return;
        if (!this.cloud) return this.recover();
        this.peer = null;
        peer.destroy();
        this.takePeer(Promise.reject(e), session, term);
      });
    }

    async identify(session) {
      if (this.me) return;
      const key = this.key ?? crypto.randomUUID();
      const id = await idFor(key);
      if (session === this.session && !this.me) Object.assign(this, { key, me: id });
    }

    async admit(conn, m, session) {
      const id = String(m.id).slice(0, 64);
      const proven = typeof m.key === 'string' && (await idFor(m.key.slice(0, 64))) === id;
      if (session !== this.session || this.role !== 'host' || !conn.open || this.guests.has(conn)) return;
      // Nobody can take the place of someone who has shown that an id is theirs.
      const taken = this.managers.has(id) || [...this.guests.values()].some((g) => g.id === id && g.proven);
      if (taken && !proven) return conn.close();
      if (this.guests.size >= MAX_GUESTS) return conn.send(JSON.stringify({ t: 'full' }));
      const back = this.seats.includes(id) && !this.gone.delete(id);
      if (!this.seats.includes(id)) this.seats.push(id);
      for (const [c, g] of this.guests) if (g.id === id) this.guests.delete(c); // their old, broken connection
      const name = cleanName(m.name);
      const guest = { id, name, proven, speaks: Number(m.speaks) || 1, heard: performance.now(), recent: [], actions: [], has: null };
      this.guests.set(conn, guest);
      conn.send(JSON.stringify({ t: 'welcome' }));
      // After a change of host, people already have the list.
      const ids = idsOf(this.engine.tracks);
      if (ids.length && m.list === fingerprint(ids)) guest.has = ids;
      this.sendList(conn, guest);
      conn.send(JSON.stringify({ t: 'history', messages: this.messages }));
      if (!back) this.post({ text: `${name} joined.` });
      this.castPeople();
      this.sent = null;
      this.castState();
    }

    welcome(conn, session) {
      const drop = () => {
        const guest = this.guests.get(conn);
        if (!this.guests.delete(conn)) return;
        this.gone.add(guest.id);
        this.post({ text: `${guest.name} left.` });
        this.castPeople();
      };
      conn.on('close', drop);
      conn.on('error', drop);
      conn.on('data', (raw) => {
        if (session !== this.session || this.role !== 'host') return;
        let m;
        try {
          m = JSON.parse(raw);
        } catch {
          return;
        }
        const guest = this.guests.get(conn);
        if (guest) guest.heard = performance.now();
        if (m.t === 'hello' && !guest) this.admit(conn, m, session);
        else if (m.t === 'ping' && guest) conn.send(JSON.stringify({ t: 'pong', c: m.c, s: Date.now(), ...this.playhead() }));
        else if (m.t === 'bye') {
          drop();
          conn.close();
        } else if (guest) this.fromGuest(conn, guest, m);
      });
    }

    // `needs` leaves out guests whose version doesn't understand this.
    sendAll(m, needs = 0) {
      const text = JSON.stringify(m);
      const viaCloud = [];
      for (const [c, guest] of this.guests) {
        if (!c.open || guest.speaks < needs) continue;
        if (this.cloud && c.host === this.cloud) viaCloud.push(c);
        else c.send(text);
      }
      if (viaCloud.length) this.cloud.sendTo(viaCloud, text);
    }
    cast(m, needs) {
      if (this.role === 'host' && this.status === 'on') this.sendAll(m, needs);
    }

    // Brings a guest's list up to date, piece by piece, sending only what they don't have yet.
    // The list is everything the next host would need to carry on.
    async sendList(conn, guest) {
      if (guest.sending) return;
      guest.sending = true;
      const e = this.engine;
      const send = (k, tracks, top = false) => {
        const info = Object.fromEntries(tracks.filter((t) => e.info[t.id]).map((t) => [t.id, e.info[t.id]]));
        const played = idsOf(tracks).filter((id) => e.played.has(id));
        const before = idsOf(tracks).filter((id) => e.done.has(id) && !e.played.has(id)); // in an earlier round
        const m = { k, tracks, info, played, size: e.tracks.length };
        if (before.length) m.before = before;
        if (k === 'library') m.round = e.round;
        if (top) m.top = top;
        conn.send(JSON.stringify(m));
      };
      while (this.guests.get(conn) === guest && conn.open) {
        const want = e.tracks;
        if (guest.has && guest.speaks >= 2) {
          // Songs that are no longer on the list. If hardly any are left, sending those again is shorter.
          const on = new Set(idsOf(want));
          const left = guest.has.filter((id) => on.has(id));
          const gone = guest.has.filter((id) => !on.has(id));
          if (gone.length && gone.length < left.length * 10) {
            for (let i = 0; i < gone.length; i += PIECE * 5) conn.send(JSON.stringify({ k: 'less', ids: gone.slice(i, i + PIECE * 5), size: want.length }));
            guest.has = left;
          }
        }
        const { has } = guest;
        // Songs are nearly always added above or below the ones already there.
        const at = !has ? -1 : has.length ? want.findIndex((t) => t.id === has[0]) : 0;
        if (at < 0 || !has.every((id, i) => want[at + i]?.id === id)) {
          const first = want.slice(0, PIECE);
          send('library', first);
          guest.has = idsOf(first);
        } else if (at > 0) {
          const above = want.slice(Math.max(0, at - PIECE), at);
          send('more', above, true);
          guest.has = [...idsOf(above), ...has];
        } else if (want.length > has.length) {
          const below = want.slice(has.length, has.length + PIECE);
          send('more', below);
          guest.has = [...has, ...idsOf(below)];
        } else break;
        do await wait(40);
        while (conn.open && (conn.bufferSize > 0 || conn.dataChannel?.bufferedAmount > 32_000));
      }
      guest.sending = false;
    }

    castPeople() {
      const guests = [...this.guests.values()].sort((a, b) => this.seats.indexOf(a.id) - this.seats.indexOf(b.id));
      const own = this.managers.has(this.me) && { manager: true }; // a manager standing in as host stays a manager
      this.people = [{ id: this.me, name: this.name, host: true, ...own }, ...guests.map((g) => ({ id: g.id, name: g.name, ...(this.isManager(g) && { manager: true }) }))];
      this.sendAll({ t: 'people', people: this.people, startedAt: this.startedAt, owner: this.owner });
      this.changed();
    }

    // Where the song is. Sent with every reply to a ping, which keeps guests in step using very little data.
    playhead() {
      const e = this.engine;
      if (!e.playing || e.phase === 'idle' || e.phase === 'loading') return {};
      return { id: e.cur.id, pos: Number(e.cur.position().toFixed(3)), rate: Number(e.cur.rate.toFixed(5)) };
    }

    // Sends the full state, but only if something other than the passing of time has changed.
    castState() {
      const e = this.engine;
      if (this.role !== 'host' || this.status !== 'on') return;
      if (e.rev !== this.listRev) {
        this.listRev = e.rev;
        for (const [conn, guest] of this.guests) this.sendList(conn, guest);
      }
      const d = e.cur;
      const state = {
        k: 'state',
        track: e.track(d.id) ?? null,
        info: e.info[d.id],
        next: e.track(e.nextId) ?? null,
        loaded: e.phase === 'loading' ? null : e.idle.id, // also sent during a mix, for people who just joined
        pos: d.position(),
        at: this.now(),
        rate: d.rate,
        playing: e.playing && e.phase !== 'loading',
        phase: e.phase,
        // For managers, whose panel shows the host's choices.
        auto: e.auto,
        beats: e.beats,
        style: e.style,
        decided: e.decided,
        queued: e.queued,
        wanted: !!e.wanted,
        clear: e.over.length,
        round: e.round,
      };
      const { pos, at, rate, ...rest } = state;
      const now = performance.now();
      const last = this.sent;
      const rests = JSON.stringify(rest);
      const expected = last && last.pos + (rest.playing ? ((at - last.at) / 1000) * last.rate : 0);
      if (last && last.rests === rests && Math.abs(pos - expected) < 0.25 && now - last.when < REMIND_MS) return;
      this.sent = { rests, pos, at, rate, when: now };
      this.cast(state);
    }

    heartbeat() {
      if (this.status !== 'on') return;
      const now = performance.now();
      if (this.role === 'host') {
        for (const [conn, g] of this.guests) if (now - g.heard > SILENT_MS * 2) conn.close();
        this.castState();
      } else {
        if (this.link?.open) this.link.send(JSON.stringify({ t: 'ping', c: now }));
        if (now - this.heard > SILENT_MS) this.recover();
        else if (this.owner === this.me) this.claim();
      }
    }

    // Asks for the room back, once this player could carry on without anyone noticing.
    claim() {
      const { engine: e, host: h } = this;
      if (!h || e.tracks.length < this.listSize) return;
      const inStep = e.phase === 'playing' && e.cur.id === h.track?.id && (!h.playing || Math.abs(this.drift) < 0.2);
      if (h.phase === 'idle' || (h.phase === 'playing' && inStep)) this.toHost({ t: 'claim' });
    }

    // ---- connecting to a host ----

    async attach(code, session, cloudOnly = false) {
      await this.identify(session);
      if (session !== this.session) return;
      if (this.role === 'host') this.hangUp(0);
      try {
        return await this.attachCloud(code, session);
      } catch (e) {
        if (session !== this.session || !['unreachable', 'peer-unavailable'].includes(e.type) || cloudOnly) throw e;
      }
      if (!this.peer || this.peer.destroyed || this.peer.disconnected) {
        this.peer?.destroy();
        const peer = await openPeer('mixroom-guest-' + crypto.randomUUID());
        if (session !== this.session) return peer.destroy();
        this.peer = peer;
      }
      const { peer } = this;
      const calls = [];
      let used = null; // the first call that gets through
      const answered = () => calls.some((c) => c.peerConnection?.remoteDescription);
      await new Promise((ok, fail) => {
        const end = (fn, x) => {
          clearInterval(timer);
          clearInterval(again);
          peer.off('error', onError);
          for (const c of calls) if (fn === fail || c !== used) c.close();
          fn(x);
        };
        const onError = (e) => {
          // "No such room" may be a late reply to an earlier call, so ignore it once the host has answered one.
          if (e.type === 'peer-unavailable' && answered()) return;
          end(fail, e);
        };
        const call = () => {
          const conn = peer.connect(PREFIX + code, { reliable: true });
          if (!conn) return end(fail, new Error('The connection service dropped.'));
          calls.push(conn);
          conn.on('open', () => {
            if (used) return conn.close();
            used = conn;
            this.greet(conn);
          });
          this.listen(conn, session, () => end(ok), (e) => (e.full || used === conn) && end(fail, e));
        };
        const t0 = performance.now();
        const timer = setInterval(() => {
          const spent = performance.now() - t0;
          if (answered()) {
            if (!this.found) {
              this.found = true;
              this.changed();
            }
            if (spent > ROUTE_MS) end(fail, Object.assign(new Error('No route to the host.'), { noRoute: true }));
          } else if (spent > HOST_MS) end(fail, new Error('The host did not answer.'));
        }, 250);
        // The introduction service sometimes never answers a call, so keep calling.
        const again = setInterval(() => !used && call(), CALL_AGAIN_MS);
        peer.on('error', onError);
        call();
      });
      if (session === this.session) this.attached(used, 'peer');
    }

    // The same, through the room server.
    async attachCloud(code, session) {
      const conn = await globalThis.MixCloud.join(code);
      if (session !== this.session) return conn.close();
      this.found = true;
      this.changed();
      try {
        await new Promise((ok, fail) => {
          const timer = setTimeout(() => fail(new Error('The host did not answer.')), HOST_MS);
          const end = (fn) => (x) => {
            clearTimeout(timer);
            fn(x);
          };
          this.listen(conn, session, end(ok), end(fail));
          this.greet(conn);
        });
      } catch (e) {
        conn.close();
        throw e;
      }
      if (session !== this.session) return;
      this.peer?.destroy(); // left from an earlier try
      this.peer = null;
      this.attached(conn, 'cloud');
    }

    greet(conn) {
      const list = fingerprint(idsOf(this.engine.tracks));
      conn.send(JSON.stringify({ t: 'hello', id: this.me, key: this.key, name: this.name, list, speaks: SPEAKS }));
    }

    listen(conn, session, ok, fail) {
      conn.on('data', (raw) => {
        if (session !== this.session) return conn.close();
        const m = JSON.parse(raw);
        if (m.t === 'full') return fail(Object.assign(new Error('full'), { full: true }));
        if (m.t === 'welcome') {
          this.link = conn;
          ok();
        }
        if (this.link === conn) this.onHost(m);
      });
      conn.on('close', () => {
        fail(new Error('The host left.'));
        if (this.link === conn && session === this.session) this.recover();
      });
    }

    attached(conn, via) {
      this.via = via;
      this.role = 'guest';
      this.engine.follower = true;
      this.status = 'on';
      this.heard = performance.now();
      this.pings = [];
      for (let i = 0; i < 4; i++) setTimeout(() => conn.open && conn.send(JSON.stringify({ t: 'ping', c: performance.now() })), i * 150);
      this.changed();
    }

    // The host is gone. The first guest in line takes over the code; everyone else reconnects to it.
    async recover() {
      if (this.recovering || !this.role) return;
      this.recovering = true;
      const { session, code } = this;
      const line = this.people.filter((p) => !p.host).map((p) => p.id);
      const place = line.indexOf(this.me);
      const myTurn = (place < 0 ? line.length : place) * TURN_MS;
      const link = this.link;
      this.link = null;
      link?.close();
      if (this.role === 'host') this.via = this.cloud ? 'cloud' : 'peer';
      this.status = 'connecting';
      this.changed();
      const t0 = performance.now();
      await wait(500); // lets the old host's address be released
      while (session === this.session) {
        const spent = performance.now() - t0;
        if (spent > GIVE_UP_MS) return this.leave('Lost the connection to the room.');
        for (const step of spent >= myTurn ? ['serve', 'attach'] : ['attach']) {
          try {
            await (step === 'serve' ? this.serve(code, session) : this.attach(code, session, this.via === 'cloud' && spent < CLOUD_ONLY_MS));
            this.recovering = false;
            return;
          } catch {
            if (session !== this.session) return;
          }
        }
        await wait(700);
      }
    }

    onHost(m) {
      this.heard = performance.now();
      if (m.t === 'pong') {
        const rtt = performance.now() - m.c;
        this.pings = [...this.pings.slice(-9), { rtt, offset: m.s + rtt / 2 - Date.now() }];
        // The quickest round trip gives the most accurate clock reading.
        this.offset = this.pings.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
        if (m.id && m.id === this.host?.track?.id) this.host = { ...this.host, pos: m.pos, rate: m.rate, at: m.s };
      } else if (m.t === 'people') {
        this.people = m.people;
        this.startedAt = m.startedAt ?? null;
        this.owner = m.owner ?? null;
        this.changed();
      } else if (m.t === 'chat') this.keep(m.m);
      else if (m.t === 'history') {
        this.messages = m.messages;
        this.dispatchEvent(new CustomEvent('chat'));
      } else if (m.t === 'answer') {
        const asked = this.messages.find((x) => x.id === m.id);
        if (asked) asked.answer = m.answer;
        this.dispatchEvent(new CustomEvent('chat', { detail: asked && { ...asked, answered: true } }));
      } else if (m.t === 'played') {
        const asked = this.messages.find((x) => x.id === m.id);
        if (asked) asked.played = true;
        this.dispatchEvent(new CustomEvent('chat'));
      } else if (m.t === 'note') this.engine.note(clean(m.text, 300));
      else if (m.t === 'bye') {
        this.handedBack = m.back === true;
        this.recover();
      }
      else if (m.k) this.onCast(m);
    }

    // ---- guest ----

    learn(track, info) {
      const e = this.engine;
      if (!track) return;
      if (!e.track(track.id)) e.tracks.push(track);
      if (info) e.info[track.id] = info;
    }

    onCast(m) {
      const e = this.engine;
      // Which songs of a piece of the list have been played.
      const mark = () => {
        e.forget(idsOf(m.tracks).filter((id) => id !== e.cur.id));
        for (const id of m.played ?? []) e.begun(id);
        for (const id of m.before ?? []) e.done.add(id);
        e.round = m.round ?? e.round;
      };
      if (m.k === 'state') {
        this.learn(m.track, m.info);
        if (m.round !== undefined && m.round !== e.round) {
          e.played = new Set([e.cur.id]); // the host has started on the list again
          e.round = m.round;
        }
        this.host = m;
        this.follow();
        this.changed();
      } else if (m.k === 'library') {
        Object.assign(e.info, m.info);
        mark();
        this.listSize = m.size ?? m.tracks.length;
        e.setTracks(m.tracks);
      } else if (m.k === 'more') {
        // More of the list, or a song whose name has become known.
        const piece = m.tracks.map((t) => Object.assign(e.track(t.id) ?? {}, t));
        Object.assign(e.info, m.info);
        if (m.size === undefined) return e.changed();
        mark();
        this.listSize = m.size;
        const ids = new Set(idsOf(piece));
        const rest = e.tracks.filter((t) => !ids.has(t.id));
        e.setTracks(m.top ? [...piece, ...rest] : [...rest, ...piece]);
      } else if (m.k === 'less') {
        // This player may be a moment behind. What is on its decks stays.
        const gone = new Set(m.ids.filter((id) => id !== e.cur.id && id !== e.idle.id));
        e.forget(gone);
        this.listSize = m.size;
        e.setTracks(e.tracks.filter((t) => !gone.has(t.id)));
      } else if (m.k === 'again') {
        e.forget([m.id]);
        e.changed();
      } else if (m.k === 'info') e.info[m.id] = m.info;
      else if (m.k === 'prepare') {
        this.learn(m.track, m.info);
        if (m.track && e.phase === 'playing') e.prepare(m.track.id);
      } else if (m.k === 'mix') {
        this.joinMix(m);
      } else if (m.k === 'aligned') {
        this.lined = m;
        this.useAligned();
      } else if (m.k === 'jump') this.joinJump(m);
      else if (m.k === 'go') this.joinGo(m);
      else if (m.k === 'fader') e.setFader(e.live === 0 ? m.p : 1 - m.p);
    }

    // Mixes along with the host. If the next song is still loading here, joins as soon as it is ready,
    // as long as the mix hasn't begun by then.
    async joinMix(m) {
      const e = this.engine;
      const { plan } = m;
      this.plan = m;
      this.lined = null; // how the host lined up the two songs, once known
      if (e.phase !== 'playing') return;
      const late = !e.idle.ready || e.idle.id !== plan.id;
      if (late) await e.prepare(plan.id);
      for (;;) {
        const left = (m.at - this.now()) / 1000;
        if (this.plan !== m || e.phase !== 'playing' || !e.idle.ready || e.idle.id !== plan.id || left <= 0.2) return;
        // With too little time left to listen for the beat, wait for the host's result.
        if (!late || !plan.matched || left > 4.5 || this.lined) break;
        await e.sleep(100);
      }
      e.mix({ at: e.ctx.currentTime + (m.at - this.now()) / 1000, manual: plan.manual, plan });
      this.useAligned(); // may have come while the song was loading
    }

    // The host moved the cued song.
    async joinJump(m) {
      const e = this.engine;
      const last = (this.jumpHeard = m);
      for (let i = 0; i < 20 && e.phase === 'cueing'; i++) await e.sleep(100); // a moment behind the host
      if (this.jumpHeard === last && e.idle.id === m.id) e.follow(m.out, m.inc);
    }

    // The host pressed Mix now on a cued song.
    async joinGo(m) {
      const e = this.engine;
      for (let i = 0; i < 20 && e.phase === 'cueing'; i++) await e.sleep(100);
      if (e.idle.id === m.id) e.go({ begin: e.ctx.currentTime + (m.at - this.now()) / 1000, secs: m.secs, style: m.style });
    }

    useAligned() {
      const { engine: e, lined: m } = this;
      if (e.ctx && m) e.aligned = { out: m.out, inc: m.inc, begin: e.ctx.currentTime + (m.at - this.now()) / 1000 };
    }

    target() {
      const h = this.host;
      return h.pos + (h.playing ? ((this.now() - h.at) / 1000) * h.rate : 0);
    }

    // Runs several times a second and pulls this player towards the host's song and position.
    follow() {
      const e = this.engine;
      const h = this.host;
      if (this.role !== 'guest' || !h?.track || !e.ctx || e.phase === 'loading') return;
      const id = h.track.id;
      if (e.cur.id !== id) {
        if (['cued', 'fading'].includes(h.phase) && h.loaded === e.cur.id) {
          // This player finished the mix first, and the host's message saying the same is still on its way.
          if (e.playing !== h.playing) e.toggle(h.playing);
          return;
        }
        if (e.idle.id === id && e.idle.ready && e.phase !== 'playing') {
          // The host has finished this mix. Let an automatic fade complete by itself.
          if (e.phase !== 'fading') e.finish();
          return;
        }
        if (h.phase === 'loading' || e.failed.has(id)) return;
        if (e.idle.id === id && e.phase === 'playing' && e.playing && h.playing) {
          // Joined too late for this mix. Keep the old song going until the new one has loaded, then fade over.
          if (e.idle.ready) e.catchUp(() => this.target() + this.jumpTime);
          return;
        }
        e.playNow(id, Math.max(0, this.target()));
        return;
      }
      if (e.playing !== h.playing && h.phase !== 'loading') e.toggle(h.playing);
      // The host has taken the cued song off again. The one that comes instead is loaded below.
      if (['cueing', 'cued'].includes(e.phase) && h.loaded !== e.idle.id) e.uncue();
      if (e.phase !== 'playing' || !h.playing || e.cur.inAd()) return;
      if (h.loaded && e.idle.id !== h.loaded && e.track(h.loaded) && !e.failed.has(h.loaded)) e.prepare(h.loaded);
      const d = e.cur;
      const drift = (this.drift = this.target() - d.position());
      if (this.jumps?.load !== d.load) this.jumps = { load: d.load, left: 3 };
      // Right after a song loads, jump into place. Later on, jump only if far out.
      if (Math.abs(drift) > (this.jumps.left > 0 ? 0.2 : 1.6)) {
        const since = performance.now() - (this.lastJump ?? -1e9);
        if (since < 1500 || (this.jumps.left <= 0 && since < 5000)) return;
        // Whatever gap the last jump left shows how long jumps take on this computer.
        if (since < 4000) this.jumpTime = Math.max(0, Math.min(2, this.jumpTime + drift));
        this.lastJump = performance.now();
        this.jumps.left--;
        e.seek(this.target() + this.jumpTime);
      } else if (Math.abs(drift) > 0.05 || (this.nudging && Math.abs(drift) > 0.015)) {
        // Small gaps are closed by playing very slightly faster or slower.
        this.nudging = true;
        d.setRate(h.rate * (1 + Math.max(-0.03, Math.min(0.03, drift * 0.15))));
      } else {
        this.nudging = false;
        d.setRate(h.rate);
      }
    }
  }

  globalThis.MixRoomLink = Room;
})();
