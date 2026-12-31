import { GamePhase, JumpTrick } from './types';

export const BGM_URL = '/assets/aistudio/Mood_Boosting_Music_194a27ca.mp3';

export const BGM_VOLUME_BY_PHASE = {
  title: 0.08,
  playing: 0.14,
  paused: 0.06,
  gameover: 0.05,
} as const;

export const SFX_GAIN_LEVEL = 1.45;

export function resolveAssetUrl(url: string, protocol?: string): string {
  const proto =
    protocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'https:');
  if (proto === 'file:' && url.startsWith('/')) {
    return `.${url}`;
  }
  return url;
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface StreamAudioBridgeGlobal {
  StreamAudioBridge?: {
    onPcmFrame?: (base64Pcm: string, sampleRate: number, channels: number) => void;
  };
}

function floatStereoToInt16Base64(left: Float32Array, right: Float32Array): string {
  const frames = left.length;
  const pcm = new Int16Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    pcm[i * 2] = l < 0 ? Math.round(l * 32768) : Math.round(l * 32767);
    pcm[i * 2 + 1] = r < 0 ? Math.round(r * 32768) : Math.round(r * 32767);
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return btoa(binary);
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private sfxBus: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private captureNode: ScriptProcessorNode | null = null;
  private zeroSink: GainNode | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmBuffer: AudioBuffer | null = null;
  private bgmLoadingUrl: string | null = null;
  private bgmLoadSeq = 0;
  private bgmElement: HTMLAudioElement | null = null;
  private bgmMediaSource: MediaElementAudioSourceNode | null = null;
  private customBgmUrl: string | null = null;
  private muted = false;
  private volumePercent = 80;
  private musicPhase: GamePhase | 'title' = 'playing';
  private silentCaptureMode = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx({ sampleRate: 48000 });
      } catch {
        this.ctx = new AudioCtx();
      }
      this.masterGain = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.bgmBus = this.ctx.createGain();

      this.sfxBus.gain.value = SFX_GAIN_LEVEL;
      this.bgmBus.gain.value = this.resolveBgmGain();

      // Soft limiter prevents loud SFX stacks (TNT/meteor/bounce) from hard-clipping Int16 PCM
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -2;
        comp.knee.value = 6;
        comp.ratio.value = 12;
        comp.attack.value = 0.003;
        comp.release.value = 0.08;
        this.limiter = comp;
        this.sfxBus.connect(comp);
        this.bgmBus.connect(comp);
        comp.connect(this.masterGain);
      } else {
        this.sfxBus.connect(this.masterGain);
        this.bgmBus.connect(this.masterGain);
      }

      this.applyOutputRouting();
      this.applyMasterGain();
      void this.ensureBgmPlaying();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.muted) {
      void this.ensureBgmPlaying();
    }
  }

  private applyOutputRouting(): void {
    if (!this.ctx || !this.masterGain) return;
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
    if (this.zeroSink) {
      try {
        this.zeroSink.disconnect();
      } catch {
        // ignore
      }
      this.zeroSink = null;
    }

    if (this.silentCaptureMode && typeof this.ctx.createScriptProcessor === 'function') {
      // 2048 stereo samples (~42.6ms at 48kHz) reduces JS-thread underruns during Three.js frames
      const proc = this.ctx.createScriptProcessor(2048, 2, 2);
      const zero = this.ctx.createGain();
      zero.gain.value = 0;
      proc.onaudioprocess = (event: AudioProcessingEvent) => {
        const bridge = (window as unknown as StreamAudioBridgeGlobal).StreamAudioBridge;
        if (!bridge?.onPcmFrame || this.muted) return;
        const left = event.inputBuffer.getChannelData(0);
        const right =
          event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : left;
        const b64 = floatStereoToInt16Base64(left, right);
        bridge.onPcmFrame(b64, this.ctx?.sampleRate ?? 48000, 2);
      };
      this.masterGain.connect(proc);
      proc.connect(zero);
      zero.connect(this.ctx.destination);
      this.captureNode = proc;
      this.zeroSink = zero;
    } else {
      this.masterGain.connect(this.ctx.destination);
    }
  }

  private stopBgmBufferSource(): void {
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
        this.bgmSource.disconnect();
      } catch {
        // ignore already stopped
      }
      this.bgmSource = null;
    }
  }

  private startBgmBufferSource(): void {
    if (!this.ctx || !this.bgmBus || !this.bgmBuffer || this.muted) return;
    if (this.bgmSource) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.bgmBuffer;
    src.loop = true;
    src.connect(this.bgmBus);
    src.onended = () => {
      if (this.bgmSource === src) {
        this.bgmSource = null;
      }
    };
    src.start(0);
    this.bgmSource = src;
  }

  private async ensureBgmPlaying(): Promise<void> {
    if (typeof window === 'undefined' || !this.ctx || !this.bgmBus || this.muted) return;
    const targetUrl = resolveAssetUrl(this.customBgmUrl || BGM_URL);

    // If buffer already decoded for this exact URL, start looping directly inside Web Audio
    if (this.bgmBuffer && this.bgmLoadingUrl === targetUrl) {
      this.startBgmBufferSource();
      return;
    }

    if (this.bgmLoadingUrl === targetUrl) return;
    this.bgmLoadingUrl = targetUrl;
    const seq = ++this.bgmLoadSeq;

    try {
      const res = await fetch(targetUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arrayBuffer = await res.arrayBuffer();
      if (!this.ctx || seq !== this.bgmLoadSeq) return;
      const decoded = await this.ctx.decodeAudioData(arrayBuffer);
      if (!this.ctx || seq !== this.bgmLoadSeq) return;
      this.bgmBuffer = decoded;
      // Tear down fallback element if it had started
      if (this.bgmElement) {
        this.bgmElement.pause();
        this.bgmElement.src = '';
        this.bgmElement = null;
      }
      this.stopBgmBufferSource();
      this.startBgmBufferSource();
    } catch {
      if (!this.ctx || seq !== this.bgmLoadSeq) return;
      this.ensureFallbackBgmElement(targetUrl);
    }
  }

  private ensureFallbackBgmElement(targetUrl: string): void {
    if (typeof window === 'undefined' || !this.ctx || !this.bgmBus) return;
    if (this.bgmElement) {
      if (this.bgmElement.paused && !this.muted) {
        void this.bgmElement.play().catch(() => {});
      }
      return;
    }
    try {
      const el = new Audio();
      el.loop = true;
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.src = targetUrl;
      el.volume = 1;
      const src = this.ctx.createMediaElementSource(el);
      src.connect(this.bgmBus);
      this.bgmElement = el;
      this.bgmMediaSource = src;
      if (!this.muted) {
        void el.play().catch(() => {});
      }
    } catch {
      // ignore environments without MediaElementAudioSourceNode support
    }
  }

  private resolveBgmGain(): number {
    return BGM_VOLUME_BY_PHASE[this.musicPhase] ?? BGM_VOLUME_BY_PHASE.playing;
  }

  private applyMasterGain(): void {
    if (!this.masterGain || !this.ctx) return;
    const gain = this.muted ? 0 : this.volumePercent / 100;
    this.masterGain.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.02);
  }

  public setSilentCaptureMode(enabled: boolean): void {
    if (this.silentCaptureMode === enabled) return;
    this.silentCaptureMode = enabled;
    this.applyOutputRouting();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
    if (muted) {
      this.stopBgmBufferSource();
      if (this.bgmElement) this.bgmElement.pause();
    } else if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      void this.ensureBgmPlaying();
      if (this.bgmElement && this.bgmElement.paused) {
        void this.bgmElement.play().catch(() => {});
      }
    }
  }

  public getVolume(): number {
    return this.volumePercent;
  }

  public setVolume(percent: number): void {
    const safe = Number.isFinite(percent) ? percent : 80;
    this.volumePercent = Math.max(0, Math.min(100, Math.round(safe)));
    this.applyMasterGain();
  }

  public setCustomBgmUrl(url: string | null): void {
    const nextUrl = url && url.trim() ? url.trim() : null;
    if (nextUrl === this.customBgmUrl) return;
    this.customBgmUrl = nextUrl;
    this.bgmBuffer = null;
    this.bgmLoadingUrl = null;
    this.bgmLoadSeq += 1;
    this.stopBgmBufferSource();
    if (this.bgmElement) {
      this.bgmElement.pause();
      this.bgmElement.src = '';
      this.bgmElement = null;
    }
    if (!this.muted && this.ctx) {
      void this.ensureBgmPlaying();
    }
  }

  public setMusicMode(phase: GamePhase | 'title'): void {
    this.musicPhase = phase;
    if (this.bgmBus && this.ctx) {
      this.bgmBus.gain.setTargetAtTime(this.resolveBgmGain(), this.ctx.currentTime, 0.08);
    }
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType = 'sine',
    delay = 0,
  ): void {
    if (!this.ctx || !this.sfxBus || this.muted || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.012, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private playNoise(duration: number, filterHz: number, gainPeak: number, delay = 0): void {
    if (!this.ctx || !this.sfxBus || this.muted || this.ctx.state !== 'running') return;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterHz;
    const gain = this.ctx.createGain();
    const t0 = this.ctx.currentTime + delay;
    gain.gain.setValueAtTime(gainPeak, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  public playClick(): void {
    this.playTone(midiToHz(74), midiToHz(79), 0.055, 0.14, 'triangle');
  }

  public playJumpClick(): void {
    this.playTone(midiToHz(67), midiToHz(76), 0.08, 0.16, 'sine');
  }

  public playJump(trick?: JumpTrick): void {
    const base =
      trick === 'superleap'
        ? 64
        : trick === 'corkscrew'
          ? 69
          : trick === 'spin360'
            ? 62
            : trick === 'frontflip'
              ? 60
              : 58;
    this.playTone(midiToHz(base), midiToHz(base + 12), 0.13, 0.18, 'triangle');
    this.playTone(midiToHz(base + 7), midiToHz(base + 19), 0.11, 0.08, 'sine', 0.02);
  }

  public playLand(intensity = 0.7, jumpCount = 0): void {
    const note = 50 + (jumpCount % 5) * 2;
    this.playTone(midiToHz(note), midiToHz(note - 7), 0.09, 0.16 * intensity, 'sine');
    this.playNoise(0.05, 900, 0.12 * intensity);
  }

  public playBounce(): void {
    this.playTone(midiToHz(55), midiToHz(79), 0.22, 0.26, 'sine');
    this.playTone(midiToHz(67), midiToHz(86), 0.18, 0.12, 'triangle', 0.04);
  }

  public playCheckpoint(): void {
    [60, 64, 67, 72].forEach((n, i) => {
      this.playTone(midiToHz(n), midiToHz(n), 0.24, 0.16, 'triangle', i * 0.065);
    });
  }

  public playRespawn(): void {
    this.playTone(midiToHz(55), midiToHz(67), 0.2, 0.18, 'sine');
  }

  public playVictory(): void {
    [60, 64, 67, 72, 76].forEach((n, i) => {
      this.playTone(midiToHz(n), midiToHz(n), 0.35, 0.2, 'triangle', i * 0.08);
    });
  }

  public playRedeemPing(): void {
    this.playTone(midiToHz(76), midiToHz(83), 0.12, 0.16, 'sine');
  }

  public playTntFuse(): void {
    this.playNoise(0.45, 2400, 0.16);
    this.playTone(540, 780, 0.12, 0.1, 'square');
  }

  public playTntExplode(): void {
    this.playNoise(0.42, 620, 0.42);
    this.playTone(130, 38, 0.36, 0.36, 'sawtooth');
  }

  public playMeteorIncoming(): void {
    this.playTone(460, 120, 0.48, 0.22, 'sawtooth');
    this.playNoise(0.38, 1200, 0.2);
  }

  public playMeteorImpact(): void {
    this.playNoise(0.5, 480, 0.46);
    this.playTone(110, 32, 0.45, 0.4, 'sawtooth');
  }

  public playSpeedBoost(): void {
    [62, 67, 71, 74].forEach((n, i) => {
      this.playTone(midiToHz(n), midiToHz(n + 5), 0.14, 0.18, 'triangle', i * 0.045);
    });
  }

  public playHoverboard(): void {
    this.playTone(220, 440, 0.24, 0.16, 'sine');
    this.playTone(330, 520, 0.22, 0.1, 'triangle', 0.05);
  }

  public playDroneAttack(): void {
    this.playTone(720, 260, 0.18, 0.2, 'sawtooth');
    this.playNoise(0.22, 1600, 0.18, 0.08);
  }

  public playJumpBoost(): void {
    this.playTone(midiToHz(58), midiToHz(82), 0.24, 0.22, 'triangle');
  }

  public playShieldActivate(): void {
    this.playTone(midiToHz(64), midiToHz(76), 0.26, 0.18, 'sine');
    this.playTone(midiToHz(71), midiToHz(83), 0.26, 0.12, 'triangle', 0.05);
  }

  public playShieldDeflect(): void {
    this.playTone(midiToHz(79), midiToHz(67), 0.18, 0.24, 'triangle');
    this.playNoise(0.1, 3200, 0.18);
  }

  public playFly(): void {
    this.playTone(180, 520, 0.36, 0.2, 'sawtooth');
    this.playNoise(0.32, 1800, 0.18);
  }

  public dispose(): void {
    this.bgmLoadSeq += 1;
    this.stopBgmBufferSource();
    this.bgmBuffer = null;
    this.bgmLoadingUrl = null;
    if (this.bgmElement) {
      this.bgmElement.pause();
      this.bgmElement.src = '';
      this.bgmElement = null;
    }
    if (this.bgmMediaSource) {
      try {
        this.bgmMediaSource.disconnect();
      } catch {
        // ignore
      }
      this.bgmMediaSource = null;
    }
    if (this.limiter) {
      try {
        this.limiter.disconnect();
      } catch {
        // ignore
      }
      this.limiter = null;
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
    if (this.zeroSink) {
      try {
        this.zeroSink.disconnect();
      } catch {
        // ignore
      }
      this.zeroSink = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.sfxBus = null;
    this.bgmBus = null;
  }
}
