// How the panel looks: like a pair of turntables and a mixer, lit from above. Anything lit yellow is on, or ready to press.
// This file has the styles and the parts that are drawn. ui.js decides what they show.
(() => {
  const CSS = `
    :host { all: initial;
      --lit: #ffd23f; --lit-up: #ffdf73; --amber: #ffe28a; --ink: #1b1b1e;
      --text: #f1f1f1; --soft: #c9c9d0; --dim: #a9a9b0; --off: #6b6b73; --glass: #131315; --now: #ff5c5c;
      --print: Bahnschrift, 'DIN Alternate', 'Roboto Condensed', Roboto, system-ui, sans-serif;
      --read: Roboto, 'Segoe UI', system-ui, sans-serif;
      --well: inset 0 1px 3px #000, inset 0 0 0 1px #0a0a0c, 0 1px 0 #ffffff14;
      --ease: cubic-bezier(.22, 1, .36, 1); }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .unseen { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    /* The whole tab. ui.js puts the windows where they belong in it, and says when one has to be shorter: --tall, and --less than it would like. */
    .dock { position: fixed; z-index: 2147483000; inset: 0; pointer-events: none; }
    .dock, .players { font: 14px/1.4 var(--read); color: var(--text); color-scheme: dark; }

    /* ---- the case ---- */
    .panel { position: absolute; width: 360px; max-height: var(--tall, calc(100% - 16px)); display: flex; flex-direction: column; overflow: hidden; pointer-events: auto;
      user-select: none; border-radius: 16px;
      background: var(--metal), linear-gradient(#2d2d32, #222226 60px, #1b1b1e 46%, #161618);
      box-shadow: inset 0 1px 0 #ffffff30, inset 0 0 0 1px #ffffff0d, 0 0 0 1px #08080a, 0 2px 5px #0009, 0 18px 50px #000b;
      animation: open .26s var(--ease); }
    @keyframes open { from { opacity: 0; transform: translateY(8px); } }
    header { position: relative; display: flex; align-items: center; gap: 8px; height: var(--head); padding: 0 8px 0 14px; cursor: grab; touch-action: none; }
    header:active { cursor: grabbing; }
    /* ridges to hold it by */
    header::before { content: ''; position: absolute; left: 50%; top: 4px; width: 34px; height: 5px; margin-left: -17px; background: repeating-linear-gradient(#ffffff38 0 1px, #000a 1px 2px, #0000 2px 4px); }
    header, footer, .names, .write, .count { flex-shrink: 0; }
    header b { flex: 1; min-width: 0; font: 600 17px/1 var(--print); text-shadow: 0 -1px 0 #000a; }
    .body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden auto; }
    .body > * { flex-shrink: 0; }
    ::-webkit-scrollbar { width: 8px; }
    ::-webkit-scrollbar-thumb { border: 2px solid #0000; border-radius: 4px; background: #55555c padding-box; }
    ::-webkit-scrollbar-thumb:hover { background-color: #8a8a94; }
    .row { display: flex; gap: 6px; align-items: center; }
    .grow { flex: 1; min-width: 0; }
    .dim { color: var(--dim); font-size: 12px; }
    .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* Hindi, Tamil and others have marks above and below the line, which mustn't be cut off */
    .t, .t + .cut, .by, .here { padding-block: 3px; margin-block: -3px; }
    .t + .cut { margin-top: -6px; }
    /* a line cut into the metal */
    .room, .names { box-shadow: 0 1px 0 #ffffff0f, inset 0 -1px 0 #0b0b0d; }
    svg.icon { display: block; flex-shrink: 0; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    svg.icon .solid { fill: currentColor; stroke-width: 1.5; }

    /* ---- keys ---- */
    button { position: relative; font: 500 13px/1 var(--print); color: var(--text); cursor: pointer; white-space: nowrap; height: 30px; padding: 0 11px;
      border: 0; border-radius: 7px; background: linear-gradient(#3b3b41, #2c2c31 55%, #262629);
      box-shadow: inset 0 1px 0 #ffffff2e, inset 0 -1px 0 #0006, 0 0 0 1px #0c0c0e, 0 2px 3px #0008, 0 2px 0 #ffffff0a;
      transition: background-color .15s, color .15s, filter .15s; }
    button:hover:not(:disabled) { filter: brightness(1.18); }
    button:active:not(:disabled), button[aria-expanded=true] { background: linear-gradient(#1f1f22, #28282c);
      box-shadow: inset 0 2px 4px #000a, inset 0 0 0 1px #0004, 0 0 0 1px #0c0c0e, 0 1px 0 1px #ffffff0d; }
    button > * { pointer-events: none; }
    button:disabled, input:disabled { cursor: default; }
    /* one that says more, across the whole panel */
    button.wide { flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; padding: 0 8px 0 10px; text-align: left; line-height: 18px; }
    button.wide .dim { flex-shrink: 0; font-weight: 400; }
    button:disabled { color: var(--off); }
    button.main { color: var(--ink); font-weight: 700; text-shadow: 0 1px 0 #fff5;
      background: radial-gradient(90% 100% at 50% 0, #fff6, #fff0 70%), linear-gradient(#ffe07a, var(--lit) 45%, #f0bb1c);
      box-shadow: inset 0 1px 0 #ffffffb0, inset 0 -2px 3px #a86f0059, 0 0 0 1px #0c0c0e, 0 2px 4px #0009, 0 0 16px #ffd23f38; }
    button.main:hover:not(:disabled) { filter: brightness(1.06); }
    button.main:active:not(:disabled) { background: linear-gradient(#e0ac14, #f7c930); box-shadow: inset 0 2px 5px #7a500099, 0 0 0 1px #0c0c0e, 0 0 10px #ffd23f30; }
    button.main:disabled { color: #87763f; text-shadow: none; background: linear-gradient(#3b3626, #2b281e); box-shadow: inset 0 1px 0 #ffe28a1f, 0 0 0 1px #0c0c0e, 0 2px 3px #0008; }
    button.plain { padding: 0; width: 28px; display: grid; place-content: center; color: var(--dim); background: none; box-shadow: none; }
    button.plain:hover:not(:disabled) { color: var(--text); background: #ffffff12; filter: none; }
    button.plain[aria-pressed=true] { color: var(--lit); }
    :focus-visible { outline: 2px solid var(--lit); outline-offset: 2px; }
    input, select { font: inherit; color: inherit; margin: 0; }
    input:not([type]) { width: 100%; min-width: 0; height: 30px; padding: 0 10px; font-size: 13px; border: 0; border-radius: 7px; background: var(--glass); box-shadow: var(--well); }
    input::placeholder { color: #7c7c85; }

    /* ---- your volume: a row of lights ---- */
    .volume { display: flex; align-items: center; gap: 2px; }
    .volume input { appearance: none; width: 92px; height: 28px; background: none; cursor: pointer; }
    .volume input::-webkit-slider-runnable-track { height: 8px; border-radius: 3px; box-shadow: var(--well);
      background: repeating-linear-gradient(90deg, #0000 0 4px, #0d0d0f 4px 6px), linear-gradient(90deg, var(--lit) var(--v), #3a3a40 var(--v)); }
    .volume input::-webkit-slider-thumb { appearance: none; width: 11px; height: 20px; margin-top: -6px; border-radius: 3px;
      background: linear-gradient(90deg, #0000 4px, #ffffffd0 4px 7px, #0000 7px), linear-gradient(#6a6a72, #3a3a40 30%, #28282c);
      box-shadow: inset 0 1px 0 #ffffff66, 0 0 0 1px #0a0a0c, 0 2px 4px #000b; }
    .volume.silent input { opacity: .55; }

    /* ---- the room ---- */
    .room { padding: 2px 14px 9px; }
    .room .row + .row { margin-top: 6px; }
    label span { flex-shrink: 0; white-space: nowrap; }
    /* the code is on a strip from a label maker */
    .code { display: inline-block; max-width: 100%; user-select: all; padding: 2px 8px 1px 10px; font: 600 18px/23px ui-monospace, Consolas, monospace; letter-spacing: 2.5px;
      color: #f6f6f4; text-shadow: 0 1px 0 #000, 0 0 3px #fff6; border-radius: 2px; transform: rotate(-.6deg);
      background: linear-gradient(#29292c, #0d0d0f 14%, #131316 78%, #050506); box-shadow: inset 0 1px 0 #ffffff2b, 0 1px 3px #000c; }
    .code.wait { font: 500 13px/23px var(--print); letter-spacing: 0; }
    .here { margin-top: 0; line-height: 15px; }
    .who { display: flex; align-items: center; gap: 8px; }
    .badge { display: inline-block; min-width: 16px; margin: -2px -4px -2px 6px; padding: 0 4px; font: 700 11px/16px var(--print); text-align: center; color: var(--ink); background: var(--lit); border-radius: 8px; box-shadow: 0 0 8px #ffd23f66; }

    /* ---- the turntables ---- */
    .booth { position: relative; display: flex; justify-content: space-between; height: var(--up, var(--show)); margin: var(--gap) 18px 0; }
    .deck { position: relative; width: var(--size); height: var(--size); }
    .deck > *, .disc > * { position: absolute; border-radius: 50%; }
    .rim { inset: 0; background: conic-gradient(from 30deg, #55555c, #c9c9cf, #6a6a71, #b1b1b8, #505057, #d4d4da, #64646b, #a5a5ac, #55555c);
      box-shadow: 0 0 0 1px #08080a, 0 5px 12px #000a; }
    /* a ring of light around the one being heard */
    .rim::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; border: 2px solid var(--lit); box-shadow: 0 0 10px #ffd23f80, inset 0 0 6px #ffd23f66; opacity: 0; transition: opacity .3s; }
    .deck.live .rim::after { opacity: 1; }
    .deck.ready .rim::after { opacity: .4; }
    .plate { inset: 2px; background: #1b1b1e; }
    .disc { inset: 2px; transition: opacity .35s; }
    .disc.wait { opacity: .45; }
    .disc canvas { inset: 0; width: 100%; height: 100%; }
    .label { inset: 28%; overflow: hidden; display: grid; place-content: center; color: var(--ink); background: radial-gradient(circle at 50% 30%, #ffe17c, var(--lit) 60%, #dba90f);
      box-shadow: 0 0 0 1px #000c, 0 0 0 2px #ffffff14; }
    .label img, .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .label img { border-radius: 50%; }
    .shine { inset: 2px; pointer-events: none; background: conic-gradient(from 18deg, #fff0, #ffffff3d 5%, #fff0 12% 46%, #ffffff2b 55%, #fff0 63%);
      mask: radial-gradient(#0000 0 32%, #000 33%); }
    .pin { left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px; background: radial-gradient(circle at 40% 30%, #fff, #a5a5ac 45%, #4b4b52); box-shadow: 0 1px 2px #000d; }
    .arm { inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; filter: drop-shadow(1px 3px 2px #000a); }
    .deck.flip .arm { transform: scaleX(-1); }
    .arm g { transform-origin: 105px 10px; }
    .arm g.swing { transition: transform .6s var(--ease); }
    .middle { position: absolute; left: 50%; top: 0; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .clock { padding: 4px 5px 4px 6px; border-radius: 4px; background: #0b0b0c; box-shadow: var(--well); }
    .led { display: block; height: 13px; fill: none; stroke-width: 2; }
    .led .ghost { stroke: #ffd23f17; }
    .led .on { stroke: var(--lit); filter: drop-shadow(0 0 2px #ffd23f99); }
    .meters { display: block; width: 42px; height: calc(var(--up, var(--show)) - 38px); }

    /* ---- the screen ---- */
    .screen { position: relative; z-index: 1; margin: 0 12px; border-radius: 12px; padding: 8px 10px 3px; overflow: hidden;
      background: linear-gradient(#17171a, #0f0f11); box-shadow: inset 0 0 0 1px #000, inset 0 0 0 2px #ffffff12, inset 0 2px 8px #000, 0 -5px 12px #000a, 0 1px 0 #ffffff1c; }
    .screen::after { content: ''; position: absolute; inset: 2px; border-radius: 10px; pointer-events: none; background: linear-gradient(112deg, #ffffff12, #ffffff05 26%, #fff0 26.3%); }
    .tracks { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
    .name { display: flex; align-items: center; gap: 6px; }
    .name .t { font: 600 14.5px/18px var(--print); }
    .track:last-child .name, .track:last-child .about { flex-direction: row-reverse; }
    .track:last-child .by { text-align: right; }
    .tag { flex-shrink: 0; width: 15px; height: 15px; font: 700 10px/15px var(--print); text-align: center; border-radius: 3px; color: var(--dim); box-shadow: inset 0 0 0 1px #ffffff2e; transition: background-color .3s, color .3s; }
    .live .tag, .lamp.live { color: var(--ink); background: var(--lit); box-shadow: 0 0 8px #ffd23f66; }
    .by { line-height: 15px; }
    .about { display: flex; justify-content: space-between; gap: 6px; font: 400 11.5px/15px var(--print); color: var(--dim); font-variant-numeric: tabular-nums; }
    .time { flex-shrink: 0; }
    .whole { display: block; width: 100%; height: 12px; margin-top: 4px; }
    .whole:not([hidden]) + .bar { display: none; }
    .bar { height: 3px; margin: 6px 0 2px; border-radius: 2px; background: #2d2d31; overflow: hidden; }
    .bar i { display: block; height: 100%; width: 0; background: var(--lit); }
    .dock:not(.listen) .bar { margin: 9px 0 4px; } /* as tall as the picture that takes its place, so nothing moves */
    .waves { margin: 6px -8px 0; border-top: 1px solid #ffffff12; }
    .waves canvas { display: block; width: 100%; height: var(--high, var(--wave)); touch-action: none; }
    .waves canvas.grab { cursor: grab; }
    .waves canvas.grab:active { cursor: grabbing; }
    .status { position: relative; z-index: 1; display: flex; align-items: center; gap: 7px; min-height: 26px; margin: 0 -4px 0 0; padding-top: 2px; font: 400 12.5px/16px var(--print); color: var(--soft); }
    .status::before { content: ''; flex-shrink: 0; width: 6px; height: 6px; border-radius: 50%; background: #45454b; }
    .status.on::before { background: var(--lit); box-shadow: 0 0 6px var(--lit); }
    .status button { width: 26px; height: 24px; }
    .status button:disabled { color: #4d4d54; }
    .zoom { display: flex; margin-left: -4px; }

    /* ---- the controls ---- */
    .desk { padding: var(--gap) 14px 4px; display: grid; gap: var(--gap); }
    .xfade { display: flex; align-items: center; gap: 8px; }
    .lamp { flex-shrink: 0; width: 18px; height: 18px; font: 700 11px/18px var(--print); text-align: center; border-radius: 4px; color: var(--dim); background: #131315; box-shadow: var(--well); transition: background-color .3s, color .3s; }
    .slot { flex: 1; height: 34px; --marks: repeating-linear-gradient(90deg, #ffffff2b 0 1px, #0000 1px calc((100% - 1px) / 10));
      background: var(--marks) 12px 0 / calc(100% - 24px) 5px no-repeat, var(--marks) 12px 100% / calc(100% - 24px) 5px no-repeat; }
    .slot input { appearance: none; display: block; width: 100%; height: 100%; background: none; cursor: grab; }
    .slot input:active { cursor: grabbing; }
    .slot input:disabled { cursor: default; }
    .slot input::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: #050506; box-shadow: inset 0 1px 3px #000, 0 1px 0 #ffffff1f; }
    .slot input::-webkit-slider-thumb { appearance: none; width: 24px; height: 32px; margin-top: -13px; border-radius: 4px;
      background: linear-gradient(90deg, #0000 11px, var(--mark) 11px 13px, #0000 13px), repeating-linear-gradient(90deg, #0005 0 1px, #ffffff12 1px 2px, #0000 2px 4px), linear-gradient(#686870, #3f3f45 14%, #2c2c31 84%, #19191b);
      box-shadow: inset 0 1px 0 #ffffff70, inset 0 -1px 0 #0009, 0 0 0 1px #0a0a0c, 0 5px 8px #000b; --mark: var(--lit); }
    .slot input:disabled::-webkit-slider-thumb { --mark: #8a8a94; }
    .round { width: var(--key); height: var(--key); padding: 0 0 2px; border-radius: 50%; display: grid; place-content: center; justify-items: center; gap: 2px; font-size: 11px;
      background: radial-gradient(circle at 50% 22%, #45454c, #2a2a2e 62%, #202023);
      box-shadow: inset 0 1px 0 #ffffff38, inset 0 0 0 2px #0f0f11, inset 0 0 0 3px var(--ring, #55555c), 0 0 0 1px #0c0c0e, 0 3px 5px #0009; }
    .round:active:not(:disabled) { background: radial-gradient(circle at 50% 70%, #333338, #232327); box-shadow: inset 0 0 0 2px #0f0f11, inset 0 0 0 3px var(--ring, #55555c), inset 0 4px 6px #000a, 0 0 0 1px #0c0c0e; }
    .round.cue { padding: 0; font-size: 14px; }
    .round.cue.on:disabled { color: var(--lit); }
    .round.on { --ring: var(--text); }
    .round.cue.on, .round.go { --ring: var(--lit); }
    .round.wait { animation: wait .8s steps(2, jump-none) infinite; }
    @keyframes wait { from { --ring: var(--lit); } to { --ring: #55555c; } }
    .mix { flex: 1; height: var(--key, 54px); font-size: 17px; border-radius: 9px; overflow: hidden; }
    .mix i { position: absolute; inset: 0; opacity: 0; background: radial-gradient(70% 120% at 50% 40%, #fff, #fff6 45%, #fff0); }
    .mix span { position: relative; }
    /* a switch with two places. The cap slides to the one that is on. */
    .seg { position: relative; display: grid; width: 74px; padding: 2px; border-radius: 9px; background: #0f0f11; box-shadow: var(--well); }
    .seg::before { content: ''; position: absolute; left: 2px; right: 2px; top: 2px; height: calc(50% - 2px); border-radius: 7px; background: linear-gradient(#fff, #d6d6da);
      box-shadow: inset 0 -2px 2px #0003, 0 2px 4px #000c; transition: transform .18s var(--ease); }
    .seg:has(:last-child[aria-pressed=true])::before { transform: translateY(100%); }
    .seg button { height: calc(var(--key) / 2 - 2px); padding: 0; background: none; box-shadow: none; color: var(--dim); }
    .seg button[aria-pressed=true] { color: var(--ink); font-weight: 700; }
    .seg button:hover { filter: none; }
    .seg button[aria-pressed=false]:hover { color: var(--text); }
    .jumps { gap: 5px; }
    .jumps button { flex: 1; min-width: 0; height: 28px; padding: 0; display: grid; place-content: center; font-variant-numeric: tabular-nums; }
    .jumps output { flex: 0 0 74px; height: 28px; font: 500 12px/28px var(--print); text-align: center; color: var(--amber); border-radius: 6px; background: #0f0f11; box-shadow: var(--well); }
    .jumps.off output { color: #4d4d54; }
    .jumps:not(.off) button { box-shadow: inset 0 1px 0 #ffffff2e, inset 0 -2px 0 #ffd23fb0, 0 0 0 1px #0c0c0e, 0 2px 3px #0008; }
    .pick { flex: 1; min-width: 0; display: flex; align-items: center; height: 28px; padding-left: 9px; font: 400 12px/1 var(--print); color: var(--dim); border-radius: 7px; background: #0f0f11; box-shadow: var(--well); }
    .pick select { flex: 1; min-width: 0; height: 100%; padding: 0 8px; font: 500 13px/1 var(--print); color: var(--text); text-align: right; text-align-last: right; border: 0; border-radius: 7px; background: none; cursor: pointer; }
    @supports (appearance: base-select) {
      .pick select, .pick select::picker(select) { appearance: base-select; }
      .pick select { justify-content: end; align-items: center; gap: 6px; }
      .pick select::picker-icon { color: var(--dim); font-size: 9px; }
      .pick select::picker(select) { margin: 6px 0; padding: 4px; border: 0; border-radius: 10px; color: var(--text); background: linear-gradient(#2d2d32, #1f1f22);
        box-shadow: inset 0 1px 0 #ffffff30, 0 0 0 1px #08080a, 0 12px 30px #000c; }
      .pick option { min-height: 30px; padding: 0 12px 0 8px; border-radius: 7px; text-align: left; }
      .pick option:hover, .pick option:focus-visible { background: #ffffff17; outline: 0; }
      .pick option:checked { color: var(--lit); }
    }

    /* ---- the songs ---- */
    /* They have a window of their own, which is only as tall as it needs to be. */
    .songs { padding-bottom: 8px; }
    .songs header { margin-bottom: -6px; }
    .count { height: 32px; padding: 0 14px; }
    .count button { height: 22px; font-size: 12px; }
    .count:has(b) { align-items: baseline; line-height: 32px; }
    .count b { flex: 1; font: 600 13px/32px var(--print); }
    .list { margin: 0 8px; overflow-y: auto; border-radius: 10px; background: #131315; box-shadow: var(--well); }
    /* When there isn't room for everything, the requests that are still to come are in view, and so is a good part of the other songs. */
    .songs .list { --room: calc(var(--tall, 600px) - 120px); flex: 0 1 auto; min-height: min(var(--rows, 0px), var(--room) * .36); }
    .songs .wishes { min-height: min(var(--keep, 0px), var(--room) * .5); }
    .rows { position: relative; }
    .empty { display: grid; justify-items: center; gap: 6px; padding: 20px 40px; text-align: center; line-height: 16px; }
    .tip { flex: 1; display: flex; align-items: center; gap: 10px; height: 30px; line-height: 15px; }
    .song { position: absolute; left: 0; width: 100%; height: 46px; display: flex; align-items: center; gap: 9px; padding: 0 10px 0 6px; overflow: hidden; text-align: left; border-radius: 8px; font: 14px/1.35 var(--read); background: none; box-shadow: none; }
    .song:hover:not(:disabled), .song:active:not(:disabled) { filter: none; background: #ffffff12; box-shadow: none; }
    .song:focus-visible { outline-offset: -2px; }
    .song .t { font-size: 13.5px; }
    .song .dim { font-size: 11.5px; }
    .rows div.song { cursor: default; }
    .song .n { flex-shrink: 0; text-align: right; font-family: var(--print); font-variant-numeric: tabular-nums; }
    .song.now .t, .song.next .t, .song.now .n div + div, .song.next .n div + div { color: var(--lit); }
    .song.now { background: #ffd23f12; }
    .song.done { opacity: .5; }
    .song.held { opacity: .35; }
    .song .n .icon { display: inline-block; margin: 0 4px 0 0; vertical-align: -2px; }
    /* a request that needs an answer */
    .song button { flex-shrink: 0; width: 30px; height: 28px; padding: 0; display: grid; place-content: center; }
    .song button + button { margin-left: -4px; }
    .art { position: relative; flex-shrink: 0; width: 34px; height: 34px; display: grid; place-content: center; overflow: hidden; border-radius: 4px; color: #45454b; background: #242428; box-shadow: 0 1px 3px #000a; }
    footer { display: flex; align-items: center; height: 28px; padding: 0 8px 0 14px; font: 400 11.5px/14px var(--print); color: var(--dim); }
    footer span { flex: 1; }
    footer button { height: 22px !important; }
    footer.update { font-size: 13px; color: var(--ink); background: var(--lit); }
    footer.update a { color: inherit; font-weight: 600; }
    footer.update button { color: var(--ink); }

    /* ---- messages, and dropping songs in ---- */
    .note { position: absolute; z-index: 4; left: 8px; right: 8px; top: 6px; min-height: 34px; display: flex; align-items: center; gap: 9px; padding: 8px 12px; font-size: 13px; line-height: 17px; pointer-events: none;
      color: var(--amber); border-radius: 10px; background: linear-gradient(#38321f, #2b2719); box-shadow: inset 0 0 0 1px #ffd23f59, inset 0 1px 0 #ffe28a40, 0 6px 16px #000c; animation: drop .28s var(--ease); }
    .note::before { content: ''; flex-shrink: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--lit); box-shadow: 0 0 7px var(--lit); }
    @keyframes drop { from { opacity: 0; transform: translateY(-14px); } }
    .drop { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; gap: 10px; padding: 12px; background: #131315c4; backdrop-filter: blur(12px); }
    .zone { flex: 1; display: grid; place-content: center; justify-items: center; gap: 4px; text-align: center; font: 600 17px/1.3 var(--print); border-radius: 12px; background: #0f0f1199; box-shadow: inset 0 2px 8px #000c, inset 0 0 0 1px #ffffff1f, 0 1px 0 #ffffff1a; transition: background-color .15s, color .15s; }
    .zone * { pointer-events: none; }
    .zone svg.icon { margin-bottom: 4px; stroke-width: 1.4; }
    .zone.over { color: var(--lit); background: #ffd23f24; box-shadow: inset 0 0 0 2px var(--lit), inset 0 0 30px #ffd23f2e; }
    .hoveradd { position: fixed; z-index: 2147482999; }

    /* ---- chat ---- */
    .chat { width: 300px; height: min(480px, calc(100% - 16px)); }
    .names { padding: 0 14px 10px; }
    .people { display: flex; flex-wrap: wrap; gap: 5px; padding-bottom: 3px; margin-bottom: 6px; max-height: 76px; overflow-y: auto; }
    .people span { max-width: 100%; padding: 0 9px; font: 500 12px/22px var(--print); border-radius: 6px; background: linear-gradient(#35353a, #2a2a2e); box-shadow: inset 0 1px 0 #ffffff24, 0 1px 2px #0008; }
    .people .host { color: var(--ink); background: linear-gradient(#ffe07a, #f7c930); font-weight: 700; }
    .people .manager { color: var(--lit); box-shadow: inset 0 0 0 1px #ffd23f99, 0 1px 2px #0008; }
    .people.manage { max-height: 128px; }
    .people .person { display: flex; flex: 1 0 100%; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; padding-right: 1px; }
    .people button { flex-shrink: 0; height: 24px; font-size: 12px; padding: 0 9px; }
    .log { flex: 1; min-height: 0; overflow-y: auto; margin: 10px 8px 0; padding: 10px; display: flex; flex-direction: column; gap: 4px; overflow-wrap: anywhere; user-select: text; font-size: 13.5px;
      border-radius: 10px; background: #131315; box-shadow: var(--well); }
    .log > :first-child { margin-top: auto; }
    .log .event { padding: 5px 0; text-align: center; }
    .msg { align-self: flex-start; max-width: 88%; }
    .msg .from { margin: 6px 0 2px 9px; font: 500 11.5px/14px var(--print); color: var(--dim); }
    .msg p { margin: 0; padding: 6px 10px; border-radius: 4px 11px 11px 11px; background: #2b2b30; }
    .msg.mine { align-self: flex-end; }
    .msg.mine p { border-radius: 11px 4px 11px 11px; background: #3a3420; color: #fff1c4; }
    .msg.asks { width: 100%; max-width: 100%; }
    .ask { padding: 8px; border-radius: 10px; background: linear-gradient(#2f2f34, #26262a); box-shadow: inset 0 1px 0 #ffffff24, 0 1px 3px #0009; }
    .ask .art { width: 38px; height: 38px; }
    .ask .t { font-weight: 500; }
    .ask .row { gap: 9px; }
    .step { flex-shrink: 0; display: flex; align-items: center; gap: 5px; font: 500 12px/16px var(--print); color: var(--dim); }
    .step.next, .step.now { color: var(--lit); }
    .step.played { color: var(--soft); }
    .ask.played .art, .ask.played .grow, .ask.declined .art, .ask.declined .grow { opacity: .55; }
    .ask .row + .row { margin-top: 8px; gap: 5px; }
    .ask button { flex: 1; height: 26px; padding: 0 8px; font-size: 12px; }
    .write { display: flex; gap: 6px; padding: 8px; }
    .write input:not([type]) { height: 34px; }
    .write button { height: 34px; }

    /* ---- the YouTube players ---- */
    /* on top, as they are only here for an ad or when someone asks for them */
    .players { position: fixed; z-index: 2147483001; left: 16px; bottom: 88px; display: flex; gap: 8px; padding: 8px; border-radius: 16px; background: linear-gradient(#2d2d32, #1b1b1e); box-shadow: inset 0 1px 0 #ffffff30, 0 0 0 1px #08080a, 0 18px 50px #000b; }
    .players.right { left: auto; right: 16px; }
    .players.away { left: -3000px; right: auto; }
    .players iframe { width: 340px; height: 440px; border: 0; border-radius: 8px; background: #000; }
    .players iframe:last-child { display: none; }

    /* ---- sizes ---- */
    /* The waveforms take what everything else in the panel leaves free. */
    .dock { --head: 48px; --gap: 9px; --key: 54px; --size: 98px; --show: 80px; --wave: clamp(84px, calc(100vh - 660px), 140px); }
    @media (max-height: 760px) { .dock { --wave: clamp(84px, calc(100vh - 596px), 140px); } }
    @media (max-height: 680px) { .dock { --head: 44px; --gap: 8px; --size: 84px; --show: 60px; --wave: clamp(74px, calc(100vh - 550px), 100px); } .dock:not(.listen) .by { display: none; } }
    @media (max-height: 620px) { .dock { --gap: 7px; --key: 48px; --size: 72px; --show: 48px; --wave: 68px; } .dock:not(.listen) .meters { display: none; } }
    /* When the panel is moved down and has to be shorter, the waveforms give way first, and then the records. After that, it scrolls. */
    .mixer { --high: max(60px, var(--wave) - var(--less, 0px)); --up: min(var(--show), max(60px, var(--show) + var(--wave) - 60px - var(--less, 0px))); }

    /* ---- for guests ---- */
    /* They only listen and chat, so theirs is as small as it can be: one record, half behind the screen. It changes with the song. */
    .dock.listen { --head: 40px; --size: 76px; }
    .listen .panel { width: 320px; }
    .listen header svg:first-child { width: 24px; height: 24px; }
    .listen header b { font-size: 15px; }
    .listen .volume input { width: 84px; }
    .listen .body { display: grid; grid-template-columns: 56px minmax(0, 1fr); }
    .listen .body > * { grid-column: 1 / -1; }
    .listen .room { padding-bottom: 8px; }
    .listen .who { margin-top: 5px; }
    .listen .here { flex: 1; min-width: 0; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
    .listen .clock { flex-shrink: 0; }
    .listen .booth { grid-column: 1; height: var(--size); margin: 10px 0 0 14px; }
    .listen .middle, .listen .tag, .listen .arm, .listen .about .cut, .listen footer:not(.update) { display: none; }
    .listen .deck { position: absolute; left: 0; top: 0; opacity: 0; transition: opacity .6s; }
    .listen .track { grid-area: 1 / 1; display: grid; grid-template: 'name name' 'by time' 'bar bar' / minmax(0, 1fr) auto; column-gap: 8px; opacity: 0; visibility: hidden; transition: opacity .6s, visibility .6s; }
    .listen .deck.shown, .listen .track.shown { opacity: 1; visibility: visible; }
    .listen .screen { grid-column: 2; margin: 10px 12px 0 14px; padding: 8px 10px 0; box-shadow: inset 0 0 0 1px #000, inset 0 0 0 2px #ffffff12, inset 0 2px 8px #000, -5px 0 12px #000a, 0 1px 0 #ffffff1c; }
    .listen .tracks { grid-template-columns: minmax(0, 1fr); }
    .listen .name { grid-area: name; }
    .listen .by { grid-area: by; }
    .listen .track:last-child .by { text-align: left; }
    .listen .about { display: contents; }
    .listen .bar { grid-area: bar; margin: 5px 0 1px; }
    .listen .status { min-height: 24px; padding: 0; }
    .soon { display: flex; align-items: center; gap: 4px; padding: 9px 8px 8px 12px; }
    .soon > button:disabled { color: var(--dim); }
    .soon .icon { margin-left: -3px; color: var(--dim); transition: transform .2s var(--ease); }
    .soon [aria-expanded=true] .icon { transform: rotate(180deg); }
    .listen .count { height: 24px; margin-top: -4px; }
    .listen .list { height: min(var(--rows), 202px); margin-bottom: 8px; }
    .listen .chat { width: 320px; height: 264px; }
    /* The panel lists who is here, so the chat has room for the name field at the top and for more messages. */
    .listen .names { position: absolute; top: 7px; right: 40px; padding: 0; box-shadow: none; }
    .listen .people { display: none; }
    .listen .names span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .listen .names label::before { content: 'You'; }
    .listen .names input { width: 104px; height: 26px; }
    .listen .log { margin-top: 0; }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `;

  // ---- small drawings ----

  function svg(tag, props = {}, ...kids) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  }

  // Lines, and then any filled-in shapes.
  const SPEAKER = 'M4 9.5v5h3.2l4.3 3.8V5.7L7.2 9.5Z';
  const LENS = 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13M15.4 15.4 20 20M7.8 10.5h5.4';
  const ROUND = 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18';
  const ICONS = {
    sound: ['M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8', SPEAKER],
    silent: ['M15.5 9.5l5 5M20.5 9.5l-5 5', SPEAKER],
    close: ['M6.5 6.5l11 11M17.5 6.5l-11 11'],
    play: ['', 'M8 5.5v13l10.5-6.5Z'],
    pause: ['', 'M7.5 6v12h2.5V6ZM14 6v12h2.5V6Z'],
    start: ['M6 6v12', 'M18 6.5v11L9.5 12Z'],
    closer: [`${LENS}M10.5 7.8v5.4`],
    further: [LENS],
    open: ['M7 10l5 5 5-5'],
    players: ['M3.5 5h17v11.5h-17ZM8.5 20h7'],
    record: ['M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18M12 9.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6M6.6 12A5.4 5.4 0 0 1 12 6.6'],
    songs: ['M4 6h10M4 11h10M4 16h5M18 16.6V5.5l3.2 1.3', 'M15.8 14.4a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4'],
    list: ['M4 6h13M4 11h13M4 16h6M17 14v6.5M13.7 17.2h6.6'],
    plus: ['M12 5.5v13M5.5 12h13'],
    // where a requested song has got to
    waiting: [`${ROUND}M12 7.4V12l3 2.2`],
    declined: [`${ROUND}M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6`],
    listed: [ROUND],
    next: [`${ROUND}M9 8.6l3.6 3.4L9 15.4M15.4 8.6v6.8`],
    now: [ROUND, 'M10.2 8.8v6.4l5-3.2Z'],
    played: [`${ROUND}M7.8 12.4l2.9 2.9 5.6-6.2`],
  };
  const icon = (name, size = 18) => svg('svg', { class: 'icon', viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' },
    svg('path', { d: ICONS[name][0] }), ...(ICONS[name][1] ? [svg('path', { class: 'solid', d: ICONS[name][1] })] : []));

  // The bars from the logo, and the logo itself: the same drawing as icons/logo.svg, with light on its upper edge.
  const BARS = 'M28 28V84M46 32V52M64 50V70M82 32V52M100 28V84';
  const bars = (size) => svg('svg', { viewBox: '14 14 100 84', width: size, height: size * 0.84, 'aria-hidden': 'true' },
    svg('path', { d: BARS, fill: 'none', stroke: 'currentColor', 'stroke-width': 12, 'stroke-linecap': 'round' }));
  function logo(size = 28) {
    const shape = 'M34 4H94A30 30 0 0 1 124 34V78A30 30 0 0 1 94 108H60L36 125V108H34A30 30 0 0 1 4 78V34A30 30 0 0 1 34 4Z';
    return svg('svg', { viewBox: '0 0 128 132', width: size, height: size, 'aria-hidden': 'true', style: 'flex-shrink:0;filter:drop-shadow(0 1px 1px #000c)' },
      svg('linearGradient', { id: 'shade', x2: 0, y2: 1 }, svg('stop', { 'stop-color': '#fff', 'stop-opacity': 0.5 }), svg('stop', { offset: 0.5, 'stop-color': '#fff', 'stop-opacity': 0 }), svg('stop', { offset: 1, 'stop-color': '#8a5a00', 'stop-opacity': 0.35 })),
      svg('path', { fill: '#ffd23f', d: shape }), svg('path', { fill: 'url(#shade)', d: shape }),
      svg('path', { fill: 'none', stroke: '#1b1b1e', 'stroke-width': 12, 'stroke-linecap': 'round', d: BARS }));
  }

  // Fine brushing, as on a metal front plate. Drawn once and then repeated.
  function metal() {
    const c = document.createElement('canvas');
    [c.width, c.height] = [320, 160];
    const g = c.getContext('2d');
    for (let y = 0; y < c.height; y++) {
      for (let n = 0; n < 9; n++) {
        g.fillStyle = Math.random() < 0.5 ? '#ffffff03' : '#00000005';
        const [x, w] = [Math.random() * c.width, 30 + Math.random() * 160];
        g.fillRect(x, y, w, 1);
        g.fillRect(x - c.width, y, w, 1); // carries on at the other side
      }
    }
    // One dot of it is one dot of the screen, however far the page is zoomed.
    return `url(${c.toDataURL()}) 0 0 / ${c.width / (devicePixelRatio || 1)}px`;
  }

  // ---- the LED clock ----

  // Each part of a digit as x1, y1, x2, y2. A colon is two dots.
  const PARTS = { a: [2.4, 1, 7.6, 1], b: [9, 2.4, 9, 7.6], c: [9, 10.4, 9, 15.6], d: [2.4, 17, 7.6, 17], e: [1, 10.4, 1, 15.6], f: [1, 2.4, 1, 7.6], g: [2.4, 9, 7.6, 9], o: [0, 5.5, 2, 5.5], p: [0, 12.5, 2, 12.5] };
  const DIGITS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
  class Clock {
    constructor() {
      this.ghost = svg('path', { class: 'ghost' });
      this.on = svg('path', { class: 'on' });
      this.el = svg('svg', { class: 'led', 'aria-hidden': 'true' }, svg('g', { transform: 'translate(2) skewX(-6)' }, this.ghost, this.on));
      this.show('');
    }
    // `text` looks like 1:02:03. Unlit parts still show faintly, as on a real one.
    show(text) {
      if (text === this.text) return;
      this.text = text;
      const cells = text.length > 8 ? text.replace(/\d/g, '8') : '88:88:88'.slice(-Math.max(7, text.length));
      const [ghost, on] = [[], []];
      let x = 0;
      [...text.padStart(cells.length)].forEach((c, i) => {
        const line = (parts) => [...parts].map((p) => PARTS[p]).map(([a, b, c, d]) => `M${x + a} ${b}L${x + c} ${d}`).join('');
        const colon = cells[i] === ':';
        ghost.push(line(colon ? 'op' : DIGITS[8]));
        if (c !== ' ') on.push(line(colon ? 'op' : DIGITS[c]));
        x += colon ? 5 : 13;
      });
      this.ghost.setAttribute('d', ghost.join(''));
      this.on.setAttribute('d', on.join(''));
      this.el.setAttribute('viewBox', `0 0 ${x} 18`);
    }
  }

  // ---- song pictures ----

  // YouTube has a picture for every song. For an unknown one it sends a small grey picture, which is left out.
  function picture(id) {
    const img = new Image();
    img.alt = '';
    img.draggable = false;
    img.hidden = true;
    img.onload = () => (img.hidden = img.naturalWidth <= 120);
    img.src = `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
    return img;
  }
  // Kept, so that a list drawn again doesn't flicker. Loaded after a moment, so that scrolling past thousands doesn't fetch them all.
  // An element can only be in one place, so a song that is shown twice needs a different `key` for each.
  const arts = new Map();
  function art(id, key = id) {
    let el = arts.get(key);
    if (el) return el;
    el = document.createElement('span');
    el.className = 'art';
    el.append(bars(16));
    arts.set(key, el);
    setTimeout(() => (el.isConnected ? el.append(picture(id)) : arts.delete(key)), 150);
    if (arts.size > 150) for (const [old, x] of arts) if (!x.isConnected && arts.delete(old) && arts.size <= 100) break;
    return el;
  }

  // ---- a turntable ----

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const div = (className, ...kids) => {
    const el = document.createElement('div');
    el.className = className;
    el.append(...kids);
    return el;
  };

  // The record with the song's picture on its label, and an arm that rests where the song is.
  class Deck {
    constructor(flip = false) {
      this.grooves = document.createElement('canvas');
      this.label = div('label', bars(20));
      this.disc = div('disc wait', this.grooves, this.label);
      const line = (props) => svg('path', { fill: 'none', 'stroke-linecap': 'round', ...props });
      this.arm = svg('g', {},
        svg('rect', { x: 100, y: -4, width: 10, height: 11, rx: 2, fill: '#55555c', stroke: '#0a0a0c', 'stroke-width': 0.8 }), line({ d: 'M101.5 -1.5H108.5', stroke: '#ffffff80', 'stroke-width': 0.8 }),
        line({ d: 'M105 8V52', stroke: '#0a0a0c', 'stroke-width': 4.8 }), line({ d: 'M105 8V52', stroke: '#c4c4cb', 'stroke-width': 3.2 }), line({ d: 'M104.3 8V52', stroke: '#fff', 'stroke-width': 1.1 }),
        svg('rect', { x: 100.8, y: 50, width: 8.4, height: 13, rx: 1.6, fill: '#36363c', stroke: '#0a0a0c', 'stroke-width': 0.8 }), svg('rect', { x: 101.8, y: 58, width: 6.4, height: 2.4, fill: '#ffd23f' }));
      const base = svg('g', {}, svg('circle', { cx: 105, cy: 10, r: 8.5, fill: '#1b1b1e', stroke: '#0a0a0c' }), svg('circle', { cx: 105, cy: 10, r: 7, fill: 'none', stroke: '#6b6b73', 'stroke-width': 1 }));
      const cap = svg('circle', { cx: 105, cy: 10, r: 3.6, fill: '#c9c9d0', stroke: '#4b4b52', 'stroke-width': 1 });
      this.el = div(`deck${flip ? ' flip' : ''}`, div('rim'), div('plate'), this.disc, div('shine'), div('pin'), svg('svg', { class: 'arm', viewBox: '0 0 94 94', 'aria-hidden': 'true' }, base, this.arm, cap));
      this.needle(null);
      // 33 1/3 turns a minute, moving 60 times a second. More often looks the same and costs more on a fast screen.
      this.spin = this.disc.animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], { duration: 1800, iterations: Infinity, easing: 'steps(108)' });
      this.spin.pause();
      this.speed = 0;
    }

    // Puts a song's record on. It stays dim until the song is loaded. With no song, the label has the logo.
    song(id, loaded) {
      this.disc.classList.toggle('wait', !loaded);
      if (id === this.id) return;
      this.id = id;
      this.drawn = null;
      this.label.replaceChildren(bars(20), ...(id ? [picture(id)] : []));
    }

    // Records take a moment to get up to speed, and to stop.
    turn(speed) {
      if (still.matches) speed = 0;
      if (speed === this.want) return;
      this.want = speed;
      const step = () => {
        if (this.want !== speed) return;
        this.speed += (speed - this.speed) * 0.09;
        const there = Math.abs(speed - this.speed) < 0.01;
        if (there) this.speed = speed;
        this.spin.playbackRate = this.speed;
        if (this.speed && this.spin.playState !== 'running') this.spin.play();
        if (!this.speed) this.spin.pause();
        if (!there) requestAnimationFrame(step);
      };
      step();
    }

    // `place` is how far into the song it is, from 0 to 1. Null puts the arm back on its rest.
    needle(place) {
      let angle = 3;
      if (place !== null) {
        // The arm and the line to the middle of the record make a triangle with the groove being played.
        const [out, reach, groove] = [69, 57, 43 - 19 * place];
        angle = 58.6 - (Math.acos((out ** 2 + reach ** 2 - groove ** 2) / (2 * out * reach)) * 180) / Math.PI;
      }
      const move = Math.abs(angle - (this.angle ?? 99));
      if (move < 0.2) return;
      this.angle = angle;
      // Following the song takes no animation: that would keep the browser busy all the time.
      this.arm.classList.toggle('swing', move > 1);
      this.arm.style.transform = `rotate(${angle.toFixed(1)}deg)`;
    }

    // The grooves are the song itself, from the edge inwards: loud parts catch more light, as on a real record.
    // `parts` gives how loud each of a number of equal parts of the song is, once that is known.
    draw(parts, version) {
      const size = this.grooves.clientWidth;
      const sig = `${this.id} ${version} ${size} ${devicePixelRatio}`;
      if (!size || sig === this.drawn) return;
      this.drawn = sig;
      const s = devicePixelRatio || 1;
      const px = Math.round(size * s);
      this.grooves.width = this.grooves.height = px;
      const g = this.grooves.getContext('2d');
      const mid = px / 2;
      g.fillStyle = '#0c0c0d';
      g.arc(mid, mid, mid, 0, 7);
      g.fill();
      const [from, to] = [mid - 2 * s, mid * 0.47];
      const rings = Math.floor(from - to);
      const levels = parts?.(rings);
      for (let i = 0; i < rings; i++) {
        const loud = levels ? levels[i] : 0.35 + 0.15 * Math.sin(i * 1.7);
        // Uneven around the edge, so that the turning can be seen.
        for (let k = 0; k < 5; k++) {
          const a = i * 2.4 + k * 1.2566;
          g.strokeStyle = `rgb(255 255 255 / ${Math.max(0.02, 0.03 + loud * 0.2 + (((i * 7 + k * 13) % 11) - 5) * 0.006)})`;
          g.lineWidth = 0.7;
          g.beginPath();
          g.arc(mid, mid, from - i, a, a + 1.27);
          g.stroke();
        }
      }
    }
  }

  // ---- the level lights ----

  // Two columns of lights, for levels from 0 to 1. The top one is red.
  function drawMeters(g, w, height, levels) {
    const n = Math.floor(height / 3);
    const wide = 14;
    levels.forEach((level, i) => {
      const x = i ? w - wide : 0;
      for (let k = 0; k < n; k++) {
        const on = level * n > k + 0.35;
        g.fillStyle = k === n - 1 ? (on ? '#ff5c5c' : '#ff5c5c26') : on ? '#ffd23f' : '#ffd23f1c';
        g.fillRect(x, height - (k + 1) * 3 + 1, wide, 2);
      }
    });
  }

  globalThis.MixLook = { CSS, icon, logo, metal, art, still, Clock, Deck, drawMeters };
})();
