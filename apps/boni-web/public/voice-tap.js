// What the microphone gives, handed to the page as it comes (src/voice.ts): a file of its own because an audio worklet
// runs apart from the page.
registerProcessor(
  "voice-tap",
  class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.kept = new Float32Array(1600);
      this.at = 0;
    }
    process([input]) {
      const x = input?.[0];
      if (!x) return true;
      for (let i = 0; i < x.length; i++) {
        this.kept[this.at++] = x[i];
        if (this.at < this.kept.length) continue;
        this.port.postMessage(this.kept.slice());
        this.at = 0;
      }
      return true;
    }
  },
);
