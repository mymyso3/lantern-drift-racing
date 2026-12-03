// All sound is synthesised with WebAudio — no audio files, no network.
// Engine hum follows speed, plus drift screech, nitro whoosh, lap chime,
// countdown beeps and a finish fanfare. M toggles mute.
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.driftGain = null;
    this.driftSrc = null;
    this.started = false;
  }

  // Must be called from a user gesture (click / keypress).
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.started = true;

    // Engine: two detuned saws through a lowpass, gain follows speed.
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 900;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start();
    this.engineOsc2.start();

    // Drift screech: looped noise through a bandpass.
    const len = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.driftSrc = this.ctx.createBufferSource();
    this.driftSrc.buffer = buf;
    this.driftSrc.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 2.5;
    this.driftGain = this.ctx.createGain();
    this.driftGain.gain.value = 0;
    this.driftSrc.connect(bp);
    bp.connect(this.driftGain);
    this.driftGain.connect(this.ctx.destination);
    this.driftSrc.start();
  }

  setEngine(speed01, drifting, racing) {
    if (!this.ctx || this.muted) {
      if (this.engineGain) this.engineGain.gain.value = 0;
      if (this.driftGain) this.driftGain.gain.value = 0;
      return;
    }
    const t = this.ctx.currentTime;
    const target = racing ? 0.05 + 0.075 * speed01 : 0;
    this.engineGain.gain.setTargetAtTime(target, t, 0.08);
    const f = 62 + speed01 * 175;
    this.engineOsc.frequency.setTargetAtTime(f, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(f * 1.5 + 3, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(500 + speed01 * 1600, t, 0.1);
    this.driftGain.gain.setTargetAtTime(drifting && racing ? 0.06 : 0, t, 0.05);
  }

  tone(freq, dur, type, vol, when = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  beep(final) {
    this.tone(final ? 880 : 440, final ? 0.5 : 0.18, 'sine', 0.22);
  }

  chime() {
    this.tone(660, 0.16, 'sine', 0.2);
    this.tone(880, 0.22, 'sine', 0.2, 0.12);
    this.tone(1320, 0.3, 'sine', 0.16, 0.24);
  }

  fanfare() {
    const notes = [523, 659, 784, 1047, 784, 1047];
    notes.forEach((n, i) => this.tone(n, 0.28, 'triangle', 0.22, i * 0.16));
  }

  nitro() {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const len = this.ctx.sampleRate * 0.7;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(500, t0);
    bp.frequency.exponentialRampToValueAtTime(3200, t0 + 0.6);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.7);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(t0);
  }

  thud() {
    this.tone(90, 0.16, 'sine', 0.3);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.setEngine(0, false, false);
    return this.muted;
  }
}
