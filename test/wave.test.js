const test = require('node:test');
const assert = require('node:assert');
const { shape, Wave } = require('../extension/wave.js');
const FS = 12000;

// A song with a kick on every beat and a tune that never repeats exactly.
function song(secs, bpm = 124, start = 0.3) {
  const x = new Float32Array(secs * FS);
  let r = 11;
  const random = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const add = (t, len, f) => { for (let i = 0, a = Math.round(t * FS); i < len * FS && a + i < x.length; i++) x[a + i] += f(i / FS); };
  for (let t = start; t < secs; t += 60 / bpm) {
    add(t, 0.2, (u) => 0.5 * Math.exp(-u * 18) * Math.sin(2 * Math.PI * 55 * u));
    if (random() > 0.4) { const loud = 0.1 + random() * 0.2; const f = 300 + random() * 900; add(t + (60 / bpm / 4) * Math.floor(random() * 4), 0.1, (u) => loud * Math.exp(-u * 30) * Math.sin(2 * Math.PI * f * u)); }
  }
  return x;
}
const cut = (x, from, to) => x.slice(Math.round(from * FS), Math.round(to * FS));

test('bass and the rest are told apart', () => {
  const tone = (f) => Float32Array.from({ length: FS }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / FS));
  const bass = shape(tone(50)), treble = shape(tone(2000));
  assert.ok(bass.low[50] > 90 && bass.low[50] > bass.high[50] * 1.4);
  assert.ok(treble.high[50] > 110 && treble.low[50] < 10);
});

test('parts read at slightly wrong places are joined up exactly', () => {
  const x = song(60);
  const w = new Wave(60);
  w.join(shape(cut(x, 0, 25)), 0);
  for (const wrong of [0.21, -0.3]) assert.ok(Math.abs(w.locate(shape(cut(x, 10, 16)), 10 + wrong) + wrong) < 0.006);
  assert.ok(Math.abs(w.join(shape(cut(x, 21, 45)), 21.24) + 0.24) < 0.006);
  assert.equal(w.gap(0, 44), null);
  assert.ok(Math.abs(w.gap(0, 60) - 45) < 0.05);
});

test('a song playing faster is still found', () => {
  const x = song(40);
  const w = new Wave(40);
  w.put(shape(x), 0);
  const rate = 1.06;
  const heard = Float32Array.from({ length: 6 * FS }, (_, i) => x[Math.round(12 * FS + i * rate)]);
  assert.ok(Math.abs(w.locate(shape(heard), 12.15, rate) + 0.15) < 0.008);
});

test('unclear or unknown places give no answer', () => {
  const w = new Wave(40);
  assert.equal(w.locate(shape(song(6)), 5), null);
  w.put(shape(new Float32Array(40 * FS)), 0);
  assert.equal(w.locate(shape(song(6)), 5), null);
  assert.equal(new Wave(40).beat(10, 0.5), null);
});

test('beats are found', () => {
  const w = new Wave(60);
  w.put(shape(song(60, 124, 0.3)), 0);
  const p = 60 / 124;
  const off = (w.beat(30, p) - 0.3) / p;
  assert.ok(Math.abs(off - Math.round(off)) * p < 0.02);
});

test('gaps that cannot be read are not asked for again', () => {
  const w = new Wave(30);
  w.skip(0, 1.5);
  assert.equal(w.gap(0, 30), 1.5);
  w.put(shape(song(3)), 0);
  assert.equal(w.have[50], 1);
});

test('pieces put one after another leave no holes', () => {
  const w = new Wave(60);
  let at = 0.013;
  for (const n of [831, 836, 803, 817, 999]) {
    w.put(shape(new Float32Array(n * 120)), at);
    at += n / 100;
  }
  assert.ok(w.gap(0.1, 60) > at - 0.03);
});

test('a whole song is summed up in parts, and again when more of it is read', () => {
  const w = new Wave(60);
  const loud = w.rev;
  w.put(shape(cut(song(60), 0, 30)), 0);
  assert.ok(w.rev > loud);
  const half = w.parts(20);
  assert.equal(half.length, 20);
  assert.ok(half.every((v) => v >= 0 && v <= 1));
  assert.ok(half.slice(1, 9).every((v) => v > 0.1) && half.slice(11).every((v) => v === 0));
  assert.equal(w.parts(20), half); // not worked out twice
  w.put(shape(cut(song(60), 30, 60)), 30);
  assert.ok(w.parts(20).slice(11, 19).every((v) => v > 0.1));
});

test('zoomed in a bar is as tall as its loudest point, zoomed out as loud as all of them together', () => {
  const w = new Wave(1);
  w.low[40] = 200;
  assert.equal(w.bar(w.low, 40, 1), 200);
  assert.equal(w.bar(w.low, 36, 8), 200);
  const far = w.bar(w.low, 32, 32);
  assert.ok(far > 40 && far < 70, `one hit in 32 points: ${far}`);
  const half = w.bar(w.low, 32, 16);
  assert.ok(half > far && half < 200, `between the two: ${half}`);
  w.low.fill(90);
  for (const n of [1, 8, 16, 32, 64]) assert.equal(w.bar(w.low, 0, n), 90, 'an even sound is as tall at every step');
  assert.ok(w.bar(w.low, 90, 32) < 90, 'past the end there is nothing');
});
