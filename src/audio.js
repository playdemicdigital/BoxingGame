// Tiny synthesised sound kit (no audio files). Must be unlocked from a tap.
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; this.crowdGain = null; }
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        const c = this.ctx = new AC();
        this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.9; this.master.connect(c.destination);
        const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; d[i] = w; last = (last + 0.02 * w) / 1.02; }
        this.noise = buf;
        // crowd bed: looped noise through a band-pass, swells on big moments
        const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.5;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
        this.crowdGain = c.createGain(); this.crowdGain.gain.value = 0.02;
        src.connect(bp); bp.connect(lp); lp.connect(this.crowdGain); this.crowdGain.connect(this.master); src.start();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) { /* audio is optional */ }
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.9; }
  burst(dur, f0, f1, gain, type = 'lowpass', q = 0.8) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t, Math.random()); src.stop(t + dur + 0.02);
  }
  tone(f0, f1, dur, gain, type = 'sine', delay = 0) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  punch(power, blocked) {
    if (!this.ctx) return;
    const k = Math.min(1, power / 12);
    if (blocked) { this.burst(0.07, 2200, 700, 0.35 + k * 0.2, 'bandpass', 1.2); this.tone(190, 90, 0.06, 0.25); return; }
    this.burst(0.09 + k * 0.06, 1500 + k * 900, 160, 0.5 + k * 0.5);
    this.tone(150 - k * 30, 42, 0.14 + k * 0.08, 0.6 + k * 0.4);
    if (k > 0.55) this.burst(0.05, 4000, 1500, 0.25, 'highpass');
  }
  swing() { this.burst(0.11, 500, 1500, 0.07, 'bandpass', 1.5); }
  thud() { this.tone(90, 35, 0.28, 0.8); this.burst(0.16, 500, 90, 0.5); }
  step() { this.burst(0.03, 900, 300, 0.03, 'bandpass', 1); }
  tick() { this.tone(880, 860, 0.07, 0.25, 'square'); }
  bell(n = 1) {
    for (let i = 0; i < n; i++) {
      const d = i * 0.32;
      this.tone(1180, 1170, 1.3, 0.32, 'sine', d); this.tone(1765, 1755, 0.9, 0.16, 'sine', d); this.tone(2950, 2940, 0.5, 0.08, 'sine', d); this.tone(590, 588, 1.0, 0.1, 'triangle', d);
    }
  }
  cheer(level = 1) {
    if (!this.crowdGain) return;
    const t = this.ctx.currentTime, g = this.crowdGain.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.02 + 0.1 * level, t + 0.25); g.linearRampToValueAtTime(0.02, t + 1.6 + level);
  }
}
