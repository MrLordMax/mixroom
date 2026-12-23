// Checks the room server's rules. Usage: node check.js [address]   (default: a local copy started with "npx wrangler dev --port 8799")
const assert = require('node:assert');
const URL = process.argv[2] ?? 'ws://127.0.0.1:8799';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
const token = () => crypto.randomUUID();

function line(path, { origin = 'https://music.youtube.com', mute = false } = {}) {
  const ws = new WebSocket(`${URL}/v1/${path}`, { headers: { origin } });
  const l = { ws, got: [], closed: null, send: (t) => ws.send(t), close: (c) => ws.close(c) };
  ws.onmessage = ({ data }) => (data === '?' && !mute ? ws.send('!') : l.got.push(data));
  ws.onclose = (e) => (l.closed = e.code);
  l.next = async (what = 'a message') => {
    for (let i = 0; i < 100 && !l.got.length && l.closed === null; i++) await sleep(50);
    if (!l.got.length) throw new Error(`waited for ${what}, closed: ${l.closed}`);
    return l.got.shift();
  };
  l.end = async () => {
    for (let i = 0; i < 320 && l.closed === null; i++) await sleep(50);
    return l.closed;
  };
  return l;
}

const TESTS = {
  async 'messages reach the right people only'() {
    const c = code();
    const h = line(`${c}?host=${token()}`);
    assert.equal(await h.next(), 'ok ');
    const [a, b] = [line(c), line(c)];
    await a.next(); await b.next();
    const ids = [(await h.next()).slice(1), (await h.next()).slice(1)];
    a.send('from a\nsecond line');
    const [id, ...rest] = (await h.next()).split('\n');
    assert.deepEqual(rest, ['from a', 'second line']);
    const other = ids.find((x) => x !== id);
    h.send(`${id}\nonly a`); h.send(`${id},${other}\nboth\n2`);
    assert.equal(await a.next(), 'only a'); assert.equal(await a.next(), 'both\n2'); assert.equal(await b.next(), 'both\n2');
    b.close(); assert.equal(await h.next(), `-${other}`);
    h.send(`-${id}`); assert.equal(await a.end(), 4000);
    h.close(4010);
  },
  async 'no host, a wrong code or another website is refused'() {
    assert.equal(await line(code()).end(), 4004);
    assert.equal(await line('abc').end(), 1006);
    assert.equal(await line(code(), { origin: 'https://example.com' }).end(), 1006);
  },
  async 'a room keeps its host, unless they stop answering'() {
    const c = code();
    const h = line(`${c}?host=${token()}`); await h.next();
    assert.equal(await line(`${c}?host=${token()}`).end(), 4001);
    h.close(4010); await h.end();
    const quiet = line(`${c}?host=${token()}`, { mute: true }); await quiet.next();
    const g = line(c); await g.next();
    const n = line(`${c}?host=${token()}`); assert.equal(await n.next(), 'ok ');
    assert.equal(await quiet.end(), 4001); assert.equal(await g.end(), 4000);
    n.close(4010);
  },
  async 'guests stay when the host drops and comes back'() {
    const c = code(), t = token();
    const h = line(`${c}?host=${t}`); await h.next();
    const g = line(c); await g.next(); const id = (await h.next()).slice(1);
    const again = line(`${c}?host=${t}`); assert.equal(await again.next(), `ok ${id}`);
    again.send(`${id}\nstill here`); assert.equal(await g.next(), 'still here');
    g.send('hello'); assert.equal(await again.next(), `${id}\nhello`);
    again.close(4010); assert.equal(await g.end(), 4000);
  },
  async 'two people claiming at once: one host'() {
    const c = code();
    const two = [line(`${c}?host=${token()}`), line(`${c}?host=${token()}`)];
    await sleep(1500);
    assert.equal(two.filter((l) => l.closed === 4001).length, 1);
    assert.equal(two.filter((l) => l.got[0] === 'ok ').length, 1);
    two.forEach((l) => l.close(4010));
  },
  async 'flooding is cut off, normal use is not'() {
    const c = code();
    const h = line(`${c}?host=${token()}`); await h.next();
    const [bad, good] = [line(c), line(c)]; await bad.next(); await good.next();
    for (let i = 0; i < 400; i++) bad.send('x');
    for (let i = 0; i < 100; i++) { good.send('y'); await sleep(20); }
    assert.equal(await bad.end(), 1008); assert.equal(good.closed, null);
    h.close(4010);
  },
  async 'a long playlist message fits, a huge one does not'() {
    const c = code();
    const h = line(`${c}?host=${token()}`); await h.next();
    const g = line(c); await g.next(); await h.next();
    g.send('z'.repeat(800_000)); assert.equal((await h.next()).length, 800_009);
    g.send('z'.repeat(1_000_001)); assert.equal(await g.end(), 1009);
    h.close(4010);
  },
};
(async () => {
  const results = await Promise.all(Object.entries(TESTS).map(([name, run]) => run().then(() => [name], (e) => [name, e])));
  for (const [name, e] of results) console.log(e ? `FAIL  ${name}: ${e.message.split('\n').slice(0, 6).join(' ')}` : `pass  ${name}`);
  process.exit(results.some(([, e]) => e) ? 1 : 0);
})();
