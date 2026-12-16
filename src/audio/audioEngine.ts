export const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

export const BGM_LOOP_STEPS = 64; // 64 steps × 188ms ≈ 12.03s full verse + chorus arc
export const BGM_STEP_MS = 188;
export const MAX_ACTIVE_VOICES = 20;
const MAX_BGM_VOICES = 8;
const MAX_SFX_VOICES = 12;

// 64-step Japanese Yo/Hirajoshi-flavored pentatonic progression (4 × 16-step sections: A, A', B chorus, C climax/release)
const BGM_BASS_64: readonly number[] = [
  // A (quiet night-market groove: A2 - C3 - D3 - E3)
  110.0, 0, 110.0, 0, 130.81, 0, 130.81, 0, 146.83, 0, 146.83, 0, 164.81, 0, 130.81, 0,
  // A' (walking pulse)
  110.0, 0, 164.81, 0, 130.81, 0, 196.0, 0, 146.83, 0, 220.0, 0, 164.81, 0, 146.83, 0,
  // B (chorus lift: F2/G2 -> A2 -> C3)
  98.0, 0, 146.83, 98.0, 110.0, 0, 164.81, 110.0, 130.81, 0, 196.0, 130.81, 146.83, 0, 164.81, 0,
  // C (high climax -> resolution down to G2)
  164.81, 0, 220.0, 164.81, 146.83, 0, 196.0, 146.83, 130.81, 0, 146.83, 0, 98.0, 0, 110.0, 0,
];

// Shakuhachi / shinobue pentatonic lead melody (0 = rest / breathing space)
const BGM_MELODY_64: readonly number[] = [
  // A: gentle theme
  440.0, 0, 523.25, 0, 587.33, 659.25, 0, 523.25, 587.33, 0, 440.0, 0, 392.0, 440.0, 0, 0,
  // A': rising response
  523.25, 0, 587.33, 659.25, 783.99, 0, 659.25, 587.33, 659.25, 0, 783.99, 880.0, 783.99, 0, 659.25, 0,
  // B: soaring chorus
  880.0, 0, 783.99, 880.0, 1046.5, 0, 880.0, 783.99, 659.25, 783.99, 880.0, 0, 783.99, 659.25, 587.33, 0,
  // C: shrine lantern cadence
  1046.5, 880.0, 783.99, 0, 880.0, 783.99, 659.25, 587.33, 523.25, 0, 587.33, 659.25, 440.0, 0, 0, 0,
];

