import type { GameSettings } from '@/core/types';
import track0 from '../../The_Midnight_Dossier.mp3';
import track1 from '../../The_Midnight_Dossier (1).mp3';
import track2 from '../../The_Midnight_Dossier (2).mp3';
import track3 from '../../The_Midnight_Dossier (3).mp3';
import track4 from '../../The_Midnight_Dossier (4).mp3';
import track5 from '../../The_Midnight_Dossier (5).mp3';

const MUSIC_TRACKS = [track0, track1, track2, track3, track4, track5];

interface TrackSlot {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  fadeTimer: number | null;
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous elastic tension hum
  private tensionOsc: OscillatorNode | null = null;
  private tensionGain: GainNode | null = null;

  // Progressive multi-track music playback
  private trackSlots: (TrackSlot | null)[] = new Array(MUSIC_TRACKS.length).fill(null);
  private activeTrackIdx = 0;
  private musicPlaying = false;

  private settings: GameSettings = {
    muted: false,
    sfxVolume: 0.78,
    musicVolume: 0.36,
    screenShake: true,
    lowParticles: false,
    rumble: true,
    stickDeadzone: 0.16,
  };
  private adMuted = false;
  private lastCollisionAt = 0;
  private lastWarnAt = 0;

  public applySettings(settings: GameSettings): void {
    this.settings = { ...settings };
    this.syncGains();
  }

  public setAdMuted(muted: boolean): void {
    this.adMuted = muted;
    this.syncGains();
  }

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return;
        this.ctx = new AudioCtor();

        this.masterGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.musicGain = this.ctx.createGain();

