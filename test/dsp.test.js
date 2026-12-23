const test = require('node:test');
const assert = require('node:assert');
const D = require('../extension/dsp.js');

// Drum loop with a chord underneath. `offset` is where the first kick falls, in seconds.
function song({ bpm, secs = 32, offset = 0, notes = [] }) {
  const x = new Float32Array(secs * D.FS);
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const hit = (t, dur, fn) => {
    const s = Math.round(t * D.FS);
    for (let i = 0; i < dur * D.FS; i++) if (s + i >= 0 && s + i < x.length) x[s + i] += fn(i / D.FS);
  };
  const p = 60 / bpm;
  for (let b = 0, t = offset; t < secs; b++, t = offset + b * p) {
    hit(t, 0.2, (u) => 0.7 * Math.exp(-u * 18) * Math.sin(2 * Math.PI * 55 * u));
    if (b % 2) hit(t, 0.12, (u) => 0.35 * Math.exp(-u * 30) * noise());
    hit(t + p / 2, 0.04, (u) => 0.12 * Math.exp(-u * 90) * noise());
  }
  for (const m of notes) {
    const f = 440 * 2 ** ((m - 69) / 12);
    for (let i = 0; i < x.length; i++) x[i] += 0.05 * Math.sin((2 * Math.PI * f * i) / D.FS);
  }
  return x;
}

for (const bpm of [84, 98.4, 120, 128, 140.2, 174]) {
  test(`tempo ${bpm}`, () => {
    const r = D.tempo(D.envelope(song({ bpm })));
    const err = Math.min(...[1, 2, 0.5].map((m) => Math.abs((r.bpm * m) / bpm - 1)));
    assert.ok(err < 0.002, `got ${r.bpm}`);
    assert.ok(r.conf > 0.3);
  });
}

test('silence has no tempo', () => assert.equal(D.tempo(D.envelope(new Float32Array(D.FS * 5))).conf, 0));

// Chord progressions over the drum loop, moved through all 12 keys.
test('key', () => {
  const major = [[36, 60, 64, 67], [41, 60, 65, 69], [43, 59, 62, 67], [36, 60, 64, 67]];
  const minor = [[33, 57, 60, 64], [38, 57, 62, 65], [40, 56, 59, 64], [33, 57, 60, 64]];
  const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const detect = (chords, up) => {
    const x = song({ bpm: 120, secs: 24 });
    const len = D.FS * 2;
    for (let i = 0; i < x.length; i++) {
      for (const m of chords[Math.floor(i / len) % 4]) {
        for (let h = 1; h <= 4; h++) {
          x[i] += (0.08 / h) * Math.sin((2 * Math.PI * 440 * 2 ** ((m + up - 69) / 12) * h * i) / D.FS);
        }
      }
    }
    return D.key(x).name;
  };
  for (let t = 0; t < 12; t++) {
    assert.equal(detect(major, t), names[t]);
    assert.equal(detect(minor, t), names[(t + 9) % 12] + 'm');
  }
});

for (const shift of [0.05, 0.137, 0.31, 0.44]) {
  test(`align finds a ${shift}s offset`, () => {
    const period = 60 / 126;
    const a = song({ bpm: 126, secs: 7, offset: 0.2 + shift });
    const b = song({ bpm: 126, secs: 7, offset: 0.2, notes: [60, 64] });
    const { lag } = D.align(a, b, period);
    const err = ((lag - shift) % period + period * 1.5) % period - period / 2;
    assert.ok(Math.abs(err) < 0.008, `off by ${(err * 1000).toFixed(1)} ms`);
  });
}

test('match treats half time as compatible', () => {
  const m = D.match({ bpm: 70, conf: 1, camelot: '8A' }, { bpm: 141, conf: 1, camelot: '8A' });
  assert.ok(m.tempoOk && Math.abs(m.rate - 140 / 141) < 1e-9);
  assert.ok(!D.match({ bpm: 100, conf: 1 }, { bpm: 125, conf: 1 }).tempoOk);
});

test('working in steps gives the same answers', async () => {
  const x = song({ bpm: 124 });
  let pauses = 0;
  const slowly = (steps) => D.inSteps(steps, async () => pauses++);
  assert.deepEqual(await slowly(D.tempoSteps(await slowly(D.envelopeSteps(x)))), D.tempo(D.envelope(x)));
  assert.deepEqual(await slowly(D.keySteps(x)), D.key(x));
  assert.ok(pauses > 5);
});