// Soft fifths/fourths pad roots every 8 steps
const BGM_PAD_HZ: readonly number[] = [220.0, 261.63, 293.66, 329.63, 293.66, 329.63, 392.0, 220.0];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private bgmVoices = 0;
  private sfxVoices = 0;
  private lastShootAt = 0;
  private lastHitAt = 0;
  private lastPickupAt = 0;
  private pickupCombo = 0;

  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmPlaying = false;
  private bossDrumsEnabled = false;
  private suspended = false;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  getMaxActiveVoices(): number {
    return MAX_ACTIVE_VOICES;
  }

  getBgmLoopSteps(): number {
    return BGM_LOOP_STEPS;
  }

  getActiveVoiceCount(): number {
    return this.bgmVoices + this.sfxVoices;
  }

  unlock(): void {
    if (this.muted || typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        this.ctx = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (!this.noiseBuffer && this.ctx) {
      try {
        const len = Math.floor(this.ctx.sampleRate * 0.25);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          ch[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buf;
      } catch {
        this.noiseBuffer = null;
      }
    }

    if (this.bgmPlaying && this.bgmTimer === null) {
      this.startBgmLoop();
    }
  }

  private playFilteredTone(opts: {
    channel: 'bgm' | 'sfx';
    freqStart: number;
    freqEnd: number;
    duration: number;
    type: OscillatorType;
    volume: number;
    attack?: number;
    filterType?: BiquadFilterType;
    filterFreq?: number;
    filterQ?: number;
  }): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (this.bgmVoices + this.sfxVoices >= MAX_ACTIVE_VOICES) return;
    if (opts.channel === 'bgm' && this.bgmVoices >= MAX_BGM_VOICES) return;
    if (opts.channel === 'sfx' && this.sfxVoices >= MAX_SFX_VOICES) return;

    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      const attack = Math.min(opts.duration * 0.35, opts.attack ?? 0.008);

      osc.type = opts.type;
      osc.frequency.setValueAtTime(Math.max(30, opts.freqStart), now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), now + opts.duration);

      filter.type = opts.filterType ?? 'lowpass';
      filter.frequency.setValueAtTime(opts.filterFreq ?? 2400, now);
      filter.Q.setValueAtTime(opts.filterQ ?? 0.9, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(opts.volume, now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + opts.duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      if (opts.channel === 'bgm') this.bgmVoices += 1;
      else this.sfxVoices += 1;

      osc.onended = () => {
        if (opts.channel === 'bgm') this.bgmVoices = Math.max(0, this.bgmVoices - 1);
        else this.sfxVoices = Math.max(0, this.sfxVoices - 1);
        osc.disconnect();
        filter.disconnect();
        gain.disconnect();
      };
      osc.start(now);
      osc.stop(now + opts.duration + 0.015);
    } catch {
      // Ignore audio failures
    }
  }

  private playNoiseBurst(opts: {
    channel: 'bgm' | 'sfx';
    duration: number;
    volume: number;
    filterType: BiquadFilterType;
    filterFreq: number;
    filterQ?: number;
  }): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) return;
    if (this.bgmVoices + this.sfxVoices >= MAX_ACTIVE_VOICES) return;
    if (opts.channel === 'bgm' && this.bgmVoices >= MAX_BGM_VOICES) return;
    if (opts.channel === 'sfx' && this.sfxVoices >= MAX_SFX_VOICES) return;

    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = opts.filterType;
      filter.frequency.setValueAtTime(opts.filterFreq, now);
      filter.Q.setValueAtTime(opts.filterQ ?? 1.2, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(opts.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + opts.duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      if (opts.channel === 'bgm') this.bgmVoices += 1;
      else this.sfxVoices += 1;

      src.onended = () => {
        if (opts.channel === 'bgm') this.bgmVoices = Math.max(0, this.bgmVoices - 1);
        else this.sfxVoices = Math.max(0, this.sfxVoices - 1);
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      };
      src.start(now);
      src.stop(now + opts.duration + 0.01);
    } catch {
      // Ignore audio failures
    }
  }

  private playTaikoHit(strong: boolean): void {
    this.playFilteredTone({
      channel: 'bgm',
      freqStart: strong ? 128 : 155,
      freqEnd: strong ? 44 : 58,
      duration: strong ? 0.17 : 0.11,
      type: 'sine',
      volume: strong ? 0.075 : 0.045,
      attack: 0.004,
      filterType: 'lowpass',
      filterFreq: 420,
    });
    this.playNoiseBurst({
      channel: 'bgm',
      duration: strong ? 0.055 : 0.032,
      volume: strong ? 0.035 : 0.018,
      filterType: 'bandpass',
      filterFreq: strong ? 520 : 1200,
      filterQ: 1.5,
    });
  }

  private playHyoshigiClack(): void {
    this.playNoiseBurst({
      channel: 'bgm',
      duration: 0.032,
      volume: 0.024,
      filterType: 'bandpass',
      filterFreq: 2150,
      filterQ: 4.0,
    });
  }

  playShoot(): void {
    const now = performance.now();
    if (now - this.lastShootAt < 90) return;
    this.lastShootAt = now;
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 690,
      freqEnd: 340,
      duration: 0.06,
      type: 'triangle',
      volume: 0.028,
      filterFreq: 1850,
    });
    this.playNoiseBurst({
      channel: 'sfx',
      duration: 0.03,
      volume: 0.014,
      filterType: 'highpass',
      filterFreq: 2400,
    });
  }

  playDash(): void {
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 480,
      freqEnd: 155,
      duration: 0.14,
      type: 'triangle',
      volume: 0.065,
      filterFreq: 1600,
    });
    this.playNoiseBurst({
      channel: 'sfx',
      duration: 0.12,
      volume: 0.04,
      filterType: 'bandpass',
      filterFreq: 1400,
      filterQ: 0.8,
    });
  }

  playHit(): void {
    const now = performance.now();
    if (now - this.lastHitAt < 75) return;
    this.lastHitAt = now;
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 240,
      freqEnd: 92,
      duration: 0.065,
      type: 'triangle',
      volume: 0.036,
      filterFreq: 900,
    });
    this.playNoiseBurst({
      channel: 'sfx',
      duration: 0.035,
      volume: 0.024,
      filterType: 'bandpass',
      filterFreq: 1500,
      filterQ: 1.4,
    });
  }

  playPickup(simCombo?: number): void {
    const now = performance.now();
    if (now - this.lastPickupAt < 45) return;
    if (typeof simCombo === 'number') {
      this.pickupCombo = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, simCombo));
    } else if (now - this.lastPickupAt < 600) {
      this.pickupCombo = Math.min(PENTATONIC_HZ.length - 1, this.pickupCombo + 1);
    } else {
      this.pickupCombo = 0;
    }
    this.lastPickupAt = now;
    const freq = PENTATONIC_HZ[this.pickupCombo] ?? 523.25;
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: freq,
      freqEnd: freq * 1.15,
      duration: 0.095,
      type: 'sine',
      volume: 0.042,
      filterFreq: 3200,
    });
  }

  playLevelUp(): void {
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 523.25,
      freqEnd: 783.99,
      duration: 0.16,
      type: 'triangle',
      volume: 0.06,
      filterFreq: 2600,
    });
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 659.25,
      freqEnd: 1046.5,
      duration: 0.24,
      type: 'sine',
      volume: 0.06,
      filterFreq: 3000,
    });
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 1046.5,
      freqEnd: 1567.98,
      duration: 0.3,
      type: 'sine',
      volume: 0.05,
      filterFreq: 3400,
    });
  }

  playHurt(): void {
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 195,
      freqEnd: 65,
      duration: 0.18,
      type: 'sawtooth',
      volume: 0.06,
      filterFreq: 680,
      filterQ: 1.5,
    });
    this.playNoiseBurst({
      channel: 'sfx',
      duration: 0.09,
      volume: 0.036,
      filterType: 'lowpass',
      filterFreq: 950,
    });
  }

  playBossAlert(): void {
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 118,
      freqEnd: 54,
      duration: 0.38,
      type: 'sawtooth',
      volume: 0.08,
      filterFreq: 480,
    });
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 330,
      freqEnd: 220,
      duration: 0.34,
      type: 'triangle',
      volume: 0.055,
      filterFreq: 1400,
    });
    this.playNoiseBurst({
      channel: 'sfx',
      duration: 0.18,
      volume: 0.045,
      filterType: 'lowpass',
      filterFreq: 650,
    });
  }

  playPerfectDodge(): void {
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 987.77,
      freqEnd: 1567.98,
      duration: 0.24,
      type: 'sine',
      volume: 0.07,
      filterFreq: 3600,
    });
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 170,
      freqEnd: 58,
      duration: 0.24,
      type: 'triangle',
      volume: 0.065,
      filterFreq: 800,
    });
    this.playNoiseBurst({
      channel: 'sfx',
      duration: 0.14,
      volume: 0.032,
      filterType: 'highpass',
      filterFreq: 2200,
    });
  }

  playUltimate(): void {
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 220,
      freqEnd: 880,
      duration: 0.34,
      type: 'sawtooth',
      volume: 0.065,
      filterFreq: 1500,
    });
    this.playFilteredTone({
      channel: 'sfx',
      freqStart: 659.25,
      freqEnd: 1318.5,
      duration: 0.36,
      type: 'triangle',
      volume: 0.058,
      filterFreq: 2800,
    });
    this.playNoiseBurst({
      channel: 'sfx',
      duration: 0.22,
      volume: 0.045,
      filterType: 'bandpass',
      filterFreq: 1100,
      filterQ: 0.9,
    });
  }

  startBgm(): void {
    this.bgmPlaying = true;
    this.startBgmLoop();
  }

  stopBgm(): void {
    this.bgmPlaying = false;
    if (this.bgmTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  setBossMode(active: boolean): void {
    this.bossDrumsEnabled = active;
  }

  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    if (!this.ctx) return;
    if (suspended) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (!this.muted && this.bgmPlaying && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  isSuspended(): boolean {
    return this.suspended;
  }

  private startBgmLoop(): void {
    if (typeof window === 'undefined' || this.bgmTimer !== null) return;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    this.bgmTimer = window.setInterval(() => {
      if (this.suspended || !this.bgmPlaying || this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const step = this.bgmStep++ % BGM_LOOP_STEPS;
      const bass = BGM_BASS_64[step] ?? 0;
      const mel = BGM_MELODY_64[step] ?? 0;
      const inChorus = step >= 32;

      // Pluck shamisen-like bass
      if (bass > 0) {
        this.playFilteredTone({
          channel: 'bgm',
          freqStart: bass * (this.bossDrumsEnabled ? 1.03 : 1),
          freqEnd: bass * 0.985,
          duration: 0.175,
          type: 'triangle',
          volume: this.bossDrumsEnabled ? 0.032 : 0.026,
          attack: 0.005,
          filterFreq: this.bossDrumsEnabled ? 960 : 720,
        });
      }

      // Soft warm chord pad every 8 steps
      if (step % 8 === 0) {
        const padHz = BGM_PAD_HZ[Math.floor(step / 8) % BGM_PAD_HZ.length]!;
        this.playFilteredTone({
          channel: 'bgm',
          freqStart: padHz,
          freqEnd: padHz,
          duration: 0.95,
          type: 'sine',
          volume: 0.014,
          attack: 0.08,
          filterFreq: 1100,
        });
      }

      // Shakuhachi / Shinobue lead melody with gentle breath attack
      if (mel > 0) {
        this.playFilteredTone({
          channel: 'bgm',
          freqStart: mel * 0.992,
          freqEnd: mel,
          duration: inChorus ? 0.24 : 0.2,
          type: 'sine',
          volume: inChorus ? 0.025 : 0.02,
          attack: 0.022,
          filterFreq: 2400,
        });
      }

      // Percussion: subtle wood-block pulse in chorus, intense Taiko + Hyoshigi in Boss mode
      if (this.bossDrumsEnabled) {
        if (step % 4 === 0) this.playTaikoHit(true);
        else if (step % 4 === 2) this.playTaikoHit(false);
        if (step % 2 === 1) this.playHyoshigiClack();
      } else if (inChorus && step % 4 === 0) {
        this.playTaikoHit(false);
      }
    }, BGM_STEP_MS);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  destroy(): void {
    this.stopBgm();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
