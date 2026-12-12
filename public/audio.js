/**
 * Procedural Web Audio API Synth & SFX Engine (zero external audio files).
 * Driven directly by Department 4 (Audio, Particles & VFX) compiled spec.
 */

const SCALE_INTERVALS = {
  cyber_minor: [0, 3, 5, 7, 10, 12, 15, 19],
  pentatonic: [0, 2, 4, 7, 9, 12, 14, 16],
  phrygian: [0, 1, 3, 5, 7, 8, 10, 12],
  lydian: [0, 2, 4, 6, 7, 9, 11, 12],
  dorian: [0, 2, 3, 5, 7, 9, 10, 12],
};

function semiToHz(rootHz, semi) {
  return rootHz * Math.pow(2, semi / 12);
}

export class GameAudioSynth {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = false;
    this.timer = null;
    this.step = 0;
    this.spec = {
      bpm: 132,
      scale: "cyber_minor",
      root_hz: 110,
      lead_wave: "sawtooth",
      bass_wave: "square",
      laser_hz: 700,
      pickup_hz: 1000,
      explosion_decay: 0.35,
    };
  }

  #ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.24;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return true;
  }

  updateSpec(audioSpec) {
    if (!audioSpec) return;
    this.spec = { ...this.spec, ...audioSpec };
    if (this.enabled) {
      this.#restartSequencer();
    }
  }

  setEnabled(nextEnabled) {
    this.enabled = Boolean(nextEnabled);
    if (this.enabled) {
      if (!this.#ensureContext()) {
        this.enabled = false;
        return false;
      }
      this.#restartSequencer();
    } else {
      this.#stopSequencer();
    }
    return this.enabled;
  }

  #stopSequencer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  #restartSequencer() {
    this.#stopSequencer();
    const bpm = Math.max(90, Math.min(180, Number(this.spec.bpm) || 132));
    const stepMs = Math.round((60 / bpm / 2) * 1000);
    this.timer = setInterval(() => this.#tickSequencer(), stepMs);
  }

  #tickSequencer() {
    if (!this.enabled || !this.ctx || !this.master || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const intervals = SCALE_INTERVALS[this.spec.scale] || SCALE_INTERVALS.cyber_minor;
    const root = Number(this.spec.root_hz) || 110;

    // Driving bass pulse on every 2nd step
    if (this.step % 2 === 0) {
      const bassIdx = (this.step >> 2) % 4 === 3 ? 3 : (this.step >> 2) % 2 === 1 ? 2 : 0;
      const bassHz = semiToHz(root * 0.5, intervals[bassIdx % intervals.length]);
      this.#tone(this.spec.bass_wave || "triangle", bassHz, now, 0.14, 0.22, 420);
    }

    // Melodic synth arp
    const pattern = [0, 2, 4, 5, 3, 4, 6, 4];
    const semi = intervals[pattern[this.step % pattern.length] % intervals.length];
    const leadHz = semiToHz(root * 2, semi);
    if (this.step % 4 !== 3) {
      this.#tone(this.spec.lead_wave || "sawtooth", leadHz, now, 0.11, 0.085, 1600);
    }

    // Crisp hi-hat tick
    if (this.step % 2 === 1) {
      this.#noise(now, 0.03, 0.035, 5200);
    }

    this.step = (this.step + 1) % 32;
  }

  #tone(type, freq, startTime, duration, peakGain, filterHz = 2400) {
    if (!this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const filt = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freq), startTime);
    filt.type = "lowpass";
    filt.frequency.setValueAtTime(filterHz, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(filt);
    filt.connect(gain);
    gain.connect(this.master);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  #noise(startTime, duration, peakGain, highpassHz = 1200) {
    if (!this.ctx || !this.master) return;
    const frames = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = "highpass";
    filt.frequency.setValueAtTime(highpassHz, startTime);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    src.connect(filt);
    filt.connect(gain);
    gain.connect(this.master);
    src.start(startTime);
  }

  playLaser() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const startHz = Number(this.spec.laser_hz) || 720;
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(startHz * 0.24, now + 0.11);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playPickup() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const base = Number(this.spec.pickup_hz) || 960;
    this.#tone("triangle", base, now, 0.1, 0.16, 4000);
    this.#tone("sine", base * 1.25, now + 0.06, 0.15, 0.15, 4500);
  }

  playBoost() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.24);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playExplosion() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const decay = Math.max(0.18, Math.min(0.65, Number(this.spec.explosion_decay) || 0.35));
    this.#noise(now, decay, 0.24, 180);
    this.#tone("sine", 95, now, decay * 0.8, 0.22, 320);
  }

  playModMorph() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    [330, 440, 554, 659, 880].forEach((hz, idx) => {
      this.#tone("triangle", hz, now + idx * 0.045, 0.18, 0.14, 3800);
    });
  }
}
