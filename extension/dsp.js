// Audio analysis: tempo, key, loud region and beat alignment. Pure functions, no browser APIs.
(() => {
  const FS = 12000; // every function here expects mono audio at this rate
  const HOP = 64;
  const WIN = 512;
  const ENV_RATE = FS / HOP;

  // The long jobs below are written in steps, with a `yield` every few milliseconds of work.
  // inOneGo() does all the steps at once. inSteps() pauses now and then, so the page doesn't freeze.
  const inOneGo = (job) => (...args) => {
    const steps = job(...args);
    for (;;) {
      const { done, value } = steps.next();
      if (done) return value;
    }
  };
  async function inSteps(steps, pause) {
    let t = Date.now();
    for (;;) {
      const { done, value } = steps.next();
      if (done) return value;
      if (Date.now() - t < 10) continue;
      await pause();
      t = Date.now();
    }
  }

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const half = len >> 1;
      const wr = new Float64Array(half);
      const wi = new Float64Array(half);
      for (let k = 0; k < half; k++) {
        wr[k] = Math.cos(ang * k);
        wi[k] = Math.sin(ang * k);
      }
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < half; k++) {
          const a = i + k;
          const b = a + half;
          const xr = re[b] * wr[k] - im[b] * wi[k];
          const xi = re[b] * wi[k] + im[b] * wr[k];
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }

  const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

  // Onset strength: how much new energy appears at each hop, with the local average removed.
  function* envelopeSteps(x) {
    const n = Math.max(0, Math.floor((x.length - WIN) / HOP) + 1);
    const w = hann(WIN);
    const bins = WIN / 2;
    let prev = new Float64Array(bins);
    const flux = new Float64Array(n);
    for (let f = 0; f < n; f++) {
      const re = new Float64Array(WIN);
      const im = new Float64Array(WIN);
      for (let i = 0; i < WIN; i++) re[i] = x[f * HOP + i] * w[i];
      fft(re, im);
      const mag = new Float64Array(bins);
      let s = 0;
      for (let b = 1; b < bins; b++) {
        mag[b] = Math.log1p(20 * Math.hypot(re[b], im[b]));
        const d = mag[b] - prev[b];
        // Kick and bass bins count extra: they carry the beat people hear clash.
        if (d > 0) s += d * (b < 8 ? 4 : 1);
      }
      flux[f] = f ? s : 0;
      prev = mag;
      if (f % 32 === 31) yield;
    }
    return liftPeaks(flux);
  }

  // Removes the local average, leaving only the hits.
  function liftPeaks(flux) {
    const n = flux.length;
    const half = Math.round(ENV_RATE * 0.4);
    const cum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + flux[i];
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - half);
      const b = Math.min(n, i + half);
      out[i] = Math.max(0, flux[i] - (cum[b] - cum[a]) / (b - a));
    }
    return out;
  }

  // Separate hits for kick, mid (snare, chords) and treble (hi-hats). Uses real loudness, not log,
  // so a loud kick on the beat outweighs quieter bass or hats between beats.
  const BANDS = [
    { lo: 1, hi: 5, weight: 0.55 },
    { lo: 9, hi: 100, weight: 0.35 },
    { lo: 110, hi: 256, weight: 0.1 },
  ];
  function bandHits(x) {
    const n = Math.max(0, Math.floor((x.length - WIN) / HOP) + 1);
    const w = hann(WIN);
    const flux = BANDS.map(() => new Float64Array(n));
    let prev = new Float64Array(WIN / 2);
    for (let f = 0; f < n; f++) {
      const re = new Float64Array(WIN);
      const im = new Float64Array(WIN);
      for (let i = 0; i < WIN; i++) re[i] = x[f * HOP + i] * w[i];
      fft(re, im);
      const mag = new Float64Array(WIN / 2);
      for (let b = 1; b < WIN / 2; b++) mag[b] = Math.hypot(re[b], im[b]);
      if (f) {
        BANDS.forEach(({ lo, hi }, k) => {
          for (let b = lo; b < hi; b++) flux[k][f] += Math.max(0, mag[b] - prev[b]);
        });
      }
      prev = mag;
    }
    return flux.map(liftPeaks);
  }

  function* tempoSteps(env) {
    const n = env.length;
    let mean = 0;
    for (const v of env) mean += v / n;
    const e = env.map((v) => v - mean);
    let e0 = 0;
    for (const v of e) e0 += v * v;
    if (!(e0 > 0)) return { bpm: 0, conf: 0 };
    const maxLag = Math.min(n - 1, Math.ceil(ENV_RATE * 4.2));
    const ac = new Float64Array(maxLag + 2);
    for (let l = 1; l <= maxLag; l++) {
      let s = 0;
      for (let i = l; i < n; i++) s += e[i] * e[i - l];
      ac[l] = (s / (n - l)) * (n / e0);
      if (l % 64 === 0) yield;
    }
    // Allow a couple of hops of slack, so slightly uneven beats still register.
    const at = (lag) => {
      const c = Math.round(lag);
      let m = -1;
      for (let k = c - 1; k <= c + 1; k++) if (k > 0 && k <= maxLag) m = Math.max(m, ac[k]);
      return m;
    };
    let best = { s: -Infinity, bpm: 0, raw: 0 };
    for (let bpm = 65; bpm <= 185; bpm += 0.5) {
      const p = (60 / bpm) * ENV_RATE;
      let s = 0;
      for (let k = 1; k <= 4; k++) s += at(p * k) / 4;
      const prior = Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.75) ** 2);
      if (s * prior > best.s) best = { s: s * prior, bpm, raw: s };
    }
    // Refine using the whole excerpt: the right tempo keeps every beat in phase.
    const power = (bpm) => {
      let total = 0;
      for (let h = 1; h <= 4; h++) {
        const w = (2 * Math.PI * h * bpm) / 60 / ENV_RATE;
        let c = 0;
        let s = 0;
        for (let i = 0; i < n; i++) {
          const g = e[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
          c += g * Math.cos(w * i);
          s += g * Math.sin(w * i);
        }
        total += Math.hypot(c, s);
      }
      return total;
    };
    let fine = { p: -1, bpm: best.bpm };
    for (let bpm = best.bpm * 0.985; bpm <= best.bpm * 1.015; bpm += 0.04) {
      const p = power(bpm);
      if (p > fine.p) fine = { p, bpm };
      yield;
    }
    return { bpm: fine.bpm, conf: Math.max(0, Math.min(1, best.raw * 2.5)) };
  }

  const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const CAM_MAJ = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
  const CAM_MIN = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];

  function* keySteps(x) {
    const N = 8192;
    const w = hann(N);
    const chroma = new Float64Array(12);
    for (let o = 0; o + N <= x.length; o += N / 2) {
      const re = new Float64Array(N);
      const im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = x[o + i] * w[i];
      fft(re, im);
      const c = new Float64Array(12);
      let sum = 0;
      for (let b = Math.ceil((65 * N) / FS); b < (2000 * N) / FS; b++) {
        const m = Math.hypot(re[b], im[b]);
        // Keep spectral peaks only, so drums do not smear the notes.
        if (m < Math.hypot(re[b - 1], im[b - 1]) || m < Math.hypot(re[b + 1], im[b + 1])) continue;
        const midi = 69 + 12 * Math.log2((b * FS) / N / 440);
        const near = Math.round(midi);
        const v = Math.sqrt(m) * (1 - Math.abs(midi - near));
        c[((near % 12) + 12) % 12] += v;
        sum += v;
      }
      if (sum) for (let i = 0; i < 12; i++) chroma[i] += c[i] / sum;
      yield;
    }
    const corr = (prof, root) => {
      const pm = prof.reduce((a, b) => a + b) / 12;
      const cm = chroma.reduce((a, b) => a + b) / 12;
      let a = 0;
      let p2 = 0;
      let c2 = 0;
      for (let i = 0; i < 12; i++) {
        const p = prof[i] - pm;
        const c = chroma[(i + root) % 12] - cm;
        a += p * c;
        p2 += p * p;
        c2 += c * c;
      }
      return a / Math.sqrt(p2 * c2 || 1);
    };
    let best = { r: -2 };
    for (let i = 0; i < 12; i++) {
      const M = corr(MAJ, i);
      const m = corr(MIN, i);
      if (M > best.r) best = { r: M, name: NAMES[i], camelot: CAM_MAJ[i] + 'B' };
      if (m > best.r) best = { r: m, name: NAMES[i] + 'm', camelot: CAM_MIN[i] + 'A' };
    }
    return best;
  }

  function rms(x, a = 0, b = x.length) {
    let s = 0;
    for (let i = a; i < b; i++) s += x[i] * x[i];
    return Math.sqrt(s / Math.max(1, b - a));
  }

  // Seconds from the start of x to its first and last loud moments (null if it is all quiet).
  function loudRegion(x, threshold) {
    const step = FS / 4;
    let first = null;
    let last = null;
    for (let i = 0; i + step <= x.length; i += step) {
      if (rms(x, i, i + step) > threshold) {
        if (first === null) first = i / FS;
        last = (i + step) / FS;
      }
    }
    return { first, last };
  }

  // How far to delay `inc` so its beats land on those of `out`.
  // Both are recordings of the same moment. Result is in seconds, from 0 up to four beats.
  function align(out, inc, period) {
    const A = bandHits(out);
    const B = bandHits(inc);
    const n = Math.min(A[0].length, B[0].length);
    const bar = period * 4 * ENV_RATE;
    const maxLag = Math.min(Math.ceil(bar), n >> 1);
    const score = new Float64Array(maxLag + 2);
    let best = 1;
    for (let l = 0; l <= maxLag + 1; l++) {
      BANDS.forEach(({ weight }, k) => {
        const [a, b] = [A[k], B[k]];
        let s = 0;
        let x = 0;
        let y = 0;
        for (let i = l; i < n; i++) {
          s += a[i] * b[i - l];
          x += a[i] * a[i];
          y += b[i - l] * b[i - l];
        }
        score[l] += (weight * s) / Math.sqrt(x * y || 1);
      });
      if (l && l <= maxLag && score[l] > score[best]) best = l;
    }
    const [l, c, r] = [score[best - 1], score[best], score[best + 1]];
    const curve = l - 2 * c + r;
    const lag = best + (curve < 0 ? (0.5 * (l - r)) / curve : 0);
    return { lag: lag / ENV_RATE, strength: c };
  }

  // Seconds from the start of x to its first beat, given the beat period.
  function beatPhase(x, period) {
    const e = envelope(x);
    let c = 0;
    let s = 0;
    const w = (2 * Math.PI) / (period * ENV_RATE);
    for (let i = 0; i < e.length; i++) {
      c += e[i] * Math.cos(w * i);
      s += e[i] * Math.sin(w * i);
    }
    const frames = ((Math.atan2(s, c) / w) % (period * ENV_RATE) + period * ENV_RATE) % (period * ENV_RATE);
    return (frames + WIN / 2 / HOP) / ENV_RATE;
  }

  // Speed that makes `inc` match `out`, treating half and double time as the same tempo.
  function matchRate(outBpm, incBpm) {
    let best = 1;
    let dev = Infinity;
    for (const m of [1, 2, 0.5]) {
      const r = (outBpm * m) / incBpm;
      if (Math.abs(Math.log2(r)) < dev) {
        dev = Math.abs(Math.log2(r));
        best = r;
      }
    }
    return best;
  }

  function keyScore(a, b) {
    if (!a || !b) return 0.4;
    const [na, la, nb, lb] = [parseInt(a), a.slice(-1), parseInt(b), b.slice(-1)];
    const d = Math.min((na - nb + 12) % 12, (nb - na + 12) % 12);
    if (la === lb) return [1, 0.85, 0.5][d] ?? 0.15;
    return d === 0 ? 0.8 : d === 1 ? 0.45 : 0.1;
  }

  const MAX_STRETCH = 0.08;
  const MIN_CONF = 0.3; // below this the song has no clear beat to match

  function match(cur, cand) {
    if (!cur?.bpm || !cand?.bpm) return { score: 0, rate: 1, tempoOk: false };
    const rate = matchRate(cur.bpm, cand.bpm);
    const off = Math.abs(rate - 1);
    const tempoOk = off <= MAX_STRETCH && cur.conf >= MIN_CONF && cand.conf >= MIN_CONF;
    const score = 0.65 * Math.max(0, 1 - off / (MAX_STRETCH * 1.5)) + 0.35 * keyScore(cur.camelot, cand.camelot);
    return { score, rate: tempoOk ? rate : 1, tempoOk };
  }

  const envelope = inOneGo(envelopeSteps);
  const tempo = inOneGo(tempoSteps);
  const key = inOneGo(keySteps);

  const api = { FS, envelope, tempo, key, envelopeSteps, tempoSteps, keySteps, inSteps, rms, loudRegion, align, beatPhase, matchRate, keyScore, match };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.MixDSP = api;
})();
