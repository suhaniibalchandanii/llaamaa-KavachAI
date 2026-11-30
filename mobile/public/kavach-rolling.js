class KavachRolling extends AudioWorkletProcessor {
  constructor() {
    super();
    this.window = new Float32Array(sampleRate * 4);
    this.total = 0;
    this.next = this.window.length;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.window[this.total % this.window.length] = sample;
      this.total++;
      if (this.total === this.next) {
        const start = this.total % this.window.length;
        const frame = new Float32Array(this.window.length);
        frame.set(this.window.subarray(start));
        frame.set(this.window.subarray(0, start), this.window.length - start);
        this.port.postMessage(frame, [frame.buffer]);
        this.next += sampleRate * 2;
      }
    }
    return true;
  }
}

registerProcessor('kavach-rolling', KavachRolling);
