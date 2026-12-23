// The moving parts of the download page. look.js is a copy of the extension's own file: it draws the records, lights, clock and metal,
// so the mixer here looks like the real panel. Nothing here plays any sound.
(() => {
  const Look = globalThis.MixLook;
  const $ = (q, from = document) => from.querySelector(q);
  document.documentElement.style.setProperty('--metal', Look.metal());

  function h(tag, className = '', ...kids) {
    const el = document.createElement(tag);
    el.className = className;
    el.append(...kids);
    return el;
  }

  // ---- the newest version ----

  fetch('version.json', { cache: 'no-cache' }).then((r) => r.json()).then(({ version }) => {
    $('[data-version]').textContent = `Version ${version}`;
    $('[data-newest]').textContent = `The newest is ${version}.`;
    $('[data-out]').textContent = `Version ${version} is out.`;
    for (const el of document.querySelectorAll('[data-version], [data-newest]')) el.hidden = false;
  }).catch(() => {});

  // ---- addresses to copy ----

  const COPY = 'M8 8h11v11H8ZM16 8V5H5v11h3';
  const DONE = 'M5 12.5l4.5 4.5L19 7.5';
  const picture = (d) => {
    const NS = 'http://www.w3.org/2000/svg';
    const el = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) el.setAttribute(k, v);
    el.append(document.createElementNS(NS, 'path'));
    el.firstChild.setAttribute('d', d);
    return el;
  };
  const said = h('div', 'unseen');
  said.setAttribute('role', 'status');
  document.body.append(said);
  for (const b of document.querySelectorAll('[data-copy]')) {
    const text = b.dataset.copy;
    b.title = 'Copy';
    b.append(picture(COPY));
    let timer;
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        return getSelection().selectAllChildren(b); // ready for Ctrl+C
      }
      b.lastChild.replaceWith(picture(DONE));
      b.classList.add('done');
      said.textContent = `Copied ${text}`;
      clearTimeout(timer);
      timer = setTimeout(() => {
        b.lastChild.replaceWith(picture(COPY));
        b.classList.remove('done');
      }, 2000);
    });
  }

  // ---- the record behind the panel ----

  function press() {
    const c = $('.record canvas');
    const px = Math.round(c.clientWidth * (devicePixelRatio || 1));
    if (!px || c.width === px) return;
    c.width = c.height = px;
    const g = c.getContext('2d');
    const mid = px / 2;
    // Between songs there is a smooth, darker band.
    const songs = [0.14, 0.31, 0.46, 0.66, 0.83];
    for (let r = mid * 0.985; r > mid * 0.4; r -= 1) {
      const at = 1 - (r / mid - 0.4) / 0.585;
      const quiet = at < 0.02 || at > 0.965 || songs.some((s) => Math.abs(s - at) < 0.007);
      for (let k = 0; k < 6; k++) {
        const a = r * 2.4 + k * 1.0472;
        g.strokeStyle = `rgb(255 255 255 / ${quiet ? 0.015 : 0.05 + 0.05 * Math.sin(r * 0.31) ** 2 + ((Math.round(r) * 7 + k * 13) % 11) * 0.006})`;
        g.lineWidth = 0.8;
        g.beginPath();
        g.arc(mid, mid, r, a, a + 1.06);
        g.stroke();
      }
    }
  }
  press();
  addEventListener('resize', press);

  // ---- the mixer that runs by itself ----

  const cover = (stops, body) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="70 0 180 180" width="180" height="180"><linearGradient id="g" x2="0" y2="1">${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient><path d="M0 0h320v180H0Z" fill="url(#g)"/>${body}</svg>`)}`;
  const lit = [[82, 98], [112, 82], [120, 118], [166, 68], [180, 88], [166, 112], [226, 92], [92, 128], [206, 130], [180, 140], [130, 146]];
  // Made-up songs, with made-up covers.
  const SONGS = [
    { title: 'Night Drive', bpm: 120, key: '8A', art: cover(['#0b1030', '#26347a', '#e0637a'], '<circle cx="205" cy="42" r="15" fill="#fdf0d2"/><path d="M0 116 70 92l50 20 70-28 60 24 70-18v90H0Z" fill="#0d1130"/><path d="M150 112h20l82 68H68Z" fill="#1c2146"/><path d="M159 118h2l2 12h-6zM157 138h6l3 18h-12zM154 164h12l3 16h-18z" fill="#ffe9a8"/><path d="M128 150h16v7h-16zM176 150h16v7h-16z" fill="#ff4d4d"/>') },
    { title: 'Golden Hour', bpm: 125, key: '8A', art: cover(['#f7b733', '#f4772e', '#b8324f'], '<circle cx="160" cy="98" r="46" fill="#ffe39a"/><path d="M0 120q90-46 180-4t140-12v76H0Z" fill="#7d2247"/><path d="M0 146q110-38 210-4t110-8v46H0Z" fill="#481638"/>') },
    { title: 'Rooftops', bpm: 126, key: '9A', art: cover(['#3b2a63', '#a4508b', '#f29a8a'], `<path d="M70 180V86h34V68h30v36h22V54h40v50h20V76h38v104Z" fill="#1a1433"/>${lit.map(([x, y]) => `<path d="M${x} ${y}h7v9h-7z" fill="#ffd98a"/>`).join('')}`) },
    { title: 'Slow Tide', bpm: 118, key: '7A', art: cover(['#f3e6cf', '#9fd6cf'], '<circle cx="160" cy="64" r="34" fill="#fff7e6"/><path d="M0 84q40-16 80 0t80 0 80 0 80 0v96H0Z" fill="#4fb0ae"/><path d="M0 108q40 16 80 0t80 0 80 0 80 0v72H0Z" fill="#2a8390"/><path d="M0 134q40-16 80 0t80 0 80 0 80 0v46H0Z" fill="#175a70"/>') },
  ];
  SONGS.forEach((s, i) => (s.n = i));

  // How loud a song's bass and the rest of it are, for each small part of a beat.
  const PARTS = 20;
  const chance = (n) => { const x = Math.sin(n * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };
  const smooth = (n) => { const i = Math.floor(n); const f = n - i; return chance(i) + (chance(i + 1) - chance(i)) * f * f * (3 - 2 * f); };
  function loud(song, k) {
    if (k < 0) return [0, 0];
    const beat = Math.floor(k / PARTS);
    const p = (k % PARTS) / PARTS;
    const seed = song.n * 991;
    const drums = Math.floor(beat / 4) % 8 !== 7; // now and then a bar without them
    const kick = drums ? Math.exp(-p * 4.6) * (0.92 + 0.08 * chance(beat + seed)) : 0;
    const bass = p < 0.42 && drums ? 0 : 0.16 + 0.24 * smooth(k / 7 + seed);
    const clap = beat % 2 ? 0.3 * Math.exp(-p * 8) : 0;
    const hat = 0.2 * Math.exp(-Math.abs(p - 0.5) * 15);
    return [Math.max(kick, bass + 0.05 * chance(k + seed)), 0.24 + 0.2 * smooth(k / 5 + seed + 77) + 0.13 * chance(k * 3 + seed) + clap + hat];
  }

  const EXTRA = `
    :host { display: block; font: 14px/1.4 var(--read); color: var(--text); color-scheme: dark; user-select: none; }
    .machine { --size: 236px; --wave: 172px; display: grid; grid-template: 'a screen b' auto 'clock fade go' auto / var(--size) minmax(0, 1fr) var(--size); gap: 28px 64px; align-items: center; }
    .deck { grid-area: a; }
    .deck.flip { grid-area: b; }
    .rim { inset: -5px; }
    .rim::after { inset: -6px; border-width: 3px; }
    /* the rows of dots around the edge of a turntable */
    .dots { inset: -4px; background: repeating-conic-gradient(#0000 0 1.6deg, #17171a 1.6deg 2.4deg); mask: radial-gradient(closest-side, #0000 calc(100% - 3px), #000 calc(100% - 2.5px)); }
    .screen { grid-area: screen; margin: 0; padding: 12px 14px 6px; box-shadow: inset 0 0 0 1px #000, inset 0 0 0 2px #ffffff12, inset 0 2px 8px #000, 0 1px 0 #ffffff1c; }
    .name .t { font-size: 19px; line-height: 24px; }
    .tag { width: 20px; height: 20px; font-size: 13px; line-height: 20px; border-radius: 4px; }
    .about { font-size: 14px; line-height: 20px; margin-top: 2px; }
    .waves { margin: 10px -12px 0; }
    .status { min-height: 34px; font-size: 14.5px; }
    .mute { color: var(--dim); }
    .clock { grid-area: clock; justify-self: center; padding: 9px 11px 9px 12px; border-radius: 6px; }
    .led { height: 22px; }
    .xfade { grid-area: fade; gap: 14px; }
    .lamp { width: 26px; height: 26px; font-size: 15px; line-height: 26px; border-radius: 5px; }
    .slot { height: 44px; --marks: repeating-linear-gradient(90deg, #ffffff2b 0 1px, #0000 1px calc((100% - 1px) / 20)); background: var(--marks) 15px 0 / calc(100% - 30px) 6px no-repeat, var(--marks) 15px 100% / calc(100% - 30px) 6px no-repeat; }
    .slot input, .slot input:active { cursor: default; pointer-events: none; }
    .slot input::-webkit-slider-thumb { width: 30px; height: 42px; margin-top: -18px; border-radius: 5px; background: linear-gradient(90deg, #0000 14px, var(--mark) 14px 16px, #0000 16px), repeating-linear-gradient(90deg, #0005 0 1px, #ffffff12 1px 2px, #0000 2px 4px), linear-gradient(#686870, #3f3f45 14%, #2c2c31 84%, #19191b); }
    .slot input::-moz-range-track { height: 6px; border-radius: 3px; background: #050506; }
    .slot input::-moz-range-thumb { width: 28px; height: 40px; border: 0; border-radius: 5px; background: linear-gradient(90deg, #0000 13px, var(--lit) 13px 15px, #0000 15px), linear-gradient(#686870, #3f3f45 14%, #2c2c31 84%, #19191b); }
    .mix { grid-area: go; flex: none; width: 100%; height: 56px; font-size: 20px; }
    @media (max-width: 1180px) { .machine { --size: 190px; --wave: 148px; column-gap: 52px; } }
    @media (max-width: 960px) { .machine { --size: 150px; --wave: 124px; column-gap: 42px; } .clock { padding: 7px 8px; } .led { height: 16px; } .mix { height: 48px; font-size: 17px; } }
    @media (max-width: 820px) {
      .machine { --size: min(33vw, 230px); --wave: 128px; grid-template: 'a clock b' auto 'screen screen screen' auto 'fade fade fade' auto 'go go go' auto / auto minmax(0, 1fr) auto; gap: 18px 0; padding: 0 6px; }
      .clock { align-self: start; margin-top: 12px; }
      .screen { margin: calc(var(--size) * -.3) -10px 0; box-shadow: inset 0 0 0 1px #000, inset 0 0 0 2px #ffffff12, inset 0 2px 8px #000, 0 -5px 12px #000a, 0 1px 0 #ffffff1c; }
      .name .t { font-size: 16px; }
      .mix { height: 54px; font-size: 19px; }
    }
    @media (max-width: 600px) { .clock { display: none; } }`;

  function mixer(el) {
    const root = el.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = Look.CSS + EXTRA;
    const decks = [new Look.Deck(), new Look.Deck(true)];
    for (const d of decks) d.disc.before(d.dots = h('div', 'dots'));
    const clock = new Look.Clock();
    const wave = h('canvas');
    const hint = h('div', 'grow');
    const status = h('div', 'status on', hint, h('span', 'mute', 'Silent demo'));
    const tracks = ['A', 'B'].map((name) => {
      const c = { title: h('div', 't cut'), tag: h('span', 'tag', name), facts: h('span', 'facts') };
      c.el = h('div', 'track', h('div', 'name', c.tag, c.title), h('div', 'about', c.facts));
      return c;
    });
    const lamps = ['A', 'B'].map((name) => h('span', 'lamp', name));
    const fader = document.createElement('input');
    Object.assign(fader, { type: 'range', min: 0, max: 1, step: 0.001, value: 0, tabIndex: -1 });
    const go = h('button', 'main mix', h('span', '', 'Mix now'));
    go.ariaLabel = 'Mix now, in a silent demo';
    const machine = h('div', 'machine', decks[0].el, decks[1].el, h('div', 'clock', clock.el), h('div', 'screen', h('div', 'tracks', ...tracks.map((c) => c.el)), h('div', 'waves', wave), status),
      h('div', 'xfade', lamps[0], h('div', 'slot', fader), lamps[1]), go);
    for (const part of machine.children) if (part !== go) part.ariaHidden = 'true';
    root.append(style, machine);

    // ---- what happens, in order ----

    const SPEED = 2; // beats a second
    const SECS = { play: 6, match: 3, ready: 1.6, mix: 6, end: 2 };
    const NEXT = { play: 'match', match: 'ready', ready: 'mix', mix: 'end', end: 'play' };
    const TEXT = { play: 'Reading the next song', match: 'Matching the beat\u2026', ready: 'In time', mix: 'Mixing\u2026' };
    const STAGE = { play: 0, match: 1, ready: 1, mix: 2, end: 2 };
    const stages = [...document.querySelectorAll('.stages li')];
    const ease = (x) => x * x * (3 - 2 * x);
    let live = 0; // the deck being heard
    let phase = 'play';
    let since = 0; // seconds in this phase
    let hurry = false; // Mix now was pressed
    let read = 0; // how much of the next song's picture is there
    const at = [38 * SPEED, 0]; // where each deck is in its song, in beats
    const songs = [SONGS[0], SONGS[1]];
    let slip = null; // what is still to go until the beats meet

    function put(i, song) {
      songs[i] = song;
      const img = new Image();
      img.alt = '';
      img.src = song.art;
      decks[i].label.replaceChildren(img);
      decks[i].id = song.title;
      tracks[i].title.textContent = song.title;
      tracks[i].facts.textContent = `${song.bpm} BPM · ${song.key}`;
    }
    songs.forEach((s, i) => put(i, s));

    function enter(name) {
      phase = name;
      since = 0;
      const next = 1 - live;
      if (name === 'match') {
        // The nearest place for the next song where its beats land on the ones being heard.
        const off = at[live] - Math.floor(at[live]);
        slip = off > 0.5 ? off - 1 : off;
      }
      if (name === 'end') {
        live = next;
        hurry = false;
      }
      if (name === 'play') {
        put(1 - live, SONGS[(songs[live].n + 1) % SONGS.length]);
        at[1 - live] = 0;
        read = 0;
      }
      stages.forEach((s, i) => s.classList.toggle('on', i === STAGE[name]));
    }

    function step(secs) {
      since += secs;
      const next = 1 - live;
      if (phase === 'play') read = Math.min(1, read + secs / (hurry ? 0.5 : 3.5));
      at[live] += secs * SPEED;
      if (phase === 'match') {
        at[next] += secs * SPEED;
        // First you see that the beats don't meet, and then they slide together.
        const done = ease(Math.min(1, Math.max(0, since / SECS.match - 0.3) / 0.6));
        at[next] = since * SPEED + slip * done;
      } else if (phase === 'ready' || phase === 'mix') at[next] += secs * SPEED;
      else if (phase === 'end') at[next] += secs * SPEED * Math.max(0, 1 - since * 1.4); // the old record slows to a stop
      const long = hurry && phase === 'play' ? 0.5 : hurry && phase === 'ready' ? 0.5 : SECS[phase];
      if (since >= long) enter(NEXT[phase]);
    }

    go.addEventListener('click', () => {
      if (phase === 'end') enter('play');
      if (phase === 'mix') return;
      hurry = true;
    });

    // ---- drawing it ----

    const NOW = 0.35;
    function drawWaves(gains) {
      const scale = devicePixelRatio || 1;
      const [w, height] = [wave.clientWidth, wave.clientHeight];
      if (wave.width !== Math.round(w * scale) || wave.height !== Math.round(height * scale)) [wave.width, wave.height] = [Math.round(w * scale), Math.round(height * scale)];
      const g = wave.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.clearRect(0, 0, w, height);
      const mid = height / 2;
      const wide = Math.max(32, w / 15); // of a beat
      const now = NOW * w;
      songs.forEach((song, i) => {
        const up = i === 0;
        const x = (beat) => now + (beat - at[i]) * wide;
        const from = Math.max(0, at[i] - now / wide - 1);
        const to = at[i] + ((w - now) / wide) * (i === live ? 1 : read) + (i === live || read === 1 ? 1 : 0);
        const heard = gains[i];
        const tall = (mid - 12) * (0.6 + 0.4 * heard) * (phase === 'end' && i !== live ? Math.max(0, 1 - since) : 1);
        g.globalAlpha = 0.5 + 0.5 * heard;
        for (let k = Math.floor(from * PARTS); k < to * PARTS; k++) {
          const [low, high] = loud(song, k);
          for (const [v, colour] of [[high, '#8a8a94'], [low, '#ffd23f']]) {
            const size = Math.min(1, v) * tall;
            if (size < 0.4) continue;
            g.fillStyle = colour;
            g.fillRect(x(k / PARTS), up ? mid - 6 - size : mid + 6, wide / PARTS - 0.5, size);
          }
        }
        g.globalAlpha = tall ? 1 : 0;
        g.fillStyle = '#fff';
        for (let b = Math.ceil(from); b < to; b++) g.fillRect(x(b) - 0.75, up ? mid - 6 : mid, 1.75, 6);
        g.globalAlpha = 1;
      });
      g.fillStyle = '#131315a8'; // what has already been heard
      g.fillRect(0, 0, now, height);
      g.globalCompositeOperation = 'destination-out';
      for (const [a, b] of [[0, 28], [w, w - 28]]) {
        const fade = g.createLinearGradient(a, 0, b, 0);
        fade.addColorStop(0, '#000');
        fade.addColorStop(1, '#0000');
        g.fillStyle = fade;
        g.fillRect(Math.min(a, b), 0, 28, height);
      }
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#ff5c5c';
      g.fillRect(now - 0.75, 0, 1.5, height);
      g.beginPath();
      for (const y of [0, height]) {
        g.moveTo(now - 5, y);
        g.lineTo(now + 5, y);
        g.lineTo(now, Math.abs(y - 6));
      }
      g.fill();
    }

    function draw() {
      const next = 1 - live;
      const along = phase === 'mix' ? ease(Math.min(1, since / SECS.mix)) : 0; // how far the mix is
      const fade = live === 0 ? along : 1 - along;
      const gains = [Math.cos((fade * Math.PI) / 2), Math.sin((fade * Math.PI) / 2)];
      fader.value = fade;
      drawWaves(gains);
      const moving = [0, 0];
      moving[live] = 1;
      if (['match', 'ready', 'mix'].includes(phase)) moving[next] = 1;
      decks.forEach((d, i) => {
        const heard = gains[i] > 0.02;
        for (const el of [d.el, tracks[i].el, lamps[i]]) el.classList.toggle('live', heard);
        d.el.classList.toggle('ready', i !== live && (phase === 'ready' || phase === 'match'));
        d.disc.classList.toggle('wait', i !== live && phase === 'play');
        d.turn(moving[i]);
        d.needle(moving[i] || i === live ? Math.min(1, 0.05 + at[i] / 260) : null);
        d.dots.style.animationPlayState = moving[i] ? 'running' : 'paused';
        d.draw((n) => Array.from({ length: n }, (_, k) => 0.35 + 0.5 * chance(Math.floor(k / 3) + songs[i].n * 31)), songs[i].n);
      });
      const secs = Math.floor(at[live] / SPEED);
      clock.show(`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`);
      const text = phase === 'end' ? `${songs[live].title} has taken over` : phase === 'play' && read === 1 ? 'Ready for the next song' : TEXT[phase];
      if (hint.textContent !== text) hint.textContent = text;
      go.disabled = phase === 'mix' || hurry;
    }

    // ---- running, but only while somebody can see it ----

    enter('play');
    if (Look.still.matches) {
      // No movement: a picture of both songs in time.
      at[1] = 6;
      read = 1;
      enter('ready');
      at[0] = 76;
      draw();
      go.hidden = true;
      addEventListener('resize', draw);
      return;
    }
    let last = 0;
    let seen = false;
    const frame = (t) => {
      if (!seen) return;
      if (t - last < 11) return requestAnimationFrame(frame); // on a very fast screen, every other picture is enough
      step(Math.min(0.1, (t - last) / 1000));
      last = t;
      draw();
      requestAnimationFrame(frame);
    };
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting === seen) return;
      seen = e.isIntersecting;
      last = performance.now();
      if (seen) requestAnimationFrame(frame);
      else for (const d of decks) d.turn(0);
    }).observe(el);
    draw();
  }
  mixer($('#mixer'));
})();