        this.sfxGain.connect(this.masterGain);
        this.musicGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        // Pre-bake 1.2s white noise buffer for explosions & impacts
        const sampleRate = this.ctx.sampleRate;
        const length = Math.floor(sampleRate * 1.2);
        this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
          data[i] = Math.random() * 2 - 1;
        }

        // Continuous tension hum node
        this.tensionOsc = this.ctx.createOscillator();
        this.tensionOsc.type = 'triangle';
        this.tensionOsc.frequency.value = 110;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 620;
        this.tensionGain = this.ctx.createGain();
        this.tensionGain.gain.value = 0;

        this.tensionOsc.connect(filter);
        filter.connect(this.tensionGain);
        this.tensionGain.connect(this.sfxGain);
        this.tensionOsc.start();

        this.syncGains();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.musicPlaying) {
        const slot = this.getOrCreateTrack(this.activeTrackIdx);
        if (slot && slot.audio.paused) {
          void slot.audio.play().catch(() => {});
          this.fadeTrack(slot, 1, 0.4, false);
        }
      }
    } catch {
      // Ignore Web Audio restrictions
    }
  }

  private syncGains(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const active = !this.settings.muted && !this.adMuted;
    this.masterGain.gain.setTargetAtTime(active ? 0.9 : 0, now, 0.03);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfxVolume, now, 0.03);
    this.musicGain.gain.setTargetAtTime(this.settings.musicVolume * 0.8, now, 0.05);
  }

  private getOrCreateTrack(idx: number): TrackSlot | null {
    if (!this.ctx || !this.musicGain) return null;
    const clamped = Math.max(0, Math.min(MUSIC_TRACKS.length - 1, idx));
    const existing = this.trackSlots[clamped];
    if (existing) return existing;

    const audio = new Audio(MUSIC_TRACKS[clamped]);
    audio.loop = true;
    audio.preload = 'auto';
    const source = this.ctx.createMediaElementSource(audio);
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(this.musicGain);

    const slot: TrackSlot = { audio, source, gain, fadeTimer: null };
    this.trackSlots[clamped] = slot;
    return slot;
  }

  private fadeTrack(slot: TrackSlot, targetGain: number, durationSec: number, pauseOnEnd: boolean): void {
    if (!this.ctx) return;
    if (slot.fadeTimer !== null) {
      window.clearTimeout(slot.fadeTimer);
      slot.fadeTimer = null;
    }
    const now = this.ctx.currentTime;
    slot.gain.gain.cancelScheduledValues(now);
    slot.gain.gain.setValueAtTime(slot.gain.gain.value, now);
    slot.gain.gain.linearRampToValueAtTime(targetGain, now + durationSec);
    if (pauseOnEnd) {
      slot.fadeTimer = window.setTimeout(() => {
        slot.fadeTimer = null;
        slot.audio.pause();
      }, Math.ceil(durationSec * 1000) + 40);
    }
  }

  public startMusic(intensity = 0, restart = false): void {
    this.unlock();
    const targetIdx = Math.max(0, Math.min(MUSIC_TRACKS.length - 1, Math.floor(intensity)));
    if (this.musicPlaying && !restart) {
      this.setMusicIntensity(targetIdx);
      return;
    }
    const prevSlot = this.musicPlaying ? this.trackSlots[this.activeTrackIdx] : null;
    this.musicPlaying = true;
    this.activeTrackIdx = targetIdx;
    const slot = this.getOrCreateTrack(targetIdx);
    if (!slot) return;
    if (prevSlot && prevSlot !== slot) {
      this.fadeTrack(prevSlot, 0, 0.6, true);
    }
    slot.audio.currentTime = 0;
    void slot.audio.play().catch(() => {});
    this.fadeTrack(slot, 1, 0.5, false);
  }

  public setMusicIntensity(level: number): void {
    const nextIdx = Math.max(0, Math.min(MUSIC_TRACKS.length - 1, Math.floor(level)));
    if (nextIdx === this.activeTrackIdx && this.musicPlaying) return;
    if (!this.musicPlaying) {
      this.activeTrackIdx = nextIdx;
      return;
    }

    const prevSlot = this.trackSlots[this.activeTrackIdx];
    this.activeTrackIdx = nextIdx;
    const nextSlot = this.getOrCreateTrack(nextIdx);
    if (prevSlot && prevSlot !== nextSlot) {
      this.fadeTrack(prevSlot, 0, 1.2, true);
    }
    if (nextSlot) {
      if (nextSlot.audio.paused) {
        void nextSlot.audio.play().catch(() => {});
      }
      this.fadeTrack(nextSlot, 1, 1.2, false);
    }
  }

  public stopMusic(): void {
    this.musicPlaying = false;
    for (const slot of this.trackSlots) {
      if (!slot) continue;
      if (!slot.audio.paused) {
        this.fadeTrack(slot, 0, 0.4, true);
      }
    }
    this.updateTensionHum(0);
  }

  public updateTensionHum(tensionRatio: number): void {
    if (!this.ctx || !this.tensionOsc || !this.tensionGain) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0, Math.min(1.4, tensionRatio));
    if (clamped < 0.18) {
      this.tensionGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }
    const freq = 95 + clamped * 235;
    const vol = Math.min(0.11, (clamped - 0.18) * 0.11);
    this.tensionOsc.frequency.setTargetAtTime(freq, now, 0.04);
    this.tensionGain.gain.setTargetAtTime(vol, now, 0.04);

    if (clamped > 0.88 && now - this.lastWarnAt > 0.14) {
      this.lastWarnAt = now;
      this.playTone(920 + clamped * 320, 1200, 0.035, 'square', 0.035);
    }
  }

  public playSelect(): void {
    this.playTone(580, 820, 0.055, 'triangle', 0.12);
  }

  public playTick(): void {
    this.playTone(680, 760, 0.026, 'triangle', 0.065);
  }

  public playReject(): void {
    this.playTone(210, 145, 0.09, 'sawtooth', 0.08);
  }

  public playTetherConnect(): void {
    // Metallic snap + elastic upward chirp
    this.playTone(280, 920, 0.11, 'triangle', 0.17);
    this.playTone(1240, 620, 0.05, 'sine', 0.11);
    this.playNoise(0.035, 2200, 0.09);
  }

  public playTetherSnap(heavy = true): void {
    // Elastic rubber twang + crisp snap transient
    this.playTone(heavy ? 640 : 480, 120, heavy ? 0.2 : 0.12, 'sawtooth', heavy ? 0.16 : 0.09);
    this.playNoise(heavy ? 0.09 : 0.04, 1800, heavy ? 0.18 : 0.08);
  }

  public playCollision(
    material: 'wood' | 'metal' | 'rubber' | 'ice' | 'balloon',
    speed: number
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastCollisionAt < 0.038) return;
    this.lastCollisionAt = now;

    const intensity = Math.max(0.12, Math.min(1, (speed - 2) / 14));
    if (material === 'rubber') {
      this.playTone(180 + intensity * 120, 420 + intensity * 220, 0.12, 'sine', 0.16 * intensity);
    } else if (material === 'metal') {
      this.playTone(340 + Math.random() * 140, 160, 0.11, 'triangle', 0.15 * intensity);
      this.playTone(880 + Math.random() * 260, 740, 0.09, 'sine', 0.09 * intensity);
      this.playNoise(0.045, 2800, 0.09 * intensity);
    } else if (material === 'ice') {
      this.playTone(1100 + Math.random() * 400, 1650, 0.08, 'sine', 0.11 * intensity);
      this.playNoise(0.05, 4200, 0.08 * intensity);
    } else if (material === 'balloon') {
      this.playTone(420, 620, 0.08, 'sine', 0.09 * intensity);
    } else {
      // Wood thump + clack
      this.playTone(165 + Math.random() * 45, 72, 0.09, 'triangle', 0.18 * intensity);
      this.playNoise(0.05, 1100, 0.12 * intensity);
    }
  }

  public playExplosion(large = false): void {
    const dur = large ? 0.52 : 0.36;
    const vol = large ? 0.34 : 0.25;
    this.playTone(135, 28, dur, 'sine', vol);
    this.playTone(220, 45, dur * 0.65, 'sawtooth', vol * 0.45);
    this.playNoise(dur, large ? 950 : 1250, vol * 0.9);
  }

  public playSpring(): void {
    this.playTone(190, 690, 0.18, 'triangle', 0.18);
    this.playTone(380, 980, 0.12, 'sine', 0.08);
  }

  public playDodge(): void {
    this.playNoise(0.14, 1600, 0.11);
    this.playTone(320, 620, 0.1, 'sine', 0.09);
  }

  public playRocket(): void {
    this.playNoise(0.28, 1900, 0.14);
    this.playTone(220, 520, 0.24, 'sawtooth', 0.08);
  }

  public playBalloonPop(): void {
    this.playNoise(0.08, 2800, 0.22);
    this.playTone(520, 140, 0.09, 'sine', 0.15);
  }

  public playEnemyKO(): void {
    this.playTone(460, 120, 0.17, 'square', 0.11);
    this.playNoise(0.09, 1500, 0.12);
  }

  public playPlayerHit(): void {
    this.playTone(180, 65, 0.22, 'sawtooth', 0.22);
    this.playNoise(0.11, 900, 0.16);
  }

  public playCombo(comboCount: number): void {
    const scale = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const freq = scale[Math.min(scale.length - 1, Math.max(0, comboCount - 2))];
    this.playTone(freq, freq * 1.02, 0.18, 'triangle', 0.15);
    this.playTone(freq * 1.5, freq * 1.5, 0.14, 'sine', 0.08);
  }

  public playWaveClear(): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      window.setTimeout(() => {
        this.playTone(n, n, 0.22, 'triangle', 0.13);
      }, i * 75);
    });
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number
  ): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), now);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoise(duration: number, cutoffHz: number, gainPeak: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(cutoffHz, now);
    filter.Q.value = 0.85;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public destroy(): void {
    this.stopMusic();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
