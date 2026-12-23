// The shape of a song, for drawing: how loud its bass and the rest are, 100 times a second.
// Pure functions and data, no browser APIs.
(() => {
  const FS = 12000; // audio comes in at this rate, as in dsp.js
  const PER_SEC = 100;
  const STEP = FS / PER_SEC;
  const REACH = 0.45; // seconds that two readings of the same moment may be apart

  // The loudest point of the bass and of everything above it, in each hundredth of a second.
  function shape(x) {
    const n = Math.floor(x.length / STEP);
    const low = new Uint8Array(n);
    const high = new Uint8Array(n);
    const a = 1 - Math.exp((-2 * Math.PI * 160) / FS);
    let l1 = 0;
    let l2 = 0;
    for (let i = 0; i < n; i++) {
      let lo = 0;
      let hi = 0;
      for (let k = i * STEP; k < (i + 1) * STEP; k++) {
        l1 += a * (x[k] - l1);
        l2 += a * (l1 - l2);
        lo = Math.max(lo, Math.abs(l2));
        hi = Math.max(hi, Math.abs(x[k] - l2));
      }
      low[i] = Math.min(255, Math.round(lo * 255));
      high[i] = Math.min(255, Math.round(hi * 255));
    }
    return { low, high };
  }

  // Where the sound gets louder: the hits.
  const hit = ({ low, high }, i) => Math.max(0, low[i] - low[i - 1]) * 2 + Math.max(0, high[i] - high[i - 1]);

  class Wave {
    constructor(dur) {
      this.dur = dur;
      const n = Math.max(1, Math.ceil(dur * PER_SEC));
      this.low = new Uint8Array(n);
      this.high = new Uint8Array(n);
      this.peak = 1; // the loudest point so far, for drawing
      this.have = new Uint8Array(n); // 1: known. 2: could not be read ahead of time
      this.rev = 0; // goes up whenever something is filled in
      this.cuts = new Map(); // what parts() has already worked out
    }

    // The first second from `from` that isn't known, or null if everything up to `to` is.
    gap(from, to) {
      const end = Math.min(this.have.length, Math.floor(to * PER_SEC));
      for (let i = Math.max(0, Math.floor(from * PER_SEC)); i < end; i++) if (!this.have[i]) return i / PER_SEC;
      return null;
    }
    skip(from, to) {
      const end = Math.min(this.have.length, Math.ceil(to * PER_SEC));
      for (let i = Math.max(0, Math.floor(from * PER_SEC)); i < end; i++) this.have[i] ||= 2;
    }

    // Fills in what isn't known yet. `part` starts at second `at` and was heard at `rate` times normal speed.
    put(part, at, rate = 1) {
      const base = at * PER_SEC;
      const end = part.low.length - 1;
      const first = Math.max(0, Math.round(base));
      const last = Math.min(this.have.length - 1, Math.round(base + end * rate));
      for (let i = first; i <= last; i++) {
        if (this.have[i] === 1) continue;
        const k = Math.min(end, Math.max(0, Math.round((i - base) / rate)));
        this.low[i] = part.low[k];
        this.high[i] = part.high[k];
        this.have[i] = 1;
        this.peak = Math.max(this.peak, part.low[k], part.high[k]);
      }
      this.rev++;
      this.cuts.clear();
    }

    // How tall to draw `n` points of `part` (low or high) as one bar. A few points are as tall as the loudest of them.
    // Over a longer time nearly every bar has a loud one, so the more there are, the more it is how loud they are together.
    bar(part, from, n) {
      let top = 0;
      let sum = 0;
      for (let i = from; i < from + n; i++) {
        const v = part[i] ?? 0;
        if (v > top) top = v;
        sum += v * v;
      }
      if (n <= 8) return top;
      const all = Math.min(top, 1.5 * Math.sqrt(sum / n));
      return n >= 32 ? all : (top + all) / 2;
    }

    // How loud the song is in each of `n` equal parts, from 0 to 1.
    parts(n) {
      let v = this.cuts.get(n);
      if (v) return v;
      const at = (i) => Math.floor((i * this.low.length) / n);
      v = Array.from({ length: n }, (_, i) => {
        let sum = 0;
        for (let k = at(i); k < at(i + 1); k++) sum += Math.max(this.low[k], this.high[k]) ** 2;
        return Math.min(1, (1.5 * Math.sqrt(sum / (at(i + 1) - at(i) || 1))) / this.peak);
      });
      this.cuts.set(n, v);
      return v;
    }

    // How far `part` really is from where it was thought to start, by comparing the hits. Null if that isn't clear.
    locate(part, at, rate = 1, reach = REACH) {
      const n = part.low.length;
      const most = Math.round(reach * PER_SEC);
      const base = at * PER_SEC;
      // This waveform's hits around there. Unknown places count as nothing.
      const from = Math.floor(base) - most - 2;
      const own = new Float64Array(Math.ceil(n * rate) + most * 2 + 6);
      let known = 0;
      for (let j = 0; j < own.length; j++) {
        const i = from + j;
        if (i < 1 || this.have[i] !== 1 || this.have[i - 1] !== 1) continue;
        own[j] = hit(this, i);
        known++;
      }
      if (known < 2.5 * PER_SEC + most * 2) return null;
      const score = new Float64Array(most * 2 + 1);
      let best = 0;
      for (let d = -most; d <= most; d++) {
        let s = 0;
        let x = 0;
        let y = 0;
        for (let k = 1; k < n; k++) {
          const p = base + d + k * rate - from;
          const j = Math.floor(p);
          if (from + j < 1 || this.have[from + j] !== 1) continue;
          const mine = own[j] + (own[j + 1] - own[j]) * (p - j);
          const its = hit(part, k);
          s += mine * its;
          x += mine * mine;
          y += its * its;
        }
        // Music repeats itself, so of two equally good places take the nearer one.
        score[d + most] = (s / Math.sqrt(x * y || 1)) * (1 - (0.1 * Math.abs(d)) / most);
        if (score[d + most] > score[best]) best = d + most;
      }
      if (score[best] < 0.35) return null;
      const [l, c, r] = [score[best - 1] ?? 0, score[best], score[best + 1] ?? 0];
      const curve = l - 2 * c + r;
      return (best - most + (curve < 0 ? (0.5 * (l - r)) / curve : 0)) / PER_SEC;
    }

    // Adds a longer stretch, lined up with what is already known where the two overlap.
    join(part, at) {
      const off = this.locate(part, at) ?? 0;
      this.put(part, at + off);
      return off;
    }

    // A beat near second `at`, given the seconds between beats. Null if too little is known.
    beat(at, period) {
      const from = Math.max(1, Math.round((at - 4) * PER_SEC));
      const to = Math.min(this.have.length, Math.round((at + 8) * PER_SEC));
      const w = (2 * Math.PI) / (period * PER_SEC);
      let c = 0;
      let s = 0;
      let known = 0;
      for (let i = from; i < to; i++) {
        if (this.have[i] !== 1 || this.have[i - 1] !== 1) continue;
        const v = hit(this, i);
        c += v * Math.cos(w * i);
        s += v * Math.sin(w * i);
        known++;
      }
      return known < 3 * PER_SEC ? null : Math.atan2(s, c) / w / PER_SEC;
    }
  }

  const api = { PER_SEC, shape, Wave };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.MixWave = api;
})();
