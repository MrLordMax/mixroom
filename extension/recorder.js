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
        // The time is that of the last sample, on the same clock as everything that is scheduled.
        this.port.postMessage([...this.data, (currentFrame + 128) / sampleRate], this.data.map((d) => d.buffer));
        this.data = null;
        this.fill = 0;
      }
      return true;
    }
  }
);
