// Keeps everyone in a room on the same song, position and mix. Each person plays the audio themselves.
//
// The host's browser is the server: guests connect straight to it. PeerJS's public service only
// introduces browsers to each other. The room code is the host's address there, so when the host
// leaves, the next person takes over that address and the same code keeps working.
(() => {
  const PREFIX = 'mixroom-v1-';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes such as O and 0
  const MAX_GUESTS = 20;
  const SILENT_MS = 7_000; // no word from the host for this long means they are gone
  const TURN_MS = 6000; // head start each person in line gets before the next one tries to take over
  const GIVE_UP_MS = 90_000;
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

  // Text from other people: one line, no control characters, limited length.
  const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
  const cleanName = (s) => clean(s, 24) || 'Guest';
  const cleanSong = (s) =>
    /^[\w-]{11}$/.test(s?.id)
      ? { id: s.id, title: clean(s.title, 200) || 'Untitled', artist: clean(s.artist, 200), ...(s.fromLink === true && { fromLink: true }) }
      : null;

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
      engine.addEventListener('change', () => this.castState());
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
      engine.addEventListener('fader', (e) => this.cast({ k: 'fader', p: e.detail.p }));
      engine.addEventListener('tick', () => this.follow());
      setInterval(() => this.heartbeat(), PING_MS);
      // Closing the tab hands the room over straight away.
      window.addEventListener('pagehide', () => this.role && this.leave());
    }

    clear() {
      this.role = null; // host or guest
      this.code = null;
      this.status = 'off'; // off, connecting, on
      this.people = []; // in the order they joined, host first: { id, name, host }
      this.guests = new Map(); // host only: connection -> { id, name, heard }
      this.peer = null;
      this.link = null; // guest only: the connection to the host
      this.me = null;
      this.host = null; // last state heard from the host
      this.sent = null; // host only: last state sent to the guests
      this.messages = []; // { id, from, name, text } or { ..., song, answer }; notices have no sender
      this.gone = new Set(); // host only: people announced as having left
      this.listSig = '';
      this.pings = [];
      this.offset = 0;
      this.startedAt = null; // when the room was created, by the host's clock
      this.recovering = false;
      this.found = false; // guest only: the host has answered, but there is no connection yet
    }

    changed() {
      this.dispatchEvent(new Event('change'));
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

    async join(code, name) {
      this.leave();
      const session = this.session;
      this.name = cleanName(name);
      this.code = code;
      this.role = 'guest';
      this.engine.follower = true;
      this.status = 'connecting';
      this.changed();
      for (let tries = 1; ; tries++) {
        try {
          return await this.attach(code, session);
        } catch (e) {
          if (session !== this.session) return;
          if (e.type === 'peer-unavailable') return this.leave('No room has that code.');
          if (e.full) return this.leave('That room is full.');
          if (e.noRoute && tries >= 2) {
            return this.leave("Found the room, but your network and the host's can't connect. Try another network, such as a phone hotspot.");
          }
          if (tries >= TRIES) return this.leave("The host isn't answering. Ask if they're still online, then try again.");
        }
      }
    }

    leave(text) {
      const { role, peer } = this;
      const session = ++this.session;
      if (role === 'host') this.sendAll({ t: 'bye' });
      if (role === 'guest' && this.link?.open) this.link.send(JSON.stringify({ t: 'bye' }));
      this.clear();
      // A moment for the goodbye to arrive.
      if (peer) setTimeout(() => peer.destroy(), 150);
      this.engine.follower = false;
      if (role === 'guest') this.engine.stop();
      if (text) this.engine.note(text);
      if (session === this.session) this.changed();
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

    // Guests ask for a song. Only the host can put it in the mix.
    request(song) {
      if (this.role !== 'guest' || this.status !== 'on') return 'You are not connected to the room.';
      if (this.messages.some((m) => m.song?.id === song.id && !m.answer)) return 'That song has already been requested.';
      this.toHost({ t: 'request', song: cleanSong(song) });
      return `Requested "${song.title}".`;
    }

    answer(id, answer) {
      const m = this.messages.find((x) => x.id === id);
      if (this.role !== 'host' || !m?.song || m.answer) return;
      m.answer = answer;
      this.sendAll({ t: 'answer', id, answer });
      this.dispatchEvent(new CustomEvent('chat'));
    }

    post(m) {
      this.keep({ id: crypto.randomUUID(), ...m });
      this.sendAll({ t: 'chat', m: this.messages.at(-1) });
    }

    keep(m) {
      this.messages = [...this.messages, m].slice(-KEEP_MESSAGES);
      this.dispatchEvent(new CustomEvent('chat', { detail: m }));
    }

    // Everything a guest is allowed to do. Anything else they send is ignored.
    fromGuest(guest, m) {
      const now = performance.now();
      guest.recent = guest.recent.filter((t) => now - t < 5000);
      if (guest.recent.length >= 10) return; // flooding
      guest.recent.push(now);
      if (m.t === 'say') {
        const text = clean(m.text, 300);
        if (text) this.post({ from: guest.id, name: guest.name, text });
      } else if (m.t === 'request') {
        const song = cleanSong(m.song);
        if (song && !this.messages.some((x) => x.song?.id === song.id && !x.answer)) {
          this.post({ from: guest.id, name: guest.name, song });
        }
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
    async serve(code, session) {
      const peer = await openPeer(PREFIX + code);
      if (session !== this.session) return peer.destroy();
      const before = this.people;
      const promoted = this.role === 'guest';
      this.peer?.destroy();
      this.peer = peer;
      this.link = null;
      this.code = code;
      this.role = 'host';
      this.status = 'on';
      this.guests = new Map();
      this.seats = before.map((p) => p.id); // keeps the joining order when people reconnect
      this.me ??= crypto.randomUUID();
      this.pings = [];
      // The timer carries on under a new host, moved over to their clock.
      this.startedAt = this.startedAt === null ? Date.now() : this.startedAt - this.offset;
      this.offset = 0;
      peer.on('connection', (c) => this.welcome(c, session));
      peer.on('disconnected', () => {
        // Only the introduction service dropped. Guests are still connected, but new ones need it.
        setTimeout(() => session === this.session && this.peer === peer && !peer.destroyed && peer.reconnect(), 2000);
      });
      peer.on('error', (e) => {
        // Someone took over while this browser was offline.
        if (e.type === 'unavailable-id' && session === this.session && this.peer === peer) this.recover();
      });
      const e = this.engine;
      e.follower = false;
      if (promoted) {
        if (!e.nextId && this.host?.next) e.pick(this.host.next.id, false);
        if (e.phase === 'playing') e.settle();
        e.note("The host left, so you're the host now.");
        const old = before.find((p) => p.host);
        if (old) this.gone.add(old.id);
        this.post({ text: `${old?.name ?? 'The host'} left. ${this.name} is the host now.` });
      }
      this.host = null;
      this.castPeople();
      this.changed();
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
        if (m.t === 'hello' && !guest) {
          if (this.guests.size >= MAX_GUESTS) return conn.send(JSON.stringify({ t: 'full' }));
          const id = String(m.id).slice(0, 64);
          const back = this.seats.includes(id) && !this.gone.delete(id);
          if (!this.seats.includes(id)) this.seats.push(id);
          for (const [c, g] of this.guests) if (g.id === id) this.guests.delete(c); // their old, broken connection
          const name = cleanName(m.name);
          this.guests.set(conn, { id, name, heard: performance.now(), recent: [] });
          conn.send(JSON.stringify({ t: 'welcome' }));
          conn.send(JSON.stringify(this.library()));
          conn.send(JSON.stringify({ t: 'history', messages: this.messages }));
          if (!back) this.post({ text: `${name} joined.` });
          this.castPeople();
          this.sent = null;
          this.castState();
        } else if (m.t === 'ping' && guest) conn.send(JSON.stringify({ t: 'pong', c: m.c, s: Date.now(), ...this.playhead() }));
        else if (m.t === 'bye') {
          drop();
          conn.close();
        } else if (guest) this.fromGuest(guest, m);
      });
    }

    sendAll(m) {
      const text = JSON.stringify(m);
      for (const c of this.guests.keys()) if (c.open) c.send(text);
    }
    cast(m) {
      if (this.role === 'host' && this.status === 'on') this.sendAll(m);
    }

    // Everything the next host would need to carry on.
    library() {
      const e = this.engine;
      const info = Object.fromEntries(e.tracks.filter((t) => e.info[t.id]).map((t) => [t.id, e.info[t.id]]));
      return { k: 'library', tracks: e.tracks, info, played: [...e.played] };
    }

    castPeople() {
      const guests = [...this.guests.values()].sort((a, b) => this.seats.indexOf(a.id) - this.seats.indexOf(b.id));
      this.people = [{ id: this.me, name: this.name, host: true }, ...guests.map(({ id, name }) => ({ id, name }))];
      this.sendAll({ t: 'people', people: this.people, startedAt: this.startedAt });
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
      const sig = e.tracks.map((t) => t.id + t.title).join();
      if (sig !== this.listSig) {
        this.listSig = sig;
        this.cast(this.library());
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
      }
    }

    // ---- connecting to a host ----

    async attach(code, session) {
      if (!this.peer || this.peer.destroyed || this.peer.disconnected || this.role === 'host') {
        this.peer?.destroy();
        const peer = await openPeer('mixroom-guest-' + crypto.randomUUID());
        if (session !== this.session) return peer.destroy();
        this.peer = peer;
        this.me ??= crypto.randomUUID();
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
            conn.send(JSON.stringify({ t: 'hello', id: this.me, name: this.name }));
          });
          conn.on('data', (raw) => {
            if (session !== this.session) return conn.close();
            const m = JSON.parse(raw);
            if (m.t === 'full') return end(fail, Object.assign(new Error('full'), { full: true }));
            if (m.t === 'welcome') {
              this.link = conn;
              end(ok);
            }
            if (this.link === conn) this.onHost(m);
          });
          conn.on('close', () => {
            if (used === conn) end(fail, new Error('The host left.'));
            if (this.link === conn && session === this.session) this.recover();
          });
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
      const conn = used;
      if (session !== this.session) return;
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
      this.status = 'connecting';
      this.changed();
      const t0 = performance.now();
      await wait(500); // lets the old host's address be released
      while (session === this.session) {
        const spent = performance.now() - t0;
        if (spent > GIVE_UP_MS) return this.leave('Lost the connection to the room.');
        for (const step of spent >= myTurn ? ['serve', 'attach'] : ['attach']) {
          try {
            await this[step](code, session);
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
        this.changed();
      } else if (m.t === 'chat') this.keep(m.m);
      else if (m.t === 'history') {
        this.messages = m.messages;
        this.dispatchEvent(new CustomEvent('chat'));
      } else if (m.t === 'answer') {
        const asked = this.messages.find((x) => x.id === m.id);
        if (asked) asked.answer = m.answer;
        this.dispatchEvent(new CustomEvent('chat', { detail: asked && { ...asked, answered: true } }));
      } else if (m.t === 'bye') this.recover();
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
      if (m.k === 'state') {
        this.learn(m.track, m.info);
        this.host = m;
        this.follow();
        this.changed();
      } else if (m.k === 'library') {
        e.setTracks(m.tracks);
        Object.assign(e.info, m.info);
        for (const id of m.played) e.played.add(id);
      } else if (m.k === 'info') e.info[m.id] = m.info;
      else if (m.k === 'prepare') {
        this.learn(m.track, m.info);
        if (m.track && e.phase === 'playing') e.prepare(m.track.id);
      } else if (m.k === 'mix') {
        const wait = (m.at - this.now()) / 1000;
        if (e.phase === 'playing' && e.idle.ready && e.idle.id === m.plan.id && wait > 0.2) {
          e.mix({ at: e.ctx.currentTime + wait, manual: m.plan.manual, plan: m.plan });
        }
      } else if (m.k === 'aligned') {
        if (e.ctx) e.aligned = { out: m.out, inc: m.inc, begin: e.ctx.currentTime + (m.at - this.now()) / 1000 };
      } else if (m.k === 'fader') e.setFader(e.live === 0 ? m.p : 1 - m.p);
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
        if (h.phase === 'fading' && h.loaded === e.cur.id) {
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
