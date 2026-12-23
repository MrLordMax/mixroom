// Three hidden YouTube Music players share one audio graph: decks A and B are heard, the third scans.
(() => {
  const D = globalThis.MixDSP;
  const { Wave, shape, PER_SEC } = globalThis.MixWave;
  const RATE = 48000;
  const DECIMATE = RATE / D.FS;
  const RING = D.FS * 40;
  const SCAN_SPEED = 4;
  const SCAN_EXACT = 0.04; // how many seconds of the song a player's clock may be off at that speed
  const PREROLL = 9; // seconds the next song plays silently so its beat can be lined up
  const LISTEN = 6.5; // seconds of audio used for that
  const PREPARE_BEFORE = 75; // load the next song this long before the mix, leaving room for an ad
  const MAX_DELAY = 40;
  const JUMP_DELAY = 20; // jumps within this much of the delay line are instant; longer ones move the player
  const JUMP_LEAD = 1.6; // seconds a player gets to move for one of those
  const RESCUE = 4; // length of the last-moment fade in manual mode
  const CHANGE_BEFORE = 15; // a cued song can be changed until this long before that. The new one has to load and be lined up.

  const SCAN_AHEAD = 60; // stop scanning once this many songs are ready to choose from
  const SCAN_ADDED = 20; // but always scan this many of those that someone added or asked for
  const SCAN_FIRST = 5; // this many come before the whole waveforms
  const SCAN_FIRST_WHOLE = 2; // the same while someone is looking at whole songs
  const KEEP_WAVES = 6;
  const OPEN = 20000; // Hz: a low-pass filter set here lets everything through

  // How one song gives way to the next. "random" picks one of the others each time.
  const STYLES = {
    smooth: 'Smooth', rise: 'Rise', bass: 'Bass swap', filter: 'Filter', echo: 'Echo out',
    loop: 'Loop roll', brake: 'Vinyl stop', cut: 'Quick cut', random: 'Surprise me',
  };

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
      this.dull = ctx.createBiquadFilter();
      this.dull.type = 'lowpass';
      this.dull.frequency.value = OPEN;
      this.fader = ctx.createGain();
      this.fader.gain.value = 0;
      this.delay.connect(this.trim).connect(this.bass).connect(this.sweep).connect(this.dull).connect(this.fader).connect(out);
      // An echo that skips the fader, so it can ring on after the song itself has stopped.
      this.echoIn = ctx.createGain();
      this.echoIn.gain.value = 0;
      this.echo = ctx.createDelay(2);
      const thin = ctx.createBiquadFilter();
      thin.type = 'highpass';
      thin.frequency.value = 250;
      const again = ctx.createGain();
      again.gain.value = 0.55;
      this.dull.connect(this.echoIn).connect(thin).connect(this.echo).connect(out);
      this.echo.connect(again).connect(this.echo);
    }

    reset() {
      this.video = null;
      this.lag = 0;
      this.rate = 1;
      this.wantPlay = false;
      this.held = false; // was playing when the music was paused
      this.ready = false;
      this.speeds = [];
      this.began = 0; // where the player last started from
      this.gone = 0; // samples taken out of the recording
      this.off = null; // add this to a position to get the matching place in the song's waveform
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
        if (this.inAd() || e.ctx.state !== 'running') continue; // a player waits as well while the music is paused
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
        e.emit('named', t);
        e.changed();
      }
    }

    async seek(at) {
      const v = this.video;
      const load = this.load;
      v.currentTime = Math.max(0, at);
      this.began = v.currentTime;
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
      this.delay?.delayTime.cancelScheduledValues(0);
      this.delay?.delayTime.setValueAtTime(s, this.engine.ctx.currentTime);
    }

    // Changes the delay with a very short dip, so there is no click. `open` keeps it silent until that time.
    glideLag(s, open = 0) {
      const t = this.engine.ctx.currentTime + 0.005;
      const gain = this.trim.gain;
      const level = this.engine.trimFor(this.id);
      gain.cancelScheduledValues(0);
      gain.setTargetAtTime(0, t, 0.002);
      this.lag = s;
      this.delay.delayTime.setValueAtTime(s, t + 0.012);
      gain.setTargetAtTime(level, Math.max(open, t + 0.014), 0.002);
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
      const rest = [[this.bass.gain, 0], [this.sweep.frequency, 10], [this.dull.frequency, OPEN], [this.echoIn.gain, 0], [this.delay.delayTime, this.lag]];
      for (const [p, v] of [[this.fader.gain, gain], ...rest]) {
        p.cancelScheduledValues(0);
        p.setValueAtTime(v, t);
      }
    }

    // How many samples have been recorded.
    get count() {
      return this.engine.written / this.step - this.gone;
    }

    // The most recent `secs` of recording, before this deck's delay. `back` skips the newest part.
    recent(secs, back = 0) {
      const perSec = RATE / this.step;
      const n = Math.round(secs * perSec);
      const end = Math.round(this.count - back * perSec);
      const x = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const k = end - n + i;
        x[i] = k >= 0 ? this.ring[k % this.ring.length] : 0;
      }
      return x;
    }

    // The silences in the recording from sample `from` on: where each starts and ends.
    silences(from) {
      const { ring, count } = this;
      const found = [];
      for (let i = from, run = 0; i <= count; i++) {
        if (i < count && ring[i % ring.length] === 0) {
          run++;
          continue;
        }
        if (run > 100) found.push([i - run, i]);
        run = 0;
      }
      return found;
    }

    // Takes samples `a` to `b` out of the recording. What was recorded after them moves up.
    cut(a, b) {
      const { ring, count } = this;
      for (let i = b; i < count; i++) ring[(i - b + a) % ring.length] = ring[i % ring.length];
      this.gone += b - a;
    }
  }

  class Engine extends EventTarget {
    constructor() {
      super();
      this.tracks = [];
      this.rev = 0; // goes up whenever the list changes
      this.info = {}; // song id -> analysis
      this.played = new Set(); // in this round. Once nothing else is left, everything can come again.
      this.round = 0;
      this.done = new Set(); // played since they were put on the list, in any round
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
      this.queued = null; // chosen while a mix was on its way, to come after it
      this.wanted = null; // Cue or Mix now was pressed, and the next song is still loading: { manual }
      this.written = 0;
      this.waiters = [];
      this.volume = 1;
      this.muted = false;
      this.startedAt = null; // when music started, for the timer when not in a room
      this.run = 0;
      this.scanning = null;
      this.waves = new Map(); // song id -> waveform, for the last few songs on the decks
      this.unread = new Map(); // song id -> how often reading its waveform went wrong. Three times is enough.
      // Set while waveforms are on screen: { next, ahead, whole }. `next` is the id of the next song, once that is decided,
      // `ahead` how many seconds still to come are in view, and `whole` whether the songs are shown from start to end.
      this.look = null;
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
      if (this.index?.of !== this.tracks || this.index.size !== this.tracks.length) {
        this.index = { of: this.tracks, size: this.tracks.length, map: new Map(this.tracks.map((t) => [t.id, t])) };
      }
      return this.index.map.get(id);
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
          const at = d.count;
          for (let i = 0; i < 2048 / d.step; i++) {
            let s = 0;
            for (let k = 0; k < d.step; k++) s += data[c][i * d.step + k];
            d.ring[(at + i) % d.ring.length] = s / d.step;
          }
        });
        this.written += 2048;
        this.writtenAt = data[3];
        this.wake();
      };
      merger.connect(node).connect(this.ctx.destination);
    }

    // ---- playlist ----

    setTracks(list) {
      const seen = new Set();
      this.tracks = list.filter((t) => !seen.has(t.id) && seen.add(t.id));
      this.rev++;
      // A song that was chosen may not be on this list. Then another has to be found.
      if (this.nextId && !this.track(this.nextId)) {
        this.nextId = null;
        this.picked = false;
      }
      if (this.queued && !this.track(this.queued)) this.queued = null;
      this.changed();
    }

    // Adds a song from outside the playlist, at the top so it is scanned soon.
    // One that has already been played gets another turn.
    add(track) {
      this.failed.delete(track.id);
      this.unscanned.delete(track.id);
      const known = this.track(track.id);
      if (track.id !== this.cur.id && this.done.has(track.id)) {
        this.forget([track.id]);
        if (known) this.emit('again', track.id);
      }
      if (!known) {
        this.tracks = [{ ...track, added: true }, ...this.tracks];
        this.rev++;
      } else if (!known.added) {
        // It is wanted for itself now, so it stays when another playlist is used.
        this.tracks = this.tracks.map((t) => (t === known ? { ...t, added: true } : t));
      }
      this.changed();
    }

    begun(id) {
      this.played.add(id);
      this.done.add(id);
    }
    // From now on these count as not played.
    forget(ids) {
      for (const id of ids) {
        this.played.delete(id);
        this.done.delete(id);
      }
    }

    // The last song has played to its end, and there is nothing to follow it.
    get ended() {
      const { video, ready } = this.cur;
      return this.phase === 'playing' && ready && !this.nextId && !this.idle.id && video.duration - video.currentTime < 0.6;
    }

    // The songs on the list that have been played and aren't needed any more. The ones on the decks still are, and so is a next
    // song that was chosen by hand.
    get over() {
      const keep = new Set([this.ended ? null : this.cur.id, this.idle.id, this.queued, this.picked ? this.nextId : null]);
      return [...this.done].filter((id) => !keep.has(id) && this.track(id));
    }

    // Takes those songs off the list. Returns their ids.
    clearPlayed() {
      const gone = new Set(this.over);
      if (gone.has(this.cur.id)) this.stop();
      this.forget(gone);
      if (gone.size) this.setTracks(this.tracks.filter((t) => !gone.has(t.id)));
      return [...gone];
    }

    // Best remaining match for the current song. Songs not yet scanned are used only as a last resort.
    best() {
      const from = this.info[this.cur.id];
      let pool = this.tracks.filter((t) => t.id !== this.cur.id && !this.failed.has(t.id));
      if (!pool.length) return null;
      const fresh = pool.filter((t) => !this.played.has(t.id));
      if (fresh.length) pool = fresh;
      else {
        this.played = new Set([this.cur.id]);
        this.round++;
      }
      const known = pool.filter((t) => this.info[t.id]);
      if (!from || !known.length) return pool[0].id;
      return known.reduce((a, b) => (D.match(from, this.info[b.id]).score > D.match(from, this.info[a.id]).score ? b : a)).id;
    }

    // ---- scanning ----

    async scanLoop() {
      const deck = this.decks[2];
      for (;;) {
        await this.sleep(500);
        if (!this.playing || ['cueing', 'fading', 'loading'].includes(this.phase)) continue;
        if (this.follower) {
          // The host scans for everyone, but a manager's browser reads its own waveforms.
          if (!(await this.readWaves(deck)) && deck.id) deck.unload();
          continue;
        }
        // Every scan opens a whole YouTube Music page, so a long list is scanned a bit at a time as songs are played.
        const ready = this.tracks.reduce((n, x) => n + (this.info[x.id] && !this.played.has(x.id) && !this.failed.has(x.id) ? 1 : 0), 0);
        const added = this.tracks.filter((x) => x.added && !this.played.has(x.id)).slice(0, SCAN_ADDED);
        const want = [this.track(this.cur.id), this.track(this.nextId), ...added, ...(ready < SCAN_AHEAD ? this.tracks : [])];
        const t = want.find((x) => x && !this.info[x.id] && !this.failed.has(x.id) && !this.unscanned.has(x.id));
        this.scanned = !t;
        // What is about to be on screen comes first. The rest of the waveforms wait until there are a few songs to choose
        // from, unless the next song is already decided.
        const enough = !t || ready >= (this.look?.whole ? SCAN_FIRST_WHOLE : SCAN_FIRST) || this.picked || this.phase === 'cued';
        const whole = enough && t?.id !== this.cur.id && t?.id !== this.nextId;
        if (await this.readWaves(deck, whole)) continue;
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
      // Most of a second's work, so it is done a little at a time.
      const slowly = (steps) => D.inSteps(steps, () => this.sleep(5));
      const { bpm, conf } = await slowly(D.tempoSteps(await slowly(D.envelopeSteps(mid.x))));
      const { name, camelot } = await slowly(D.keySteps(mid.x));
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

    // ---- waveforms ----

    // False while scanning more songs may still change which one is next. Its waveform would be read for nothing.
    get decided() {
      return !!(this.picked || this.idle.id || this.scanned);
    }

    // Null for a song whose waveform nothing has asked for yet, unless its length is given.
    wave(id, dur) {
      let w = this.waves.get(id);
      if (!w && dur) {
        w = new Wave(dur);
        const old = [...this.waves.keys()].filter((x) => x !== this.cur.id && x !== this.idle.id && x !== this.look?.next);
        if (this.waves.size >= KEEP_WAVES && old.length) this.waves.delete(old[0]);
        this.waves.set(id, w);
      }
      return w ?? null;
    }

    // What to read next. First the part of both songs that will be on screen soon, then the rest of them.
    missing(whole) {
      if (!this.look) return null;
      const d = this.cur;
      const next = this.look.next !== d.id ? this.look.next : null;
      const here = d.ready ? d.position() : 0;
      const there = this.phase === 'cued' ? this.cuePosition() : this.info[next]?.inAt ?? 0;
      // Changing songs takes the scanner a few seconds, so once it is there it reads well ahead.
      const ahead = (id) => (this.decks[2].id === id ? 45 : Math.max(12, this.look.ahead));
      const soon = [[d.id, here, here + ahead(d.id)], [next, there, there + ahead(next)]];
      if (this.phase === 'cued') soon.reverse();
      for (const [id, from, to] of [...soon, ...(whole ? [[d.id, here], [next, 0], [d.id, 0]] : [])]) {
        if (!id || this.failed.has(id) || this.unread.get(id) >= 3) continue;
        const w = this.wave(id);
        const at = w ? w.gap(from, to ?? w.dur) : Math.max(0, from);
        if (at !== null) return { id, at };
      }
      return null;
    }

    // Reads part of one waveform with the scanner. Returns false if there is nothing to read.
    async readWaves(deck, whole = true) {
      const want = this.missing(whole);
      if (!want) return false;
      const { id } = want;
      try {
        if (deck.id !== id || !deck.ready) await deck.open(id);
        const { duration: dur } = deck.video;
        const w = this.wave(id, dur);
        const end = dur - 1.5; // the player must not reach the end, or YouTube Music starts another song
        w.skip(end - 1, dur);
        const from = w.gap(want.at, dur);
        if (from === null) return true;
        // Already at full speed when it starts, so that nothing at the start of the song is missed.
        deck.pause();
        deck.video.preservesPitch = false;
        deck.setRate(SCAN_SPEED);
        await deck.seek(Math.max(0, from - 5)); // a little of what is already known, to join up with
        await deck.play();
        await this.sleep(400);
        if (!deck.video) return true;
        const step = RATE / PER_SEC / SCAN_SPEED; // samples of recording for each point of the waveform
        // Where the end of the recording is in the song, by the player's clock.
        const clock = () => deck.video.currentTime - (this.ctx.currentTime - this.writtenAt) * SCAN_SPEED;
        // Work back from here to where it started.
        let at = deck.began;
        let read = deck.count - Math.round(Math.max(0, clock() - at) * PER_SEC) * step;
        const [at0, read0] = [at, read];
        // A busy computer can't always keep up with this speed. The player then falls silent for a moment, and the rest of the song
        // comes late. So check the recording against the player's clock ten times a second, and take such silences out.
        let checks = [{ to: deck.count, late: 0 }];
        const late = (some) => some.map((c) => c.late).sort((a, b) => a - b)[some.length >> 1];
        for (let first = true, waits = 0; ; ) {
          await this.sleep(100);
          if (!deck.video || deck.id !== id) return true;
          if (++waits > 200) throw new Error('Reading stalled');
          const over = deck.video.currentTime >= end;
          checks.push({ to: deck.count, late: at0 + (deck.count - read0) / step / PER_SEC - clock() });
          const usual = late(checks.slice(0, 3));
          // Up to just before the last check that was on time, everything is where it should be.
          const sure = checks[checks.findLastIndex((c) => c.late - usual < SCAN_EXACT) - 1]?.to ?? read;
          const extra = late(checks.slice(-3)) - usual;
          if (Math.abs(extra) > SCAN_EXACT) {
            const silences = extra > 0 ? deck.silences(sure) : [];
            // How long they really are only shows a little after they end. After two seconds of silence it is better to start again.
            if (silences.at(-1)?.[1] > checks.at(-3).to && !over && extra < 2 * SCAN_SPEED) continue;
            const secs = silences.reduce((sum, [a, b]) => sum + b - a, 0) / step / PER_SEC;
            if (secs && Math.abs(secs - extra) < SCAN_EXACT * 1.5) {
              checks = checks.filter((c) => c.to <= silences[0][0]);
              for (const [a, b] of silences.reverse()) deck.cut(a, b);
            } else if (Math.abs(extra) > 0.6) throw new Error('Reading was interrupted');
            else checks = checks.slice(-3); // it was only the clock
          }
          const points = Math.max(0, Math.floor(((over ? deck.count : sure) - read) / step));
          if (points < 8 * PER_SEC && !over) continue;
          waits = 0;
          const part = shape(deck.recent((points * step) / RATE, (deck.count - read - points * step) / RATE));
          if (first) {
            at -= usual;
            at += w.join(part, at);
            w.skip(from, at); // never ask again for something that couldn't be read
          } else w.put(part, at);
          first = false;
          this.unread.delete(id);
          at += points / PER_SEC;
          read += points * step;
          if (over) w.skip(at - 0.1, dur);
          const now = this.missing(whole);
          const go = this.playing && !['fading', 'loading'].includes(this.phase);
          // Carry on only if this is still the most useful thing to read.
          if (over || !go || now?.id !== id || Math.abs(now.at - at) > 1) break;
        }
      } catch (e) {
        if (e instanceof Cancelled) return true;
        this.unread.set(id, (this.unread.get(id) ?? 0) + 1);
        console.warn('[MixRoom] waveform', id, e.message);
      } finally {
        if (deck.video) {
          deck.setRate(1);
          deck.pause();
        }
      }
      return true;
    }

    // Compares what a deck has just played with the song's waveform, so the picture shows exactly what is heard.
    // Also fills in the waveform where the scanner hasn't been yet.
    listen(d) {
      if (!d.ready || !d.wantPlay || !d.video || d.inAd()) return;
      const now = this.ctx.currentTime;
      const r = d.rate;
      const end = d.video.currentTime - (now - this.writtenAt) * r;
      const since = now - (d.speeds.at(-1)?.t ?? now);
      const steady = Math.floor(Math.min(20, (end - d.began) / r, since) * 10 - 3) / 10;
      const span = Math.min(6, steady);
      if (!(span >= 2.5)) return;
      const w = this.wave(d.id, d.video.duration);
      const part = shape(d.recent(span));
      const at = end - span * r;
      const found = w.locate(part, at, r);
      if (found !== null) d.off = d.off === null || Math.abs(found - d.off) > 0.05 ? found : d.off + (found - d.off) * 0.3;
      // The recording also holds what a delayed deck is about to play.
      const start = end - steady * r;
      if (w.gap(Math.max(0, start), end - 0.1) !== null) w.put(shape(d.recent(steady)), start + (found ?? d.off ?? 0), r);
    }

    // Where a deck is in its song's waveform right now. Before a cued song comes in, this counts up to its start.
    wavePosition(d) {
      if (d === this.idle && this.phase !== 'fading') {
        const { inAt, begin, rate } = this.mixInfo ?? {};
        if (this.phase === 'cued') return this.cuePosition() + (d.off ?? 0);
        const start = this.info[d.id ?? this.look?.next]?.inAt ?? 0;
        if (this.phase !== 'cueing') return start;
        return (begin ? inAt - (begin - this.ctx.currentTime) * rate : inAt) + (d.off ?? 0);
      }
      return d.position() + (d.off ?? 0);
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
        this.begun(id);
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
    // A cued song that nobody has heard yet makes way, and the new one is cued instead. Once a mix is on its way, the choice is
    // kept for the one after it.
    pick(id, byHand = true) {
      if (!id || id === this.cur.id) return;
      const mixing = ['cueing', 'cued', 'fading'].includes(this.phase);
      if (mixing && id === this.idle.id) return void (this.nextId ??= id);
      if (mixing && !this.changeable) {
        this.queued = id;
        return this.changed();
      }
      if (this.queued === id) this.queued = null;
      this.nextId = id;
      this.picked = byHand;
      if (mixing) {
        this.uncue();
        return void this.cue();
      }
      if (this.idle.id && this.idle.id !== id) this.idle.unload();
      this.changed();
    }

    // How far the crossfader has moved towards the next song, from 0 to 1.
    get moved() {
      return this.live === 0 ? this.fade : 1 - this.fade;
    }

    // Whether the cued song can still be changed: nobody has heard it, nothing is moving it in, and there is time for another.
    get changeable() {
      const waiting = this.phase === 'cued' || (this.phase === 'cueing' && this.mixInfo.manual && !this.mixWhenCued);
      return waiting && this.moved < 0.02 && !this.gliding && this.timeLeft({ auto: false }) > CHANGE_BEFORE;
    }

    // Takes the cued song off its deck. The other one just plays on.
    uncue() {
      this.run++;
      this.gliding = this.jumped = this.aligned = null;
      this.phase = 'playing';
      this.fade = this.live;
      this.cur.flat(1);
      this.idle.flat(0);
      this.idle.unload();
      this.emit('uncued');
      this.changed();
      this.settle();
    }

    fadeSecs(beats = this.beats) {
      const bpm = this.info[this.cur.id]?.bpm;
      return clamp((beats * 60) / (bpm || 120) / this.cur.rate, 3, 30);
    }

    // Seconds until the mix begins by itself. A manager's panel passes the host's settings.
    timeLeft({ auto, beats } = this) {
      const d = this.cur;
      if (!d.video) return Infinity;
      const end = this.info[d.id]?.outAt ?? d.video.duration - 1;
      return (end - d.position()) / d.rate - (auto ? this.fadeSecs(beats) : RESCUE);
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
      // One deck at a time, about once a second each.
      if (this.look && this.playing && this.writtenAt) {
        this.turn = ((this.turn ?? 0) + 1) % 4;
        if (this.turn % 2 === 0) this.listen(this.decks[this.turn / 2]);
      }
      const { ended } = this;
      if (ended !== this.wasEnded) {
        this.wasEnded = ended;
        this.changed(); // the last song can be cleared as well now
      }
      this.emit('tick');
      if (this.follower || !this.playing) return;
      if (this.phase === 'cued' && !this.gliding && this.timeLeft({ auto: false }) < 0.5) this.rescue();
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
      // The song is already over, and only now is there one to follow it.
      if (d.video && !this.idle.id && d.position() > d.video.duration - 0.6) return void this.playNow(this.nextId);
      const left = this.timeLeft();
      if (left < PREPARE_BEFORE && !this.idle.id) this.prepare();
      // In manual mode this is only a safety net, so the room never falls silent.
      if (left < PREROLL && this.idle.ready) {
        this.mix({ at: this.ctx.currentTime + clamp(left, 0, PREROLL), secs: this.auto ? null : RESCUE });
      }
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

    // "Mix now" button. After Cue, it does the crossfade by itself.
    async mixNow() {
      if (this.phase === 'cueing' && this.mixInfo.manual) {
        this.mixWhenCued = true;
        return 'Matching the beat first. Then the mix starts by itself.';
      }
      if (this.phase === 'cued') return this.go();
      await this.bring(false);
    }

    // Gets the next song running and beat-matched, then leaves the crossfader to the person.
    async cue() {
      if (!this.wanted?.manual) await this.bring(true);
    }

    // Loads the next song and starts to mix it in. If another one is chosen while it loads, that one comes instead.
    // Pressing the other button meanwhile takes over from this.
    async bring(manual) {
      const want = (this.wanted = { manual });
      const on = () => this.wanted === want && this.phase === 'playing';
      if (on()) this.changed();
      while (on()) {
        if (!this.nextId) this.pick(this.best(), false);
        const id = this.nextId;
        if (!id) break;
        if (!this.idle.ready) {
          this.note('Loading the next song…');
          await this.prepare();
        }
        if (!on()) break;
        if (this.nextId !== id || !this.idle.ready || !this.playing) {
          await this.sleep(100);
          continue;
        }
        // With no time left to line up the beats at leisure, tick() mixes it in.
        if (D.match(this.info[this.cur.id], this.info[id]).tempoOk && this.timeLeft({ auto: false }) < PREROLL) break;
        this.wanted = null;
        return this.mix({ manual });
      }
      if (this.wanted !== want) return;
      this.wanted = null;
      this.changed();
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
      const style = plan?.style ?? this.pickStyle();
      // A plain fade needs no beat-matching, just a moment for guests to get the message.
      let begin = at ?? ctx.currentTime + (matched ? PREROLL : 1.5);
      const alive = () => run === this.run;
      this.aligned = null;

      this.mixWhenCued = false;
      this.phase = 'cueing';
      const beat = matched ? period * rate : 60 / (this.info[id]?.bpm || 120); // in seconds of the next song
      this.mixInfo = { matched, rate, manual, period, beat, inAt };
      this.jumped = null;
      inc.from = inAt;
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
      const hosts = async (secs = 0.8) => {
        await this.until(ctx.currentTime + secs, () => alive() && !this.aligned);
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
        // The host lines up the beats just before the mix begins. Without that, this could only guess.
        const target = plan && (await hosts(matched ? Math.max(0.8, begin - ctx.currentTime - 0.3) : 0.8));
        if (!alive()) return;
        inc.setLag(clamp(target ?? nominal(), 0, MAX_DELAY - 0.1));
      }
      this.mixInfo.begin = begin;
      if (!plan) this.emit('aligned', { out: out.position(), inc: inc.position(), begin });

      if (manual) {
        if (!(await this.until(begin, alive))) return;
        this.phase = 'cued';
        this.changed();
        if (this.mixWhenCued) this.go();
        return;
      }
      await this.runFade(begin, secs, style, period, alive);
    }

    // The automatic crossfade.
    async runFade(begin, secs, style, period, alive) {
      const { ctx } = this;
      begin = Math.max(begin, ctx.currentTime + 0.05);
      const end = begin + secs;
      this.schedule(this.cur, this.idle, begin, secs, style, period);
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

    pickStyle() {
      if (this.style !== 'random') return this.style;
      const others = Object.keys(STYLES).filter((s) => s !== 'random' && s !== this.lastStyle);
      return (this.lastStyle = others[Math.floor(Math.random() * others.length)]);
    }

    // Crossfades to the cued song, starting on the next bar. A room listener passes the host's `plan`.
    async go(plan = null) {
      while (this.phase === 'cued' && this.jumped?.busy) await this.sleep(60);
      if (this.phase !== 'cued' || !this.playing || (this.gliding && !plan)) return;
      const { matched, period, beat, rate } = this.mixInfo;
      const left = this.timeLeft({ auto: false }) + RESCUE; // until this song runs out
      const done = this.moved;
      let secs = plan?.secs ?? (matched ? this.fadeSecs() : Math.min(6, this.fadeSecs()));
      // If someone has already moved the crossfader, carry on from there.
      if (!plan && done > 0.02) return this.glide(clamp(secs * (1 - done), 1, Math.max(1, left)));
      const run = ++this.run;
      const alive = () => run === this.run;
      let begin = plan?.begin;
      if (!plan) {
        // Leaves guests a moment to get the message, and waits for a song that was told to start over.
        const wait = Math.max(0.6, (-this.cueBeats() * beat) / rate - 0.1);
        begin = matched ? this.nextBar(wait) : this.ctx.currentTime + wait;
        secs = clamp(secs, 1.5, Math.max(1.5, left - (begin - this.ctx.currentTime)));
      }
      const style = plan?.style ?? this.pickStyle();
      this.phase = 'fading';
      this.changed();
      if (!plan) this.emit('go', { id: this.idle.id, begin, secs, style });
      await this.runFade(begin, secs, style, period, alive);
    }

    // When the next bar of the playing song starts, at least `wait` seconds from now.
    nextBar(wait) {
      const { period, begin } = this.mixInfo;
      const now = this.ctx.currentTime;
      const beat = D.beatPhase(this.cur.recent(LISTEN, this.cur.lag), period) - LISTEN; // a recent beat, from now
      let t = now + beat + Math.ceil((wait - beat) / period) * period;
      while (Math.round((t - begin) / period) % 4) t += period;
      return t;
    }

    // ---- jumping around in the cued song ----

    // Where the cued song is, in seconds. During a jump this is where it will be once the jump is done.
    cuePosition() {
      const j = this.jumped;
      return j?.busy ? j.pos + (this.ctx.currentTime - j.t) * this.mixInfo.rate : this.idle.position();
    }
    // The same in beats from where the song starts. Below zero, it is waiting to come in.
    cueBeats() {
      return (this.cuePosition() - this.mixInfo.inAt) / this.mixInfo.beat;
    }

    // Moves the cued song by whole beats, so it stays on the beat of the song that is playing.
    // 0 starts it again on the next bar, and so does going back further than its start.
    jump(beats) {
      if (this.phase !== 'cued' || !this.playing || this.gliding) return;
      const { beat, rate, inAt } = this.mixInfo;
      const inc = this.idle;
      const now = this.cueBeats();
      if (!beats || now + beats < -0.1) {
        // Counted in bars, so it keeps its place against the other song's bars.
        const restart = (need) => -Math.ceil((now + need / beat) / 4 - 0.05) * 4;
        beats = restart(0.05);
        if (!this.instant(beats)) beats = restart(JUMP_LEAD * rate);
        if (!beats) return;
      } else if (inAt + (now + beats) * beat > inc.video.duration - 30) return "That's too close to the end of the song.";
      const pos = this.cuePosition() + beats * beat;
      this.emit('jump', { id: inc.id, out: this.cur.position(), inc: pos });
      this.jumpTo(pos);
    }

    // For a guest: the same jump, worked out from where the host's two songs are against each other.
    follow(out, pos) {
      if (this.phase !== 'cued') return;
      const { beat, rate, matched } = this.mixInfo;
      const want = pos + ((this.cur.position() - out) * rate) / this.cur.rate;
      const here = this.cuePosition();
      // This player's beats are already lined up, so move by whole beats from here.
      this.jumpTo(matched ? here + Math.round((want - here) / beat) * beat : want);
    }

    // The delay that puts the cued song at `pos`, if the delay line still holds that part of it.
    delayFor(pos) {
      if (this.jumped?.busy) return null;
      const { rate, inAt } = this.mixInfo;
      const inc = this.idle;
      const lag = inc.lag + (inc.position() - pos) / rate;
      const kept = pos >= inc.from || inc.from <= inAt + 0.01; // before the start there is only silence
      return kept && lag >= 0.05 && lag <= JUMP_DELAY ? lag : null;
    }
    instant(beats) {
      return this.delayFor(this.cuePosition() + beats * this.mixInfo.beat) !== null;
    }

    async jumpTo(pos) {
      const { ctx, cur, idle: inc } = this;
      const { rate, inAt } = this.mixInfo;
      const load = inc.load;
      const lag = this.delayFor(pos);
      const j = (this.jumped = { t: ctx.currentTime, pos, busy: lag === null });
      const alive = () => this.jumped === j && load === inc.load;
      const at = () => j.pos + (ctx.currentTime - j.t) * rate;
      const when = (p) => j.t + (p - j.pos) / rate; // when that part of the song will be heard
      if (lag !== null) {
        inc.glideLag(this.onBeat(lag), when(inAt));
        return this.changed();
      }
      this.changed();
      inc.trim.gain.cancelScheduledValues(0);
      inc.trim.gain.setTargetAtTime(0, ctx.currentTime, 0.003);
      try {
        for (let lead = JUMP_LEAD; ; lead *= 2) {
          const from = Math.max(inAt, at() + lead * rate);
          await inc.seek(from);
          inc.from = from;
          // One reading of a player's position can be a little off, so take the middle one of several.
          const lags = [];
          for (let i = 0; i < 7; i++) {
            await this.sleep(40);
            if (!alive()) return;
            lags.push((inc.position() - at()) / rate);
          }
          const found = lags.sort((a, b) => a - b)[3];
          j.busy = false;
          if (this.phase !== 'cued') return inc.glideLag(0); // the mix ended meanwhile
          if (found > 0.05) {
            inc.glideLag(found, when(from));
            break;
          }
          if (lead > 10) throw new Error('The player is too slow');
          j.busy = true;
        }
        this.changed();
        // Once there is enough of the new part to hear its beat, line it up exactly.
        if (!(await this.until(ctx.currentTime + LISTEN + 0.2, () => alive() && this.phase === 'cued'))) return;
        const exact = this.onBeat(inc.lag);
        if (Math.abs(exact - inc.lag) > 0.003) inc.glideLag(exact, when(inAt));
      } catch (e) {
        if (!alive() || e instanceof Cancelled) return;
        j.busy = false;
        inc.glideLag(inc.lag);
        this.note("Couldn't jump to that part of the song");
        this.changed();
      }
    }

    // Listens to both songs and corrects a delay that is slightly off the beat.
    onBeat(lag) {
      const { matched, period } = this.mixInfo;
      if (!matched) return lag;
      const { cur: out, idle: inc } = this;
      const found = D.align(out.recent(LISTEN, out.lag), inc.recent(LISTEN), period).lag;
      const off = found - lag - Math.round((found - lag) / period) * period;
      // A bigger difference means the beat isn't clear in this part, so leave it as it was.
      return Math.abs(off) < 0.07 ? Math.max(0, lag + off) : lag;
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
        filter: [(p) => Math.cos((Math.max(0, p - 0.5) * 2 * Math.PI) / 2), (p) => Math.sin((Math.min(1, p * 1.6) * Math.PI) / 2)],
        bass: [(p) => Math.min(1, (1 - p) * 3), (p) => Math.min(1, p * 3)],
      };
      const [down, up] = shapes[style] ?? shapes.smooth;
      out.fader.gain.cancelScheduledValues(0);
      inc.fader.gain.cancelScheduledValues(0);
      if (['echo', 'loop', 'brake', 'cut'].includes(style)) return this.scheduleDrop(out, inc, t0, secs, style, period, curve);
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
      if (style === 'filter') {
        // The old song sinks under water while the new one opens up from a thin sound.
        out.dull.frequency.setValueAtTime(12000, t0);
        out.dull.frequency.exponentialRampToValueAtTime(180, t0 + secs * 0.9);
        inc.sweep.frequency.setValueAtTime(1800, t0);
        inc.sweep.frequency.exponentialRampToValueAtTime(20, mid);
      }
    }

    // Styles where the old song stops on a beat half way through, and the new one takes over there.
    scheduleDrop(out, inc, t0, secs, style, period, curve) {
      const drop = t0 + Math.max(1, Math.round(secs / 2 / period)) * period;
      const snap = (param, value, t) => param.setTargetAtTime(value, t, 0.003); // quick, but without a click
      out.fader.gain.setValueAtTime(1, t0);
      snap(out.fader.gain, 0, drop - 0.005);
      if (style === 'echo' || style === 'loop') {
        // The new song is there underneath first, without its bass.
        const top = style === 'echo' ? 0.9 : 0.55;
        inc.fader.gain.setValueCurveAtTime(curve((p) => top * Math.sin((p * Math.PI) / 2)), t0, drop - t0 - 0.02);
        inc.bass.gain.setValueAtTime(-24, t0);
        snap(inc.bass.gain, 0, drop - 0.005);
      } else inc.fader.gain.setValueAtTime(0, t0);
      snap(inc.fader.gain, 1, drop - 0.005);

      if (style === 'echo') {
        let gap = period;
        while (gap > 1.2) gap /= 2;
        out.echo.delayTime.setValueAtTime(gap, t0);
        snap(out.echoIn.gain, 0.8, Math.max(t0, drop - period * 2));
        snap(out.echoIn.gain, 0, drop);
      } else if (style === 'loop') {
        // Replays the same moment in shorter and shorter pieces. Adding a piece's length to the delay plays it again.
        const step = Math.min(period, (drop - t0) / 8);
        const from = drop - step * 8;
        let t = from;
        let lag = out.lag;
        for (const n of [2, 2, 1, 1, 0.5, 0.5, 0.25, 0.25, 0.25, 0.25]) {
          t += n * step;
          lag += n * step;
          if (t < drop - 0.01) out.delay.delayTime.setValueAtTime(Math.min(lag, MAX_DELAY - 0.1), t);
        }
        out.sweep.frequency.setValueAtTime(20, from);
        out.sweep.frequency.exponentialRampToValueAtTime(900, drop);
      } else if (style === 'brake') {
        // A growing delay slows the sound down until it stops, like a hand on a record.
        const stop = Math.min(period * 2, drop - t0);
        out.delay.delayTime.setValueCurveAtTime(curve((p) => Math.min(out.lag + (p * p * stop) / 2, MAX_DELAY - 0.1)), drop - stop, stop);
      }
    }

    // The next song is cued but nobody moved the crossfader and this song is ending: move it for them.
    rescue() {
      return this.glide(RESCUE);
    }

    // Moves the crossfader the rest of the way by itself, until someone takes hold of it.
    async glide(secs) {
      const token = (this.gliding = {});
      const from = this.fade;
      const to = 1 - this.live;
      const steps = Math.round(secs * 10);
      for (let i = 1; i <= steps && this.phase === 'cued' && this.gliding === token; i++) {
        this.setFader(from + ((to - from) * i) / steps, false);
        await this.sleep(100);
      }
      if (this.gliding === token) this.gliding = null;
    }

    // Moving the crossfader by hand. Returns false if the next song is not ready for it.
    setFader(x, byHand = true) {
      if (byHand) this.gliding = null;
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
      this.begun(this.cur.id);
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

  Engine.STYLES = STYLES;
  globalThis.MixEngine = Engine;
})();
