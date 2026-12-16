export const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
const BGM_BASS_HZ = [110, 110, 130.81, 146.83, 164.81, 146.83, 130.81, 98.0];
const BGM_MELODY_HZ = [440, 0, 523.25, 587.33, 659.25, 0, 587.33, 493.88];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private activeVoices = 0;
  private lastShootAt = 0;
  private lastHitAt = 0;
  private lastPickupAt = 0;
  private pickupCombo = 0;

  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmPlaying = false;
  private bossDrumsEnabled = false;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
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

    if (this.bgmPlaying && this.bgmTimer === null) {
      this.startBgmLoop();
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (this.activeVoices >= 8) return;

    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      this.activeVoices += 1;
      osc.onended = () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(now);
      osc.stop(now + duration + 0.01);
    } catch {
      // Ignore audio failures
    }
  }

  private playDrumKick(): void {
    this.playTone(130, 42, 0.12, 'sine', 0.065);
  }

  private playDrumSnare(): void {
    this.playTone(340, 120, 0.07, 'triangle', 0.04);
  }

  playShoot(): void {
    const now = performance.now();
    if (now - this.lastShootAt < 90) return;
    this.lastShootAt = now;
    this.playTone(720, 360, 0.055, 'triangle', 0.028);
  }

  playDash(): void {
    this.playTone(540, 170, 0.14, 'triangle', 0.075);
  }

  playHit(): void {
    const now = performance.now();
    if (now - this.lastHitAt < 85) return;
    this.lastHitAt = now;
    this.playTone(260, 110, 0.06, 'square', 0.028);
  }

  playPickup(simCombo?: number): void {
    const now = performance.now();
    if (now - this.lastPickupAt < 50) return;
    if (typeof simCombo === 'number') {
      this.pickupCombo = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, simCombo));
    } else if (now - this.lastPickupAt < 600) {
      this.pickupCombo = Math.min(PENTATONIC_HZ.length - 1, this.pickupCombo + 1);
    } else {
      this.pickupCombo = 0;
    }
    this.lastPickupAt = now;
    const freq = PENTATONIC_HZ[this.pickupCombo] ?? 523.25;
    this.playTone(freq, freq * 1.12, 0.085, 'sine', 0.038);
  }

  playLevelUp(): void {
    this.playTone(523.25, 783.99, 0.14, 'triangle', 0.065);
    this.playTone(659.25, 1046.5, 0.22, 'sine', 0.065);
    this.playTone(1046.5, 1567.98, 0.28, 'triangle', 0.055);
  }

  playHurt(): void {
    this.playTone(180, 68, 0.16, 'sawtooth', 0.065);
  }

  playBossAlert(): void {
    this.playTone(110, 55, 0.35, 'sawtooth', 0.09);
    this.playTone(330, 220, 0.32, 'square', 0.05);
  }

  playPerfectDodge(): void {
    this.playTone(1046.5, 1567.98, 0.22, 'sine', 0.065);
    this.playTone(160, 55, 0.25, 'triangle', 0.07);
  }

  playUltimate(): void {
    this.playTone(220, 880, 0.32, 'sawtooth', 0.08);
    this.playTone(659.25, 1318.5, 0.35, 'triangle', 0.06);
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

  private startBgmLoop(): void {
    if (typeof window === 'undefined' || this.bgmTimer !== null) return;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    this.bgmTimer = window.setInterval(() => {
      if (!this.bgmPlaying || this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const step = this.bgmStep++ % 8;
      const bass = BGM_BASS_HZ[step]!;
      const mel = BGM_MELODY_HZ[step]!;

      this.playTone(bass, bass * 0.98, 0.17, 'triangle', 0.024);
      if (mel > 0) {
        this.playTone(mel, mel, 0.14, 'sine', 0.018);
      }
      if (this.bossDrumsEnabled) {
        if (step % 2 === 0) this.playDrumKick();
        if (step % 4 === 2) this.playDrumSnare();
      }
    }, 185);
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
