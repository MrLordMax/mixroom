// Connections through MixRoom's own room server (the code is in server/). They look like PeerJS connections to room.js.
// The server only passes messages on, over an ordinary secure web connection, which hardly any network blocks.
(() => {
  const SERVER = 'wss://mixroom.mixroom-server.workers.dev';
  const ANSWER_MS = 4000;
  const AVOID_MS = 60_000; // where the server seems to be blocked, don't wait for it again for this long
  const MAX_WAITING = 500; // messages kept while the host's connection is being restored
  const GOODBYE = 4010;
  // Close codes, turned into the names PeerJS uses.
  const REASONS = { 4001: 'unavailable-id', 4003: 'full', 4004: 'peer-unavailable' };

  let avoidUntil = 0;
  let worked = false; // whether the server has ever answered on this network

  class Emitter {
    listeners = {};
    on(name, fn) {
      (this.listeners[name] ??= []).push(fn);
    }
    emit(name, x) {
      for (const fn of this.listeners[name] ?? []) fn(x);
    }
  }

  // Resolves once the server says "ok". Later messages go to `line.receive` and a later close to `line.dropped`.
  function open(line, path) {
    return new Promise((ok, fail) => {
      const stop = (type) => {
        clearTimeout(timer);
        fail(Object.assign(new Error(`Room server: ${type}`), { type, full: type === 'full' }));
      };
      const ws = new WebSocket(`${SERVER}/v1/${path}`);
      const timer = setTimeout(() => {
        if (!worked) avoidUntil = Date.now() + AVOID_MS;
        stop('unreachable');
        ws.close();
      }, ANSWER_MS);
      let ready = false;
      ws.onmessage = ({ data }) => {
        if (ready) return line.receive(data);
        ready = worked = true;
        clearTimeout(timer);
        line.ws = ws;
        ok(data.slice(3));
      };
      ws.onclose = ({ code }) => {
        if (!ready) stop(REASONS[code] ?? 'unreachable');
        else if (line.ws === ws) line.dropped();
      };
    });
  }

  // ---- guest ----

  class Link extends Emitter {
    get open() {
      return this.ws?.readyState === WebSocket.OPEN;
    }
    receive(text) {
      this.emit('data', text);
    }
    dropped() {
      this.emit('close');
    }
    send(text) {
      if (this.open) this.ws.send(text);
    }
    close() {
      this.ws?.close(GOODBYE);
    }
  }

  // ---- host ----

  // One guest, as the host sees them.
  class Guest extends Emitter {
    open = true;
    constructor(host, id) {
      super();
      this.host = host;
      this.id = id;
      this.dataChannel = host.ws; // for its bufferedAmount
    }
    send(text) {
      if (this.open) this.host.sendTo([this], text);
    }
    close() {
      if (this.open) this.host.write(`-${this.id}`);
      this.gone();
    }
    gone() {
      if (!this.open) return;
      this.open = false;
      this.host.guests.delete(this.id);
      this.emit('close');
    }
  }

  class Host extends Emitter {
    guests = new Map();
    waiting = [];
    token = crypto.randomUUID(); // shows the server it is the same host after a dropped connection

    receive(text) {
      if (text === '?') return this.ws.send('!');
      if (text[0] === '+') {
        const guest = new Guest(this, text.slice(1));
        this.guests.set(guest.id, guest);
        return this.emit('connection', guest);
      }
      if (text[0] === '-') return this.guests.get(text.slice(1))?.gone();
      const cut = text.indexOf('\n');
      this.guests.get(text.slice(0, cut))?.emit('data', text.slice(cut + 1));
    }

    // One message to several guests costs the same as to one.
    sendTo(guests, text) {
      this.write(`${guests.map((g) => g.id).join()}\n${text}`);
    }
    write(text) {
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(text);
      else if (this.waiting.length < MAX_WAITING) this.waiting.push(text);
    }

    // The connection was lost. The guests are still with the server, so carry on as soon as it is back.
    async dropped() {
      for (let pause = 0; !this.ended; pause = Math.min(5000, pause + 1000)) {
        await new Promise((r) => setTimeout(r, pause));
        if (this.ended) return;
        try {
          const still = (await open(this, `${this.code}?host=${this.token}`)).split(',');
          if (this.ended) return this.ws.close(GOODBYE);
          for (const g of [...this.guests.values()]) {
            g.dataChannel = this.ws;
            if (!still.includes(g.id)) g.gone();
          }
          for (const text of this.waiting.splice(0)) this.write(text);
          return;
        } catch (e) {
          if (e.type === 'unavailable-id') {
            this.ended = true;
            this.emit('lost'); // someone took over in the meantime
          }
        }
      }
    }

    destroy() {
      this.ended = true;
      this.ws?.close(GOODBYE);
    }
  }

  const avoided = () => Object.assign(new Error('The room server is not answering.'), { type: 'unreachable' });

  globalThis.MixCloud = {
    // Becomes the host of `code`. Fails with type "unavailable-id" if it has one, or "unreachable".
    async host(code) {
      if (Date.now() < avoidUntil) throw avoided();
      const host = new Host();
      host.code = code;
      await open(host, `${code}?host=${host.token}`);
      return host;
    },
    // Connects to the host of `code`. Fails with type "peer-unavailable" if there is none, or "unreachable".
    async join(code) {
      if (Date.now() < avoidUntil) throw avoided();
      const link = new Link();
      await open(link, code);
      return link;
    },
  };
})();
