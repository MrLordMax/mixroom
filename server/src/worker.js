// MixRoom's room server. It passes messages between the people in a room and keeps nothing.
//
// One of them, the host, runs the room from their browser. Everyone else is a guest.
//   Guest to host:   the guest sends plain text; the host gets "<guest id>\n<text>".
//   Host to guests:  the host sends "<id>,<id>\n<text>"; those guests get the text.
//   Told to the host: "+<id>" someone connected, "-<id>" they left. The host sends "-<id>" to disconnect someone.
//   "?" asks the host whether it is still there. It answers "!".
// The first message to everyone is "ok", or the connection is closed with one of the codes below.
import { DurableObject } from 'cloudflare:workers';

const TAKEN = 4001; // the room already has a host
const FULL = 4003;
const NO_ROOM = 4004;
const HOST_LEFT = 4000;
const GOODBYE = [4010, 1000, 1001]; // the host left on purpose or closed the tab, rather than losing the connection

const MAX_GUESTS = 25; // the host's browser allows 20, and tells the next few that the room is full
const MAX_LENGTH = 1_000_000;
const ANSWER_MS = 2500;
const ORIGIN = 'https://music.youtube.com';

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/') return new Response('MixRoom room server');
    const code = pathname.match(/^\/v1\/([A-Z2-9]{6})$/)?.[1];
    if (!code) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (request.headers.get('Origin') !== ORIGIN) return new Response('Not allowed', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
};

// Everything that must survive a nap is attached to the connections themselves:
// a host's { token }, and a guest's { id, token }, where token is that of the host they are with.
export class Room extends DurableObject {
  recent = new WeakMap(); // connection -> how fast it is sending
  asked = new Map(); // host connection -> what to do when it answers

  sockets(tag) {
    return this.ctx.getWebSockets(tag).filter((ws) => ws.readyState === WebSocket.OPEN);
  }
  host() {
    return this.sockets('host')[0];
  }
  guests(token) {
    return this.sockets('guest').filter((ws) => ws.deserializeAttachment().token === token);
  }

  async fetch(request) {
    const { searchParams } = new URL(request.url);
    const { 0: client, 1: ws } = new WebSocketPair();
    const refused = searchParams.has('host') ? await this.addHost(ws, searchParams.get('host')) : this.addGuest(ws);
    if (refused) {
      ws.accept();
      ws.close(refused);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async addHost(ws, token) {
    if (!/^[\w-]{20,64}$/.test(token)) return TAKEN;
    for (let old; (old = this.host()); ) {
      // Coming back after a dropped connection is fine. Anyone else may only replace a host who has gone quiet.
      if (old.deserializeAttachment().token !== token && (await this.answers(old))) return TAKEN;
      close(old, TAKEN);
    }
    this.ctx.acceptWebSocket(ws, ['host']);
    ws.serializeAttachment({ token });
    for (const guest of this.sockets('guest')) if (guest.deserializeAttachment().token !== token) close(guest, HOST_LEFT);
    ws.send(`ok ${this.guests(token).map((g) => g.deserializeAttachment().id).join()}`);
  }

  addGuest(ws) {
    const host = this.host();
    if (!host) return NO_ROOM;
    const { token } = host.deserializeAttachment();
    if (this.guests(token).length >= MAX_GUESTS) return FULL;
    const id = crypto.randomUUID().slice(0, 8);
    this.ctx.acceptWebSocket(ws, ['guest', id]);
    ws.serializeAttachment({ id, token });
    ws.send('ok');
    send(host, `+${id}`);
  }

  // Whether a host is still there.
  answers(ws) {
    return new Promise((done) => {
      const timer = setTimeout(() => done(false), ANSWER_MS);
      const others = this.asked.get(ws);
      this.asked.set(ws, () => {
        clearTimeout(timer);
        others?.();
        done(true);
      });
      send(ws, '?');
    });
  }

  webSocketMessage(ws, text) {
    if (typeof text !== 'string' || text.length > MAX_LENGTH) return close(ws, 1009);
    const { id, token } = ws.deserializeAttachment();
    if (this.flooding(ws, id ? 50 : 1000)) return close(ws, 1008);
    if (id) {
      const host = this.host();
      if (host?.deserializeAttachment().token === token) send(host, `${id}\n${text}`);
      return;
    }
    this.asked.get(ws)?.();
    this.asked.delete(ws);
    if (text === '!') return;
    const to = (guest) => this.sockets(guest).filter((g) => g.deserializeAttachment().token === token);
    if (text[0] === '-') return to(text.slice(1)).forEach((g) => close(g, HOST_LEFT));
    const cut = text.indexOf('\n');
    if (cut < 1) return;
    const message = text.slice(cut + 1);
    for (const guest of text.slice(0, cut).split(',')) to(guest).forEach((g) => send(g, message));
  }

  // More than `perSecond` messages a second, for longer than a few seconds.
  flooding(ws, perSecond) {
    const now = Date.now();
    const r = this.recent.get(ws) ?? { count: 0, at: now };
    r.count = Math.max(0, r.count - ((now - r.at) / 1000) * perSecond) + 1;
    r.at = now;
    this.recent.set(ws, r);
    return r.count > perSecond * 5;
  }

  webSocketClose(ws, code) {
    close(ws, 1000);
    const { id, token } = ws.deserializeAttachment();
    const host = this.host();
    const same = host?.deserializeAttachment().token === token;
    if (id) return same && send(host, `-${id}`);
    // After a dropped connection the guests stay, because the host usually comes straight back.
    if (!same && GOODBYE.includes(code)) for (const guest of this.guests(token)) close(guest, HOST_LEFT);
  }
  webSocketError(ws) {
    this.webSocketClose(ws, 1006);
  }
}

function send(ws, text) {
  try {
    ws.send(text);
  } catch {} // it has just closed
}
function close(ws, code) {
  try {
    ws.close(code);
  } catch {} // already closed
}
