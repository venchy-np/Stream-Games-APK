import { GamePhase, JumpTrick } from './types';

export const BGM_URL = '/assets/aistudio/Mood_Boosting_Music_194a27ca.mp3';

export function resolveAssetUrl(url: string, protocol?: string): string {
  const effectiveProtocol =
    protocol ??
    (typeof window !== 'undefined' ? window.location.protocol : 'https:');
  if (effectiveProtocol === 'file:' && url.startsWith('/')) {
    return `.${url}`;
  }
  return url;
}

export const BGM_VOLUME_BY_PHASE: Record<GamePhase, number> = {
  title: 0.08,
  playing: 0.14,
  paused: 0.06,
  gameover: 0.08,
};

export const SFX_GAIN_LEVEL = 1.55;

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Crisp wooden/pentatonic scale for ASMR landing taps
const ASMR_TAP_SCALE = [72, 74, 76, 79, 81, 84, 86, 88];

/**
 * Audio engine combining looped MP3 background music (at balanced lower level)
 * with boosted procedural Web Audio ASMR & redeem sound effects.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private bgmSourceNode: MediaElementAudioSourceNode | null = null;
  private captureNode: ScriptProcessorNode | null = null;
  private silentSinkNode: GainNode | null = null;
  private silentCaptureMode = false;

  private muted = false;
  private volumePercent = 80;
  private customBgmUrl: string | null = null;
  private musicMode: GamePhase = 'title';

  /**
   * When enabled inside Android's hidden VirtualDisplay WebView, routes all game SFX
   * and BGM through a silent PCM tap sent straight to native AAC encoding without
   * playing a single sample through the phone's physical speakers.
   */
  setSilentCaptureMode(enabled: boolean): void {
    this.silentCaptureMode = enabled;
    if (this.ctx && this.masterGain) {
      this.rewireOutputGraph(this.ctx);
      if (enabled && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }
    this.syncBgmAudio();
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.volumePercent;
  }

  setVolume(percent: number): void {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 80));
    this.volumePercent = clamped;
    this.syncMasterGain();
    this.syncBgmAudio();
  }

  setCustomBgmUrl(url: string | null): void {
    const next = url && url.trim() ? url.trim() : null;
    if (this.customBgmUrl === next) return;
    this.customBgmUrl = next;
    if (this.bgmAudio) {
      const targetSrc = resolveAssetUrl(this.customBgmUrl || BGM_URL);
      this.bgmAudio.pause();
      this.bgmAudio.src = targetSrc;
      this.bgmAudio.load();
      this.syncBgmAudio();
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.syncMasterGain();
    this.syncBgmAudio();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (!this.muted) {
      this.unlock();
    }
    this.syncMasterGain();
    this.syncBgmAudio();
    return this.muted;
  }

  setMusicMode(phase: GamePhase): void {
    this.musicMode = phase;
    this.syncBgmAudio();
  }

  unlock(): void {
    if (typeof window === 'undefined') return;

    this.ensureBgmAudio();

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.setupAudioGraph(this.ctx);
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    this.syncBgmAudio();
    if (this.bgmAudio && !this.muted && this.bgmAudio.paused) {
      this.bgmAudio.play().catch(() => {});
    }
  }

  private ensureBgmAudio(): void {
    if (this.bgmAudio || typeof Audio === 'undefined') return;
    const audio = new Audio(resolveAssetUrl(this.customBgmUrl || BGM_URL));
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = this.muted ? 0 : BGM_VOLUME_BY_PHASE[this.musicMode] * (this.volumePercent / 100);
    audio.muted = this.muted;
    this.bgmAudio = audio;
  }

  private syncBgmAudio(): void {
    if (!this.bgmAudio) return;
    const effectiveVol = Math.max(
      0,
      Math.min(1, BGM_VOLUME_BY_PHASE[this.musicMode] * (this.volumePercent / 100)),
    );
    // When silent capture is active, keep BGM element unmuted only if routed into WebAudio graph
    const routedToWebAudio = this.silentCaptureMode && Boolean(this.bgmSourceNode);
    this.bgmAudio.muted = this.muted || (this.silentCaptureMode && !routedToWebAudio);
    this.bgmAudio.volume = this.muted ? 0 : effectiveVol;
    if (!this.muted && this.volumePercent > 0 && this.bgmAudio.paused) {
      this.bgmAudio.play().catch(() => {});
    }
  }

  private setupAudioGraph(ctx: AudioContext): void {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, ctx.currentTime);
    compressor.knee.setValueAtTime(16, ctx.currentTime);
    compressor.ratio.setValueAtTime(3, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.16, ctx.currentTime);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(this.muted ? 0 : 1.0, ctx.currentTime);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.setValueAtTime(SFX_GAIN_LEVEL, ctx.currentTime);

    this.sfxGain.connect(compressor);
    compressor.connect(this.masterGain);
    this.rewireOutputGraph(ctx);

    this.buildNoiseBuffers(ctx);
  }

  private rewireOutputGraph(ctx: AudioContext): void {
    if (!this.masterGain) return;
    try {
      this.masterGain.disconnect();
    } catch {
      // ignore if not connected
    }
    if (this.captureNode) {
      try {
        this.captureNode.disconnect();
      } catch {
        // ignore
      }
      this.captureNode.onaudioprocess = null;
      this.captureNode = null;
    }
    if (this.silentSinkNode) {
      try {
        this.silentSinkNode.disconnect();
      } catch {
        // ignore
      }
      this.silentSinkNode = null;
    }

    const bridge =
      typeof window !== 'undefined'
        ? (
            window as unknown as {
              StreamAudioBridge?: {
                onPcmFrame?: (b64: string, sampleRate: number, channels: number) => void;
              };
            }
          ).StreamAudioBridge
        : undefined;

    if (this.silentCaptureMode) {
      // Route BGM element into the WebAudio graph so it is captured silently as PCM too
      if (this.bgmAudio && !this.bgmSourceNode && typeof ctx.createMediaElementSource === 'function') {
        try {
          this.bgmSourceNode = ctx.createMediaElementSource(this.bgmAudio);
          this.bgmSourceNode.connect(this.masterGain);
        } catch {
          // ignore if element already attached
        }
      }

      if (typeof ctx.createScriptProcessor === 'function') {
        const processor = ctx.createScriptProcessor(1024, 2, 2);
        processor.onaudioprocess = (event) => {
          if (!bridge?.onPcmFrame || this.muted) return;
          const left = event.inputBuffer.getChannelData(0);
          const right =
            event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : left;
          const len = left.length;
          const pcm = new Int16Array(len * 2);
          for (let i = 0; i < len; i++) {
            const l = Math.max(-1, Math.min(1, left[i]));
            const r = Math.max(-1, Math.min(1, right[i]));
            pcm[i * 2] = l < 0 ? l * 0x8000 : l * 0x7fff;
            pcm[i * 2 + 1] = r < 0 ? r * 0x8000 : r * 0x7fff;
          }
          const bytes = new Uint8Array(pcm.buffer);
          let binary = '';
          const chunkSize = 0x800;
          for (let i = 0; i < bytes.byteLength; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
          }
          bridge.onPcmFrame(btoa(binary), ctx.sampleRate, 2);
        };
        const sink = ctx.createGain();
        sink.gain.setValueAtTime(0, ctx.currentTime);
        this.masterGain.connect(processor);
        processor.connect(sink);
        sink.connect(ctx.destination);
        this.captureNode = processor;
        this.silentSinkNode = sink;
        return;
      }

      // Fallback silence if ScriptProcessor is unavailable
      const sink = ctx.createGain();
      sink.gain.setValueAtTime(0, ctx.currentTime);
      this.masterGain.connect(sink);
      sink.connect(ctx.destination);
      this.silentSinkNode = sink;
      return;
    }

    this.masterGain.connect(ctx.destination);
  }

  private buildNoiseBuffers(ctx: AudioContext): void {
    const length = Math.floor(ctx.sampleRate * 1.5);
    const white = ctx.createBuffer(1, length, ctx.sampleRate);
    const pink = ctx.createBuffer(1, length, ctx.sampleRate);
    const wData = white.getChannelData(0);
    const pData = pink.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < length; i++) {
      const rnd = Math.random() * 2 - 1;
      wData[i] = rnd;

      // Paul Kellet pink noise shaping for silky ASMR air & brush textures
      b0 = 0.99886 * b0 + rnd * 0.0555179;
      b1 = 0.99332 * b1 + rnd * 0.0750759;
      b2 = 0.96900 * b2 + rnd * 0.1538520;
      b3 = 0.86650 * b3 + rnd * 0.3104856;
      b4 = 0.55000 * b4 + rnd * 0.5329522;
      b5 = -0.7616 * b5 - rnd * 0.0168980;
      const pVal = b0 + b1 + b2 + b3 + b4 + b5 + b6 + rnd * 0.5362;
      b6 = rnd * 0.115926;
      pData[i] = Math.max(-1, Math.min(1, pVal * 0.11));
    }

    this.whiteNoiseBuffer = white;
    this.pinkNoiseBuffer = pink;
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted ? 0 : this.volumePercent / 100;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.025);
  }

  // ---------------------------------------------------------------------------
  // ASMR Tactile Sound Effects
  // ---------------------------------------------------------------------------

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    pan = 0,
  ): void {
    if (this.silentCaptureMode && this.ctx?.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.sfxGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.9, Math.min(0.9, pan)), now);
      gain.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      gain.connect(this.sfxGain);
    }
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noiseTexture(
    kind: 'pink' | 'white',
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    duration: number,
    volume: number,
    delay = 0,
    pan = 0,
  ): void {
    if (this.silentCaptureMode && this.ctx?.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.sfxGain) return;
    const buffer = kind === 'pink' ? this.pinkNoiseBuffer : this.whiteNoiseBuffer;
    if (!buffer) return;

    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freqStart, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, freqEnd), now + duration);
    filter.Q.setValueAtTime(q, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);

    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.9, Math.min(0.9, pan)), now);
      gain.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      gain.connect(this.sfxGain);
    }

    const offset = Math.random() * Math.max(0.1, buffer.duration - duration - 0.05);
    src.start(now, offset, duration + 0.02);
  }

  /**
   * Satisfying ASMR mechanical mouse-switch click + creamy thock on every jump input
   */
  playJumpClick(): void {
    const jitter = 0.96 + Math.random() * 0.08;
    // 1. Crisp microswitch leaf click transient
    this.noiseTexture('white', 'bandpass', 3800 * jitter, 2400, 2.3, 0.014, 0.22);
    // 2. Creamy bottom-out thock
    this.tone(330 * jitter, 115 * jitter, 0.04, 'sine', 0.2);
    this.tone(680 * jitter, 420 * jitter, 0.024, 'triangle', 0.085);
    // 3. Subtle spring rebound micro-tick
    this.noiseTexture('pink', 'bandpass', 4600, 3100, 2.5, 0.01, 0.095, 0.022);
  }

  /**
   * ASMR Air-Whoosh + Bubbly Pop + Aerial Trick Shimmer
   */
  playJump(trick: JumpTrick = 'stride'): void {
    const jitter = 0.95 + Math.random() * 0.1;

    // 1. Silky ASMR air swoosh lifting upward
    this.noiseTexture('pink', 'bandpass', 460, 2300, 1.4, 0.19, 0.2);

    // 2. Soft bubbly marimba pop
    this.tone(265 * jitter, 590 * jitter, 0.13, 'sine', 0.16);
    this.tone(395 * jitter, 780 * jitter, 0.08, 'triangle', 0.07, 0.015);

    // 3. Trick-specific delicate tingle sparkle
    if (trick === 'frontflip') {
      this.tone(1174, 1568, 0.11, 'sine', 0.07, 0.06, -0.35);
      this.tone(1568, 2093, 0.12, 'sine', 0.06, 0.13, 0.35);
    } else if (trick === 'spin360') {
      this.noiseTexture('pink', 'bandpass', 900, 3200, 2.2, 0.16, 0.12, 0.05, 0.45);
      this.tone(1318, 1760, 0.12, 'sine', 0.065, 0.08, -0.4);
    } else if (trick === 'corkscrew') {
      this.tone(1046, 1568, 0.12, 'sine', 0.08, 0.04, -0.5);
      this.tone(1568, 2093, 0.14, 'sine', 0.075, 0.11, 0.5);
    }
  }

  /**
   * ASMR Mechanical Block "Thock" + Crisp Micro-Tap + Musical Pentatonic Click
   */
  playLand(intensity = 0.5, stepCount = 0): void {
    const clamped = Math.max(0.25, Math.min(1, intensity));
    const jitter = 0.94 + Math.random() * 0.12;

    // 1. Deep satisfying wooden/ceramic "thock"
    this.tone(210 * jitter, 72 * jitter, 0.08, 'sine', 0.25 * clamped);
    this.tone(390 * jitter, 155 * jitter, 0.042, 'triangle', 0.11 * clamped);

    // 2. Micro plastic/sand contact crunch whisper
    this.noiseTexture('pink', 'bandpass', 1850 * jitter, 1150, 1.6, 0.038, 0.16 * clamped);

    // 3. Musical ASMR xylophone-block tap climbing pentatonic scale
    const note = ASMR_TAP_SCALE[Math.abs(stepCount) % ASMR_TAP_SCALE.length];
    const hz = midiToHz(note);
    this.tone(hz, hz * 0.995, 0.11, 'sine', 0.1 * clamped, 0.004);
  }

  /**
   * ASMR Elastic Boing + Sparkling Wind-Chime Cascade
   */
  playBounce(): void {
    this.noiseTexture('pink', 'bandpass', 320, 3400, 1.2, 0.28, 0.24);
    this.tone(200, 820, 0.25, 'sine', 0.23);
    this.tone(300, 1180, 0.21, 'triangle', 0.12, 0.02);

    const sparkle = [1046.5, 1318.5, 1567.98, 2093.0];
    sparkle.forEach((f, idx) => {
      const pan = -0.45 + idx * 0.3;
      this.tone(f, f * 1.01, 0.18, 'sine', 0.075, 0.04 + idx * 0.045, pan);
    });
  }

  /**
   * ASMR Crystal Wind-Chime Shimmer + Airy Sparkle Tail
   */
  playCheckpoint(): void {
    this.noiseTexture('pink', 'highpass', 2400, 4800, 0.9, 0.38, 0.11);
    const chimes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chimes.forEach((f, idx) => {
      const pan = -0.5 + idx * 0.25;
      this.tone(f, f * 1.004, 0.34, 'sine', 0.125, idx * 0.055, pan);
      this.tone(f * 2, f * 2.005, 0.24, 'sine', 0.05, idx * 0.055 + 0.01, -pan);
    });
  }

  /**
   * ASMR Velvet Cloud Puff + Gentle Kalimba Reset
   */
  playRespawn(): void {
    this.noiseTexture('pink', 'lowpass', 1400, 360, 0.8, 0.26, 0.19);
    this.tone(340, 145, 0.2, 'sine', 0.16);
    this.tone(392, 523.25, 0.18, 'sine', 0.105, 0.13);
  }

  /**
   * ASMR Celebration Marimba Fanfare + Crystal Rain
   */
  playVictory(): void {
    this.noiseTexture('pink', 'highpass', 2600, 6000, 0.8, 0.6, 0.12);
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    fanfare.forEach((f, idx) => {
      const pan = (idx % 2 === 0 ? -1 : 1) * 0.35;
      this.tone(f, f * 1.004, 0.42, 'triangle', 0.13, idx * 0.075, pan);
      this.tone(f * 0.5, f * 0.5, 0.45, 'sine', 0.08, idx * 0.075);
      this.tone(f * 2, f * 2.006, 0.32, 'sine', 0.05, idx * 0.075 + 0.03, -pan);
    });
  }

  /**
   * ASMR Mechanical Keycap / Pebble Micro-Click
   */
  playClick(): void {
    this.noiseTexture('pink', 'bandpass', 2600, 1800, 1.8, 0.022, 0.12);
    this.tone(740, 380, 0.042, 'sine', 0.11);
  }

  /**
   * Crisp live-chat redeem splash notification chime
   */
  playRedeemPing(): void {
    this.tone(880, 1174.66, 0.09, 'sine', 0.11, 0, 0.25);
    this.tone(1318.5, 1567.98, 0.14, 'triangle', 0.085, 0.045, 0.35);
  }

  /**
   * Minecraft-inspired TNT fuse sizzle hiss
   */
  playTntFuse(): void {
    this.noiseTexture('white', 'bandpass', 4200, 2600, 1.6, 0.62, 0.18);
    this.noiseTexture('pink', 'highpass', 3000, 4800, 0.9, 0.58, 0.13, 0.04);
  }

  /**
   * Punchy Minecraft-inspired TNT explosion boom + ASMR blocky debris crackle
   */
  playTntExplode(): void {
    this.tone(135, 30, 0.44, 'sine', 0.42);
    this.tone(92, 36, 0.36, 'triangle', 0.28);
    this.noiseTexture('pink', 'lowpass', 950, 140, 0.7, 0.58, 0.42);
    this.noiseTexture('white', 'bandpass', 2200, 420, 1.2, 0.28, 0.26, 0.02);
  }

  /**
   * Fiery descending meteor whistle + atmospheric rush
   */
  playMeteorIncoming(): void {
    this.tone(880, 195, 0.62, 'sine', 0.15, 0, 0.2);
    this.noiseTexture('pink', 'bandpass', 2400, 420, 1.3, 0.64, 0.25, 0, 0.15);
  }

  /**
   * Heavy meteor seismic impact + magma crystal scatter
   */
  playMeteorImpact(): void {
    this.tone(110, 24, 0.56, 'sine', 0.46);
    this.tone(175, 42, 0.44, 'sawtooth', 0.16);
    this.noiseTexture('pink', 'lowpass', 1200, 110, 0.65, 0.68, 0.46);
    this.noiseTexture('white', 'bandpass', 3100, 750, 1.4, 0.35, 0.26, 0.03);
  }

  /**
   * Exhilarating ASMR speedboost ascending crystal chimes + silky wind rush
   */
  playSpeedBoost(): void {
    this.noiseTexture('pink', 'bandpass', 700, 3800, 1.1, 0.42, 0.22);
    const notes = [587.33, 739.99, 880, 1174.66, 1479.98];
    notes.forEach((f, idx) => {
      const pan = -0.45 + idx * 0.22;
      this.tone(f, f * 1.02, 0.24, 'sine', 0.115, idx * 0.042, pan);
      this.tone(f * 2, f * 2.02, 0.18, 'triangle', 0.05, idx * 0.042 + 0.015, -pan);
    });
  }

  /**
   * Futuristic cyber hoverboard activation hum + plasma glide resonance
   */
  playHoverboard(): void {
    this.tone(261.63, 523.25, 0.38, 'sine', 0.18, 0, -0.2);
    this.tone(392.0, 783.99, 0.42, 'triangle', 0.12, 0.05, 0.2);
    this.noiseTexture('pink', 'bandpass', 1200, 3200, 1.4, 0.52, 0.18);
  }

  /**
   * Autonomous drone warning scan beeps + rapid laser strike zap
   */
  playDroneAttack(): void {
    this.tone(1760, 2200, 0.08, 'sine', 0.22, 0, 0.3);
    this.tone(2200, 2637, 0.08, 'sine', 0.22, 0.09, -0.3);
    this.tone(1320, 220, 0.28, 'sawtooth', 0.24, 0.2, 0);
    this.noiseTexture('white', 'bandpass', 4500, 800, 1.8, 0.24, 0.2, 0.22);
  }

  /**
   * Springy emerald jump boost boing + ascending chime
   */
  playJumpBoost(): void {
    this.tone(220, 660, 0.26, 'sine', 0.24, 0, -0.15);
    this.tone(440, 990, 0.28, 'triangle', 0.14, 0.04, 0.15);
    this.tone(1174.66, 1567.98, 0.18, 'sine', 0.1, 0.08, 0);
  }

  /**
   * Shimmering protective energy shield bubble activation
   */
  playShieldActivate(): void {
    this.tone(329.63, 659.25, 0.36, 'sine', 0.18, 0, -0.2);
    this.tone(493.88, 987.77, 0.38, 'triangle', 0.12, 0.04, 0.2);
    this.tone(739.99, 1479.98, 0.3, 'sine', 0.09, 0.09, 0);
  }

  /**
   * Crisp crystalline energy deflection when shield blocks a blast
   */
  playShieldDeflect(): void {
    this.tone(1046.5, 440, 0.24, 'triangle', 0.22, 0, 0);
    this.tone(1567.98, 2093, 0.18, 'sine', 0.16, 0.02, 0.2);
    this.noiseTexture('white', 'highpass', 2400, 5200, 1.0, 0.3, 0.14);
  }

  /**
   * Iron Man repulsor ignition blast + supersonic turbine thrust
   */
  playFly(): void {
    this.noiseTexture('pink', 'bandpass', 520, 4200, 1.1, 0.68, 0.28);
    this.tone(180, 740, 0.38, 'sawtooth', 0.15, 0, 0);
    this.tone(330, 1180, 0.44, 'sine', 0.18, 0.03, -0.2);
    this.tone(495, 1480, 0.36, 'triangle', 0.11, 0.06, 0.2);
  }

  dispose(): void {
    if (this.captureNode) {
      try {
        this.captureNode.disconnect();
      } catch {
        // ignore
      }
      this.captureNode.onaudioprocess = null;
      this.captureNode = null;
    }
    if (this.silentSinkNode) {
      try {
        this.silentSinkNode.disconnect();
      } catch {
        // ignore
      }
      this.silentSinkNode = null;
    }
    if (this.bgmSourceNode) {
      try {
        this.bgmSourceNode.disconnect();
      } catch {
        // ignore
      }
      this.bgmSourceNode = null;
    }
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio.removeAttribute('src');
      this.bgmAudio.load();
      this.bgmAudio = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.sfxGain = null;
    this.pinkNoiseBuffer = null;
    this.whiteNoiseBuffer = null;
  }
}
