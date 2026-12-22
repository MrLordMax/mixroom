// Runs on the audio thread, so no audio is lost while the page is busy.
registerProcessor(
  'mixroom-recorder',
  class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.size = 2048;
      this.fill = 0;
      this.data = null;
    }
    process([input]) {
      this.data ??= [0, 1, 2].map(() => new Float32Array(this.size));
      for (let c = 0; c < 3; c++) if (input[c]) this.data[c].set(input[c], this.fill);
      this.fill += 128;
      if (this.fill === this.size) {
        this.port.postMessage(this.data, this.data.map((d) => d.buffer));
        this.data = null;
        this.fill = 0;
      }
      return true;
    }
  }
);
