// Three hidden YouTube Music players share one audio graph: decks A and B are heard, the third scans.
(() => {
  const D = globalThis.MixDSP;
  const RATE = 48000;
  const DECIMATE = RATE / D.FS;
  const RING = D.FS * 40;
  const SCAN_SPEED = 4;
  const PREROLL = 9; // seconds the next song plays silently so its beat can be lined up
  const LISTEN = 6.5; // seconds of audio used for that
  const PREPARE_BEFORE = 75; // load the next song this long before the mix, leaving room for an ad
  const MAX_DELAY = 40;
  const RESCUE = 4; // length of the last-moment fade in manual mode

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  class Cancelled extends Error {}

  class Deck {
    constructor(engine, index) {
      this.engine = engine;
      this.index = index;
      this.frame = this.newFrame();
      // The scanner plays at 4x, so its full-rate recording is already 12 kHz audio at normal speed.
      this.step = index === 2 ? 1 : DECIMATE;
      this.ring = new Float32Array(index === 2 ? RATE * 15 : RING);
      this.id = null;
      this.load = 0;
      this.reset();
    }

    newFrame() {
      const f = document.createElement('iframe');
      f.allow = 'autoplay; encrypted-media';
      return f;
    }

    build(ctx, merger, out) {
      this.tap = ctx.createGain();
      this.tap.channelCount = 1;
      this.tap.channelCountMode = 'explicit';
      this.tap.connect(merger, 0, this.index);
      if (!out) return;
      this.delay = ctx.createDelay(MAX_DELAY);
      this.trim = ctx.createGain();
      this.bass = ctx.createBiquadFilter();
      this.bass.type = 'lowshelf';
      this.bass.frequency.value = 180;
      this.sweep = ctx.createBiquadFilter();
      this.sweep.type = 'highpass';
      this.sweep.frequency.value = 10;
      this.fader = ctx.createGain();
      this.fader.gain.value = 0;
      this.delay.connect(this.trim).connect(this.bass).connect(this.sweep).connect(this.fader).connect(out);
    }

    reset() {
      this.video = null;
      this.lag = 0;
      this.rate = 1;
      this.wantPlay = false;
      this.ready = false;
      this.speeds = [];
    }

    doc() {
      try {
        return this.frame.contentDocument;
      } catch {
        return null;
      }
    }

    inAd() {
      return !!this.doc()?.querySelector('#movie_player.ad-showing');
    }

    // True once YouTube's player is steadily playing the song itself. Pausing or seeking before then breaks it.
    settled() {
      const c = this.doc()?.querySelector('#movie_player')?.classList;
      return (
        !!c && c.contains('playing-mode') && !c.contains('buffering-mode') && !c.contains('unstarted-mode') &&
        !c.contains('ad-showing') && this.video.duration > 30 && this.video.currentTime > 0.8
      );
    }

    onRightSong() {
      try {
        return new URLSearchParams(this.frame.contentWindow.location.search).get('v') === this.id;
      } catch {
        return false;
      }
    }

    unload() {
      this.load++;
      this.source?.disconnect();
      this.source = null;
      this.video?.pause();
      this.id = null;
      this.reset();
      // Swap in a fresh frame. Sending the old one to another page would make YouTube Music ask "Leave site?".
      const fresh = this.newFrame();
      this.frame.replaceWith(fresh);
      this.frame = fresh;
    }

    // Loads a song and leaves it paused at `at` seconds. Ads play out before this resolves.
    async open(id, at = 0) {
      this.unload();
      const load = this.load;
      this.id = id;
      const e = this.engine;
      e.changed();
      this.frame.contentWindow.location.replace(`https://music.youtube.com/watch?v=${encodeURIComponent(id)}`);
      let waited = 0;
      for (;;) {
        await e.sleep(200);
        if (load !== this.load) throw new Cancelled();
        const v = this.onRightSong() && this.doc()?.querySelector('video');
        if (v && v !== this.video) {
          this.source?.disconnect();
          this.video = v;
          this.source = e.ctx.createMediaElementSource(v);
          this.source.connect(this.tap);
          if (this.delay) this.source.connect(this.delay);
        }
        if (this.video && this.settled()) break;
        if (this.inAd()) continue;
        waited += 0.2;
        // Browsers sometimes block the player from starting by itself.
        if (waited > 6 && this.video?.paused && this.video.readyState >= 3) this.video.play().catch(() => {});
        if (waited > 40) throw new Error('This song did not load');
      }
      // A live stream has no end to mix out of.
      if (!Number.isFinite(this.video.duration) || this.doc().querySelector('.ytp-live')) throw new Error('This is a live stream');
      this.video.muted = false;
      this.video.volume = 1;
      await this.seek(at);
      this.video.pause();
      this.ready = true;
      const t = e.track(id);
      if (t?.fromLink) {
        t.title = this.doc().title.replace(/ [|-] YouTube Music$/, '') || t.title;
        delete t.fromLink;
        e.changed();
      }
    }

    async seek(at) {
      const v = this.video;
      const load = this.load;
      v.currentTime = Math.max(0, at);
      this.setLag(0);
      for (let i = 0; i < 150; i++) {
        await this.engine.sleep(100);
        if (load !== this.load) throw new Cancelled();
        if (!v.seeking && v.readyState >= 3) return;
      }
      throw new Error('The player stopped responding');
    }

    setLag(s) {
      this.lag = s;
      this.delay?.delayTime.setValueAtTime(s, this.engine.ctx.currentTime);
    }

    // The delay line still holds audio from before a speed change, so position() needs recent speeds.
    noteSpeed(r) {
      const t = this.engine.ctx.currentTime;
      if (this.speeds.at(-1)?.r === r) return;
      this.speeds.push({ t, r });
      while (this.speeds.length > 2 && this.speeds[1].t < t - MAX_DELAY - 1) this.speeds.shift();
    }

    setRate(r) {
      this.rate = r;
      if (this.wantPlay) this.noteSpeed(r);
      if (this.video && Math.abs(this.video.playbackRate - r) > 1e-4) this.video.playbackRate = r;
    }

    async play() {
      this.wantPlay = true;
      await this.video.play();
      this.noteSpeed(this.rate);
    }

    pause() {
      this.wantPlay = false;
      this.video?.pause();
    }

    // Song position that is coming out of the speakers right now.
    position() {
      if (!this.video) return 0;
      const now = this.engine.ctx.currentTime;
      const from = now - this.lag;
      let behind = (this.engine.ctx.outputLatency || 0) * this.rate;
      let end = now;
      for (let i = this.speeds.length - 1; i >= 0 && end > from; i--) {
        const start = Math.max(from, this.speeds[i].t);
        behind += (end - start) * this.speeds[i].r;
        end = start;
      }
      // Before the first known speed the deck was not playing, but the target delay is still ahead of us.
      behind += Math.max(0, end - from) * (this.speeds[0]?.r ?? this.rate);
      return this.video.currentTime - behind;
    }

    flat(gain) {
      const t = this.engine.ctx.currentTime;
      for (const [p, v] of [[this.fader.gain, gain], [this.bass.gain, 0], [this.sweep.frequency, 10]]) {
        p.cancelScheduledValues(0);
        p.setValueAtTime(v, t);
      }
    }

    // The most recent `secs` of recording, before this deck's delay. `back` skips the newest part.
    recent(secs, back = 0) {
      const perSec = RATE / this.step;
      const n = Math.round(secs * perSec);
      const end = Math.round((this.engine.written / RATE - back) * perSec);
      const x = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const k = end - n + i;
        x[i] = k >= 0 ? this.ring[k % this.ring.length] : 0;
      }
      return x;
    }
  }

  class Engine extends EventTarget {
    constructor() {
      super();
      this.tracks = [];
      this.info = {}; // song id -> analysis
      this.played = new Set();
      this.failed = new Set(); // could not be played
      this.unscanned = new Set(); // could not be scanned, but may still play
      this.auto = true;
      this.beats = 16;
      this.style = 'smooth';
      this.phase = 'idle'; // idle, loading, playing, cueing, cued, fading
      this.playing = false;
      this.follower = false;
      this.fade = 0; // crossfader: 0 is deck A, 1 is deck B
      this.live = 0;
      this.nextId = null;
      this.picked = false;
      this.written = 0;
      this.waiters = [];
      this.volume = 1;
      this.muted = false;
      this.startedAt = null; // when music started, for the timer when not in a room
      this.run = 0;
      this.scanning = null;
      this.decks = [0, 1, 2].map((i) => new Deck(this, i));
      setInterval(() => this.wake(), 100);
    }

    get cur() {
      return this.decks[this.live];
    }
    get idle() {
      return this.decks[1 - this.live];
    }
    track(id) {
      return this.tracks.find((t) => t.id === id);
    }
    changed() {
      this.dispatchEvent(new Event('change'));
    }
    emit(type, detail) {
      this.dispatchEvent(new CustomEvent(type, { detail }));
    }
    note(text) {
      this.emit('note', text);
    }

    // Timers slow down in background tabs, so waits are also driven by the audio callback.
    sleep(ms) {
      return new Promise((done) => this.waiters.push({ at: performance.now() + ms, done }));
    }
    // Waits on the audio clock, which stops while the music is paused.
    async until(t, alive) {
      while (this.ctx.currentTime < t && alive()) await this.sleep(60);
      return alive();
    }
    wake() {
      const now = performance.now();
      if (this.waiters.length) {
        const due = this.waiters.filter((w) => w.at <= now);
        this.waiters = this.waiters.filter((w) => w.at > now);
        for (const w of due) w.done();
      }
      if (now - (this.lastTick || 0) > 240) {
        this.lastTick = now;
        this.tick();
      }
    }

    // Must be called from a click, or the browser will not allow sound.
    start() {
      if (this.ctx) return this.ctx.resume();
      const ctx = (this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'playback' }));
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      this.master = ctx.createGain();
      this.master.gain.value = this.loudness();
      limiter.connect(this.master).connect(ctx.destination);
      const merger = ctx.createChannelMerger(3);
      this.decks.forEach((d, i) => d.build(ctx, merger, i < 2 ? limiter : null));
      this.recording = this.record(merger);
      this.scanLoop();
      return ctx.resume();
    }

    // Volume for this person only. It is the last step before their speakers, after everything rooms share.
    loudness() {
      return this.muted ? 0 : this.volume ** 2; // squared, because that is closer to how loudness is heard
    }
    setVolume(volume, muted) {
      this.volume = clamp(volume, 0, 1);
      this.muted = muted;
      this.master?.gain.setTargetAtTime(this.loudness(), this.ctx.currentTime, 0.02);
    }

    async record(merger) {
      await this.ctx.audioWorklet.addModule(chrome.runtime.getURL('recorder.js'));
      const node = (this.recorder = new AudioWorkletNode(this.ctx, 'mixroom-recorder', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 3,
        channelCountMode: 'explicit',
        channelInterpretation: 'discrete',
      }));
      node.port.onmessage = ({ data }) => {
        this.decks.forEach((d, c) => {
          const at = this.written / d.step;
          for (let i = 0; i < 2048 / d.step; i++) {
            let s = 0;
            for (let k = 0; k < d.step; k++) s += data[c][i * d.step + k];
            d.ring[(at + i) % d.ring.length] = s / d.step;
          }
        });
        this.written += 2048;
        this.wake();
      };
      merger.connect(node).connect(this.ctx.destination);
    }

    // ---- playlist ----

    setTracks(list) {
      const seen = new Set();
      this.tracks = list.filter((t) => !seen.has(t.id) && seen.add(t.id));
      if (this.nextId && !this.track(this.nextId)) this.nextId = null;
      this.changed();
    }

    // Adds a song from outside the playlist, at the top so it is scanned soon.
    add(track) {
      this.failed.delete(track.id);
      this.unscanned.delete(track.id);
      if (!this.track(track.id)) this.tracks = [{ ...track, added: true }, ...this.tracks];
      this.changed();
    }

    // Best remaining match for the current song. Songs not yet scanned are used only as a last resort.
    best() {
      const from = this.info[this.cur.id];
      let pool = this.tracks.filter((t) => t.id !== this.cur.id && !this.failed.has(t.id));
      if (!pool.length) return null;
      const fresh = pool.filter((t) => !this.played.has(t.id));
      if (fresh.length) pool = fresh;
      else this.played = new Set([this.cur.id]);
      const known = pool.filter((t) => this.info[t.id]);
      if (!from || !known.length) return pool[0].id;
      return known.reduce((a, b) => (D.match(from, this.info[b.id]).score > D.match(from, this.info[a.id]).score ? b : a)).id;
    }

    // ---- scanning ----

    async scanLoop() {
      const deck = this.decks[2];
      for (;;) {
        await this.sleep(500);
        if (this.follower || !this.playing || ['cueing', 'fading', 'loading'].includes(this.phase)) continue;
        const want = [this.track(this.cur.id), this.track(this.nextId), ...this.tracks];
        const t = want.find((x) => x && !this.info[x.id] && !this.failed.has(x.id) && !this.unscanned.has(x.id));
        if (!t) {
          if (deck.id) deck.unload();
          continue;
        }
        this.scanning = t.id;
        this.changed();
        try {
          this.info[t.id] = await this.scan(deck, t.id);
          this.emit('scanned', t.id);
        } catch (e) {
          if (!(e instanceof Cancelled)) {
            console.warn('[MixRoom] scan failed', t.id, e);
            this.unscanned.add(t.id);
          }
        }
        this.scanning = null;
        this.changed();
      }
    }

    async grab(deck, at, secs) {
      await deck.play();
      await deck.seek(at);
      deck.video.preservesPitch = false; // faster means higher, and 4x is exactly two octaves: same key
      deck.setRate(SCAN_SPEED);
      await this.sleep(250);
      const from = deck.video.currentTime;
      const w0 = this.written;
      const need = Math.round((secs / SCAN_SPEED) * RATE);
      for (let i = 0; this.written - w0 < need + 1024; i++) {
        if (i > 400) throw new Error('Scan stalled');
        await this.sleep(100);
        if (!deck.video) throw new Cancelled();
      }
      const reached = deck.video.currentTime;
      deck.setRate(1);
      if (reached - from < secs * 0.7) throw new Error('Scan stalled');
      return { x: deck.recent((this.written - w0) / RATE), from };
    }

    async scan(deck, id) {
      await deck.open(id);
      const dur = deck.video.duration;
      const mid = await this.grab(deck, Math.max(0, dur * 0.35), Math.min(36, dur * 0.4));
      const level = D.rms(mid.x);
      const head = await this.grab(deck, 0, 12);
      const tail = await this.grab(deck, dur - 23, 20);
      deck.unload();
      const { bpm, conf } = D.tempo(D.envelope(mid.x));
      const { name, camelot } = D.key(mid.x);
      const start = D.loudRegion(head.x, level * 0.12).first;
      const end = D.loudRegion(tail.x, level * 0.2).last;
      return {
        bpm: Math.round(bpm * 100) / 100,
        conf: Math.round(conf * 100) / 100,
        key: name,
        camelot,
        level,
        dur,
        inAt: start === null ? 0 : Math.max(0, head.from + start - 0.5),
        outAt: end === null ? dur - 24 : Math.min(dur - 0.5, tail.from + end),
      };
    }

    // ---- playback ----

    trimFor(id) {
      const level = this.info[id]?.level;
      return level ? clamp(0.16 / level, 0.4, 1.4) : 1;
    }

    // Starts a song straight away, replacing whatever is playing.
    async playNow(id, at = null) {
      const run = ++this.run;
      this.start();
      if (this.phase === 'idle') this.startedAt = Date.now();
      this.phase = 'loading';
      this.queued = null;
      this.playing = true;
      this.nextId = null;
      this.picked = false;
      this.idle.unload();
      const d = this.cur;
      d.flat(0);
      this.changed();
      try {
        await d.open(id, at ?? this.info[id]?.inAt ?? 0);
        if (run !== this.run) return;
        d.setRate(1);
        d.trim.gain.value = this.trimFor(id);
        this.played.add(id);
        this.phase = 'playing';
        if (this.playing) await d.play();
        d.flat(1);
        this.fade = this.live;
      } catch (e) {
        if (run !== this.run || e instanceof Cancelled) return;
        this.failed.add(id);
        this.note(`Couldn't play "${this.track(id)?.title ?? 'that song'}"`);
        const next = !this.follower && this.best();
        if (next) return this.playNow(next);
        this.phase = 'idle';
        this.playing = false;
      }
      this.changed();
    }

    stop() {
      this.run++;
      this.playing = false;
      this.phase = 'idle';
      this.nextId = null;
      this.decks.forEach((d) => d.unload());
      this.changed();
    }

    async toggle(on = !this.playing) {
      if (!this.ctx || this.phase === 'idle') return;
      this.playing = on;
      if (on) await this.ctx.resume();
      for (const d of [this.cur, this.idle]) {
        if (!d.ready) continue;
        if (on && d.held) d.play().catch(() => {});
        if (!on) {
          d.held = d.wantPlay;
          d.pause();
        }
      }
      // Suspending keeps the audio waiting in the delay line, so resuming is seamless.
      if (!on) await this.ctx.suspend();
      this.changed();
    }

    async seek(at) {
      if (this.phase !== 'playing') return;
      const d = this.cur;
      d.flat(0);
      try {
        await d.seek(at);
      } catch {
        return; // the stall check in tick() reloads the song
      }
      d.flat(1);
      this.changed();
    }

    // Chooses the next song. It is loaded on the idle deck when it is needed.
    // During a mix the choice is kept for the one after it.
    pick(id, byHand = true) {
      if (!id || id === this.cur.id) return;
      if (['cueing', 'cued', 'fading'].includes(this.phase)) {
        if (id !== this.idle.id) this.queued = id;
        return;
      }
      if (this.idle.id && this.idle.id !== id) this.idle.unload();
      this.nextId = id;
      this.picked = byHand;
      this.changed();
    }

    fadeSecs(id = this.cur.id) {
      const bpm = this.info[id]?.bpm;
      return clamp((this.beats * 60) / (bpm || 120) / this.cur.rate, 3, 30);
    }

    // Seconds until the mix begins by itself.
    timeLeft() {
      const d = this.cur;
      if (!d.video) return Infinity;
      const end = this.info[d.id]?.outAt ?? d.video.duration - 1;
      return (end - d.position()) / d.rate - (this.auto ? this.fadeSecs() : RESCUE);
    }

    // Loads a song on the idle deck. Asking again while it loads waits for the same load.
    prepare(id = this.nextId) {
      if (!id) return Promise.resolve();
      if (this.idle.id !== id) this.preparing = this.loadIdle(id);
      return this.preparing;
    }

    async loadIdle(id) {
      const d = this.idle;
      this.emit('prepare', { id });
      d.flat(0);
      try {
        await d.open(id, this.info[id]?.inAt ?? 0);
        d.trim.gain.value = this.trimFor(id);
      } catch (e) {
        if (e instanceof Cancelled) return;
        this.failed.add(id);
        d.unload();
        if (this.nextId === id) {
          this.nextId = null;
          this.picked = false;
        }
        this.note(`Couldn't load "${this.track(id)?.title ?? 'the next song'}", picking another`);
      }
      this.changed();
    }

    tick() {
      if (!this.ctx) return;
      const d = this.cur;
      for (const x of [this.cur, this.idle]) {
        const v = x.video;
        if (!v || !x.ready) continue;
        // Stop just before the end, or YouTube Music would move on to its own next song.
        if (v.duration - v.currentTime < 0.5 && x.onRightSong()) {
          if (x.wantPlay) x.noteSpeed(0);
          x.pause();
        } else if (!x.onRightSong()) x.pause();
        else if (x.wantPlay && v.paused && this.playing) v.play().catch(() => {});
        if (v.volume !== 1) v.volume = 1;
        if (v.muted) v.muted = false;
      }
      this.checkStall(d);
      this.emit('tick');
      if (this.follower || !this.playing) return;
      if (this.phase === 'cued' && !this.rescuing && this.timeLeft() < 0.5) this.rescue();
      if (this.phase !== 'playing') return;

      // Until loading starts, keep improving the choice as more songs are scanned.
      if (!this.picked && !this.idle.id) {
        const b = this.best();
        if (b !== this.nextId) {
          this.nextId = b;
          this.changed();
        }
      }
      if (!this.nextId) return;
      const left = this.timeLeft();
      if (left < PREPARE_BEFORE && !this.idle.id) this.prepare();
      // In manual mode this is only a safety net, so the room never falls silent.
      if (left < PREROLL && this.idle.ready) {
        this.mix({ at: this.ctx.currentTime + clamp(left, 0, PREROLL), secs: this.auto ? null : RESCUE });
      }
      else if (d.video && d.position() > d.video.duration - 0.6 && !this.idle.ready && !this.idle.id) this.playNow(this.nextId);
    }

    // Reloads the current song if its player has stopped moving, for example after a network drop.
    checkStall(d) {
      const now = performance.now();
      const at = d.video?.currentTime ?? 0;
      const s = this.stall;
      if (this.phase !== 'playing' || !this.playing || !d.wantPlay || d.inAd() || s?.id !== d.id || s.at !== at) {
        const tries = s?.id === d.id ? s.tries : 0;
        this.stall = { id: d.id, at, since: now, tries, good: at > 1 ? at : (s?.id === d.id && s.good) || 0 };
      } else if (now - s.since > 12000 && s.tries < 3) {
        s.tries++;
        s.since = now;
        console.warn('[MixRoom] player stalled, reloading', d.id);
        this.playNow(d.id, s.good);
      }
    }

    // "Mix now" button.
    async mixNow() {
      if (this.phase !== 'playing') return;
      if (!this.nextId) this.pick(this.best(), false);
      if (!this.idle.ready) {
        this.note('Loading the next song…');
        await this.prepare();
      }
      if (this.phase === 'playing' && this.idle.ready) await this.mix({});
    }

    // Gets the next song running and beat-matched, then leaves the crossfader to the person.
    async cue() {
      if (this.phase !== 'playing') return;
      if (!this.nextId) this.pick(this.best(), false);
      if (!this.idle.ready) {
        this.note('Loading the next song…');
        await this.prepare();
      }
      if (this.phase === 'playing' && this.idle.ready) await this.mix({ manual: true });
    }

    // Starts the next song silently, measures both beats, delays it so they line up, then fades.
    // A room listener passes the host's `plan`, so everyone mixes at the same moment.
    async mix({ at, secs: length = null, manual = false, plan = null }) {
      const run = ++this.run;
      const out = this.cur;
      const inc = this.idle;
      const ctx = this.ctx;
      const id = inc.id;
      const m = plan ?? D.match(this.info[out.id], this.info[id]);
      const inAt = plan?.inAt ?? this.info[id]?.inAt ?? 0;
      const matched = plan ? plan.matched : m.tempoOk;
      const rate = plan ? plan.rate : matched ? m.rate * out.rate : 1;
      const period = plan ? plan.period : 60 / ((this.info[out.id]?.bpm || 120) * out.rate);
      const secs = plan?.secs ?? length ?? (matched ? this.fadeSecs() : Math.min(6, this.fadeSecs()));
      const style = plan?.style ?? this.style;
      // A plain fade needs no beat-matching, just a moment for guests to get the message.
      let begin = at ?? ctx.currentTime + (matched ? PREROLL : 1.5);
      const alive = () => run === this.run;
      this.aligned = null;

      this.phase = 'cueing';
      this.mixInfo = { matched, rate, manual };
      this.changed();
      inc.flat(0);
      inc.setRate(rate);
      if (plan) out.setRate(plan.outRate); // a guest may have been catching up; that would pull the beats apart
      if (!plan) this.emit('mix', { id, rate, outRate: out.rate, inAt, matched, period, secs, style, manual, begin });
      try {
        await inc.play();
      } catch (e) {
        if (alive()) {
          this.phase = 'playing';
          this.note('The next song could not start');
          this.changed();
        }
        return;
      }

      // Delay that makes the song's opening reach the speakers exactly at `begin`.
      const nominal = () => (inc.video.currentTime - inAt) / rate + (begin - ctx.currentTime);
      // For a guest: the delay that lines the two songs up exactly as the host has them.
      const hosts = async () => {
        await this.until(ctx.currentTime + 0.8, () => alive() && !this.aligned);
        const h = this.aligned;
        if (!h) return null;
        begin = Math.max(ctx.currentTime + 0.05, h.begin);
        return inc.lag + (inc.position() - (h.inc + ((out.position() - h.out) * rate) / out.rate)) / rate;
      };
      const lead = begin - ctx.currentTime;
      if (matched && lead > 3) {
        if (!(await this.until(ctx.currentTime + Math.min(LISTEN + 1, lead - 1), alive))) return;
        const span = Math.min(LISTEN, lead - 2);
        const heard = out.recent(span, out.lag);
        const { lag, strength } = D.align(heard, inc.recent(span), period);
        // Snap the start to one of the outgoing song's beats.
        const phase = D.beatPhase(heard, period);
        const since = (((span - phase) % period) + period) % period;
        const now = ctx.currentTime;
        begin = now + Math.max(1, Math.round((begin - now + since) / period)) * period - since;
        const bar = period * 4;
        const target = plan && (await hosts());
        if (!alive()) return;
        // The host has already chosen the bar, so a guest only needs the nearest beat to that.
        const unit = target ? period : bar;
        const want = target ?? nominal();
        let delay = lag + Math.round((want - lag) / unit) * unit;
        while (delay < 0) delay += unit;
        inc.setLag(Math.min(delay, MAX_DELAY - 0.1));
        this.mixInfo.strength = strength;
      } else {
        const target = plan && (await hosts());
        if (!alive()) return;
        inc.setLag(clamp(target ?? nominal(), 0, MAX_DELAY - 0.1));
      }
      if (!plan) this.emit('aligned', { out: out.position(), inc: inc.position(), begin });

      if (manual) {
        if (!(await this.until(begin, alive))) return;
        this.phase = 'cued';
        this.changed();
        return;
      }
      begin = Math.max(begin, ctx.currentTime + 0.05);
      const end = begin + secs;
      this.schedule(out, inc, begin, secs, style, period);
      if (!(await this.until(begin, alive))) return;
      this.phase = 'fading';
      this.changed();
      while (ctx.currentTime < end) {
        await this.sleep(60);
        if (!alive()) return;
        const p = clamp(1 - (end - ctx.currentTime) / secs, 0, 1);
        this.fade = this.live === 0 ? p : 1 - p;
      }
      this.finish();
    }

    // A quick fade to the loaded song, for a guest who missed the mix. `at` gives the position to play from.
    async catchUp(at) {
      const run = ++this.run;
      const alive = () => run === this.run;
      const inc = this.idle;
      const id = inc.id;
      this.phase = 'fading';
      this.changed();
      inc.flat(0);
      inc.setRate(1);
      try {
        await inc.seek(at());
        if (!alive()) return;
        await inc.play();
      } catch {
        if (alive()) this.playNow(id, Math.max(0, at()));
        return;
      }
      if (!alive()) return;
      const t = this.ctx.currentTime + 0.05;
      this.schedule(this.cur, inc, t, 1, 'smooth', 0.5);
      if (await this.until(t + 1, alive)) this.finish();
    }

    schedule(out, inc, t0, secs, style, period) {
      const n = 64;
      const curve = (f) => Float32Array.from({ length: n }, (_, i) => f(i / (n - 1)));
      const ramp = (param, from, to, t, d) => {
        param.setValueAtTime(from, t);
        param.linearRampToValueAtTime(to, t + d);
      };
      const shapes = {
        smooth: [(p) => Math.cos((p * Math.PI) / 2), (p) => Math.sin((p * Math.PI) / 2)],
        rise: [(p) => Math.cos((Math.max(0, p - 0.25) / 0.75) * (Math.PI / 2)), (p) => Math.sin((p * Math.PI) / 2)],
        // Both songs stay up through the middle, with only one bassline at a time.
        bass: [(p) => Math.min(1, (1 - p) * 3), (p) => Math.min(1, p * 3)],
      };
      const [down, up] = shapes[style] ?? shapes.smooth;
      out.fader.gain.cancelScheduledValues(0);
      inc.fader.gain.cancelScheduledValues(0);
      out.fader.gain.setValueCurveAtTime(curve(down), t0, secs);
      inc.fader.gain.setValueCurveAtTime(curve(up), t0, secs);
      const beat = Math.min(period, secs / 4);
      const mid = t0 + secs / 2;
      inc.bass.gain.setValueAtTime(-24, t0);
      ramp(inc.bass.gain, -24, 0, mid, beat);
      ramp(out.bass.gain, 0, -24, mid, beat);
      if (style === 'rise') {
        out.sweep.frequency.setValueAtTime(20, t0);
        out.sweep.frequency.exponentialRampToValueAtTime(2500, t0 + secs);
      }
    }

    // The next song is cued but nobody moved the crossfader and this song is ending: move it for them.
    async rescue() {
      this.rescuing = true;
      const from = this.fade;
      const to = 1 - this.live;
      for (let i = 1; i <= 40 && this.phase === 'cued'; i++) {
        this.setFader(from + ((to - from) * i) / 40);
        await this.sleep((RESCUE * 1000) / 40);
      }
      this.rescuing = false;
    }

    // Moving the crossfader by hand. Returns false if the next song is not ready for it.
    setFader(x) {
      if (this.phase === 'fading') {
        this.run++; // take over from the automatic fade
        this.phase = 'cued';
        for (const d of [this.cur, this.idle]) d.flat(0);
      }
      if (this.phase !== 'cued') return false;
      this.fade = x;
      const t = this.ctx.currentTime;
      const p = this.live === 0 ? x : 1 - x;
      const go = (param, v) => param.setTargetAtTime(v, t, 0.02);
      go(this.cur.fader.gain, Math.cos((p * Math.PI) / 2));
      go(this.idle.fader.gain, Math.sin((p * Math.PI) / 2));
      const swap = clamp((p - 0.4) / 0.2, 0, 1);
      go(this.cur.bass.gain, -24 * swap);
      go(this.idle.bass.gain, -24 * (1 - swap));
      if (!this.follower) this.emit('fader', { p });
      if (p > 0.995) this.finish();
      else this.changed();
      return true;
    }

    finish() {
      this.run++;
      const old = this.cur;
      this.live = 1 - this.live;
      this.fade = this.live;
      this.cur.flat(1);
      old.flat(0);
      old.unload();
      this.played.add(this.cur.id);
      this.nextId = this.queued ?? null;
      this.picked = !!this.queued;
      this.queued = null;
      this.phase = 'playing';
      this.emit('swapped');
      this.changed();
      this.settle();
    }

    // Eases the new song back to its own speed.
    async settle() {
      const d = this.cur;
      const load = d.load;
      const from = d.rate;
      if (this.follower || Math.abs(from - 1) < 0.0005) return;
      for (let i = 1; i <= 40; i++) {
        await this.sleep(300);
        if (load !== d.load || d !== this.cur) return;
        if (this.phase !== 'playing') return;
        d.setRate(from + ((1 - from) * i) / 40);
      }
    }
  }

  globalThis.MixEngine = Engine;
})();
