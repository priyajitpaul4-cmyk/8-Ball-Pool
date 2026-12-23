/** Every sound is synthesised with Web Audio, so there is nothing to download and it works offline. */
class GameAudio {
  private ctx: AudioContext | null = null;
  private fx!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private vol = { sound: 0.8, music: 0.35 };
  private timer = 0;
  private nextBeat = 0;
  private beat = 0;

  /** Browsers only allow audio after a gesture; call this from one. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      const comp = ctx.createDynamicsCompressor();
      comp.connect(ctx.destination);
      this.fx = ctx.createGain();
      this.music = ctx.createGain();
      this.fx.connect(comp);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2400;
      this.music.connect(lp).connect(comp);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.apply();
    }
    if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
  }
  suspend() {
    void this.ctx?.suspend();
  }

  setVolumes(sound: number, music: number) {
    this.vol = { sound, music };
    this.apply();
  }
  private apply() {
    if (!this.ctx) return;
    this.fx.gain.setTargetAtTime(this.vol.sound, this.ctx.currentTime, 0.02);
    this.music.gain.setTargetAtTime(this.vol.music * 0.5, this.ctx.currentTime, 0.1);
    if (this.vol.music > 0 && !this.timer) {
      this.nextBeat = this.ctx.currentTime + 0.1;
      this.timer = window.setInterval(() => this.schedule(), 200);
    } else if (this.vol.music === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
  }

  private tone(f: number, dur: number, gain: number, type: OscillatorType = 'sine', at = 0, slide = 1, out = this.fx) {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private hiss(freq: number, q: number, dur: number, gain: number, at = 0, type: BiquadFilterType = 'bandpass', out = this.fx) {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 0.7);
    s.stop(t + dur + 0.02);
  }

  private lastHit = 0;
  private hitsNow = 0;
  /** Phenolic click: short, bright, louder and sharper with impact speed. */
  hit(speed: number) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHit > 0.03) this.hitsNow = 0;
    this.lastHit = now;
    if (this.hitsNow++ > 5) return;
    const v = Math.min(1, speed / 5);
    const g = 0.05 + 0.55 * Math.pow(v, 0.8);
    const f = 2300 + 900 * v + Math.random() * 180;
    this.tone(f, 0.035 + 0.02 * v, g * 0.6, 'sine');
    this.tone(f * 1.83, 0.02, g * 0.35, 'sine');
    this.hiss(5200, 0.9, 0.014, g * 0.6);
  }
  cushion(speed: number) {
    if (!this.ctx) return;
    const v = Math.min(1, speed / 4);
    if (v < 0.03) return;
    this.tone(125, 0.13, 0.4 * v + 0.03, 'sine', 0, 0.6);
    this.hiss(420, 0.8, 0.07, 0.3 * v);
  }
  strike(speed: number) {
    if (!this.ctx) return;
    const v = Math.min(1, speed / 8);
    this.tone(720, 0.045, 0.25 + 0.3 * v, 'triangle', 0, 0.55);
    this.hiss(1900, 1.1, 0.03, 0.25 + 0.35 * v);
  }
  pocket(speed: number) {
    if (!this.ctx) return;
    const v = Math.min(1, 0.35 + speed / 4);
    this.hiss(300, 0.7, 0.13, 0.5 * v);
    this.tone(155, 0.17, 0.5 * v, 'sine', 0.02, 0.5);
    // Rolling away down the return
    for (let i = 0; i < 4; i++) this.tone(620 - i * 60, 0.05, 0.07 * v, 'triangle', 0.16 + i * 0.085 + Math.random() * 0.02);
  }
  click() {
    if (!this.ctx) return;
    this.tone(1250, 0.03, 0.09, 'triangle');
  }
  tick() {
    if (this.ctx) this.tone(1800, 0.03, 0.12, 'square');
  }
  foul() {
    if (!this.ctx) return;
    this.tone(233, 0.22, 0.2, 'triangle');
    this.tone(175, 0.34, 0.2, 'triangle', 0.15);
  }
  good() {
    if (!this.ctx) return;
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.24, 0.13, 'triangle', i * 0.07));
  }
  win() {
    if (!this.ctx) return;
    [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.55, 0.16, 'triangle', i * 0.12));
    [523, 659, 784].forEach((f) => this.tone(f, 1.5, 0.09, 'sine', 0.62));
  }
  lose() {
    if (!this.ctx) return;
    [392, 349, 311, 262].forEach((f, i) => this.tone(f, 0.5, 0.13, 'triangle', i * 0.19));
  }

  /** A slow lounge loop: electric-piano sevenths, upright bass and brushed hats. */
  private schedule() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const spb = 60 / 78;
    if (this.nextBeat < c.currentTime) this.nextBeat = c.currentTime + 0.05;
    const chords = [
      [62, 65, 69, 72], [67, 71, 74, 77], [60, 64, 67, 71], [57, 60, 64, 67],
      [62, 65, 69, 72], [64, 68, 71, 74], [57, 60, 64, 67], [55, 59, 62, 65],
    ];
    const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
    while (this.nextBeat < c.currentTime + 0.6) {
      const at = this.nextBeat - c.currentTime;
      const bar = Math.floor(this.beat / 4) % chords.length;
      const b = this.beat % 4;
      const ch = chords[bar];
      const root = ch[0] - 24;
      const walk = [root, root + 7, root + 12, chords[(bar + 1) % chords.length][0] - 25][b];
      this.tone(hz(walk), spb * 0.9, 0.34, 'triangle', at, 1, this.music);
      if (b === 0 || (b === 2 && bar % 2)) {
        const late = b === 2 ? spb / 3 : 0;
        for (const n of ch) {
          this.tone(hz(n), spb * 2.6, 0.075, 'sine', at + late, 1, this.music);
          this.tone(hz(n) * 2, spb * 1.2, 0.018, 'sine', at + late, 1, this.music);
        }
      }
      this.hiss(6500, 0.6, b % 2 ? 0.16 : 0.07, b % 2 ? 0.07 : 0.035, at, 'highpass', this.music);
      if (b % 2) this.hiss(6500, 0.6, 0.05, 0.03, at + (spb * 2) / 3, 'highpass', this.music);
      if (Math.random() < 0.22) this.tone(hz(ch[Math.floor(Math.random() * 4)] + 12), 0.7, 0.05, 'sine', at + (Math.random() < 0.5 ? (spb * 2) / 3 : 0), 1, this.music);
      this.nextBeat += spb;
      this.beat++;
    }
  }
}
export const audio = new GameAudio();
