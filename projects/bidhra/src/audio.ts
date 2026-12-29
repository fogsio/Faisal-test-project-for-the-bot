// Gentle generated music loop and soft sound effects, made with the Web Audio API.
// No audio files are downloaded; everything is synthesised on the device.

export type SfxName =
  | 'plant'
  | 'water'
  | 'harvest'
  | 'coin'
  | 'buy'
  | 'error'
  | 'achievement'
  | 'level'
  | 'tap';

// F major pentatonic scale, soft and calm.
const MELODY: number[] = [349.23, 392.0, 440.0, 523.25, 587.33, 698.46];
const BASS: number[] = [87.31, 110.0, 130.81, 98.0];
const MELODY_PATTERN: number[] = [
  0, 2, 3, 2, 1, 3, 4, 3, 2, 4, 5, 4, 3, 2, 1, 2, 0, 2, 3, 5, 4, 3, 2, 3, 1, 2, 4, 3, 2, 1, 0, -1,
];
const STEP_SECONDS = 0.42;

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private nextTime = 0;
  private step = 0;
  private muted = false;

  get isMuted(): boolean {
    return this.muted;
  }

  /** Call from a user gesture (tap / key). Safe to call many times. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(ctx.destination);
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0.16;
      this.musicGain.connect(this.master);
      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = 0.5;
      this.sfxGain.connect(this.master);

      // One second of white noise for water and soft percussion.
      const len = Math.floor(ctx.sampleRate * 1);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      this.noise = buf;

      this.nextTime = ctx.currentTime + 0.1;
      window.setInterval(() => this.schedule(), 220);
      if (ctx.state === 'suspended') void ctx.resume();
      this.schedule();
    } catch {
      this.ctx = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, now, 0.05);
    }
  }

  private tone(
    dest: AudioNode,
    freq: number,
    start: number,
    dur: number,
    type: OscillatorType,
    peak: number,
    slideTo?: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + dur);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  private noiseBurst(start: number, dur: number, freq: number, q: number, peak: number, dest: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, start);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(start);
    src.stop(start + dur + 0.05);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    if (ctx.state !== 'running') {
      if (ctx.state === 'suspended') void ctx.resume();
      return;
    }
    const horizon = ctx.currentTime + 0.7;
    // If the device slept, jump forward instead of flooding the output.
    if (this.nextTime < ctx.currentTime - 1) this.nextTime = ctx.currentTime + 0.1;
    while (this.nextTime < horizon) {
      this.playStep(this.step, this.nextTime);
      this.step = (this.step + 1) % MELODY_PATTERN.length;
      this.nextTime += STEP_SECONDS;
    }
  }

  private playStep(step: number, at: number): void {
    if (!this.musicGain) return;
    const note = MELODY_PATTERN[step];
    if (note >= 0) {
      this.tone(this.musicGain, MELODY[note], at, 1.15, 'triangle', 0.2);
      this.tone(this.musicGain, MELODY[note] * 2, at + 0.02, 0.5, 'sine', 0.05);
    }
    if (step % 8 === 0) {
      const bass = BASS[(step / 8) % BASS.length];
      this.tone(this.musicGain, bass, at, 2.6, 'sine', 0.3);
      this.tone(this.musicGain, bass * 2, at + 0.3, 1.6, 'sine', 0.08);
      // Soft chord to keep the loop warm.
      this.tone(this.musicGain, bass * 3, at + 0.15, 2.2, 'triangle', 0.06);
    }
    if (step % 4 === 2) this.noiseBurst(at, 0.08, 5200, 1.2, 0.035, this.musicGain);
  }

  /** Plays a short effect. Does nothing before unlock() or while muted. */
  sfx(name: SfxName): void {
    const ctx = this.ctx;
    const dest = this.sfxGain;
    if (!ctx || !dest || this.muted || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    switch (name) {
      case 'plant':
        this.tone(dest, 520, t, 0.12, 'sine', 0.25, 760);
        this.noiseBurst(t, 0.1, 700, 1, 0.12, dest);
        break;
      case 'water':
        this.noiseBurst(t, 0.28, 900, 0.8, 0.22, dest);
        this.tone(dest, 320, t + 0.02, 0.18, 'sine', 0.1, 420);
        break;
      case 'harvest':
        this.tone(dest, 659.25, t, 0.14, 'triangle', 0.24);
        this.tone(dest, 880, t + 0.09, 0.2, 'triangle', 0.22);
        break;
      case 'coin':
        this.tone(dest, 987.77, t, 0.09, 'square', 0.1);
        this.tone(dest, 1318.51, t + 0.07, 0.16, 'square', 0.08);
        break;
      case 'buy':
        this.tone(dest, 196, t, 0.16, 'sine', 0.3, 262);
        this.tone(dest, 659.25, t + 0.1, 0.18, 'triangle', 0.2);
        this.tone(dest, 987.77, t + 0.18, 0.22, 'triangle', 0.18);
        break;
      case 'error':
        this.tone(dest, 155, t, 0.18, 'sawtooth', 0.12, 120);
        break;
      case 'achievement':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(dest, f, t + i * 0.09, 0.34, 'triangle', 0.24));
        break;
      case 'level':
        [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(dest, f, t + i * 0.08, 0.4, 'triangle', 0.26));
        break;
      case 'tap':
      default:
        this.tone(dest, 420, t, 0.06, 'sine', 0.12);
        break;
    }
  }
}
