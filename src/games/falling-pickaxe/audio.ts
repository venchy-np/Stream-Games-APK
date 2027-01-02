const SOUND_BASE = './assets/falling-pickaxe/sounds';

type SoundKey =
  | 'grass1'
  | 'grass2'
  | 'grass3'
  | 'grass4'
  | 'stone1'
  | 'stone2'
  | 'stone3'
  | 'stone4'
  | 'tnt';

const SOUND_URLS: Record<SoundKey, string> = {
  grass1: `${SOUND_BASE}/grass1.wav`,
  grass2: `${SOUND_BASE}/grass2.wav`,
  grass3: `${SOUND_BASE}/grass3.wav`,
  grass4: `${SOUND_BASE}/grass4.wav`,
  stone1: `${SOUND_BASE}/stone1.wav`,
  stone2: `${SOUND_BASE}/stone2.wav`,
  stone3: `${SOUND_BASE}/stone3.wav`,
  stone4: `${SOUND_BASE}/stone4.wav`,
  tnt: `${SOUND_BASE}/tnt.mp3`,
};

interface StreamAudioBridgeGlobal {
  StreamAudioBridge?: {
    onPcmFrame?: (base64Pcm16: string, sampleRate: number, channels: number) => void;
  };
}

function floatStereoToInt16Base64(left: Float32Array, right: Float32Array): string {
  const frameCount = Math.min(left.length, right.length);
  const bytes = new Uint8Array(frameCount * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < frameCount; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(i * 4, Math.round(l * 32767), true);
    view.setInt16(i * 4 + 2, Math.round(r * 32767), true);
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Web Audio SFX engine loading Falling Pickaxe's original Minecraft-style
 * grass, stone, and TNT samples, with silent stereo PCM bridging into Android
 * StreamAudioBridge when broadcasting headlessly.
 */
export class FallingPickaxeAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private captureNode: ScriptProcessorNode | null = null;
  private zeroSink: GainNode | null = null;
  private buffers = new Map<SoundKey, AudioBuffer>();
  private loading = false;
  private muted = false;
  private volume = 0.8;
  private silentCaptureMode = false;
  private lastHitSoundMs = 0;

  setSilentCaptureMode(enabled: boolean): void {
    this.silentCaptureMode = enabled;
    if (this.ctx) {
      this.routeMasterOutput();
    }
    if (enabled) {
      this.unlock();
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      this.ctx = new AudioCtx({ sampleRate: 48000 });
    } catch {
      this.ctx = new AudioCtx();
    }

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;
    this.routeMasterOutput();
    this.preloadBuffers();
    return this.ctx;
  }

  private routeMasterOutput(): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) return;

    try {
      master.disconnect();
    } catch {
      // ignore disconnect errors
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

    const win =
      typeof window !== 'undefined' ? (window as unknown as StreamAudioBridgeGlobal) : null;
    if (this.silentCaptureMode && win?.StreamAudioBridge?.onPcmFrame) {
      const processor = ctx.createScriptProcessor(2048, 2, 2);
      const zero = ctx.createGain();
      zero.gain.value = 0;
      processor.onaudioprocess = (ev) => {
        const bridge = (window as unknown as StreamAudioBridgeGlobal).StreamAudioBridge;
        if (!bridge?.onPcmFrame) return;
        const left = ev.inputBuffer.getChannelData(0);
        const right =
          ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : left;
        const b64 = floatStereoToInt16Base64(left, right);
        bridge.onPcmFrame(b64, ctx.sampleRate, 2);
      };
      master.connect(processor);
      processor.connect(zero);
      zero.connect(ctx.destination);
      this.captureNode = processor;
      this.zeroSink = zero;
    } else if (!this.silentCaptureMode) {
      master.connect(ctx.destination);
    }
  }

  private preloadBuffers(): void {
    if (this.loading || !this.ctx) return;
    this.loading = true;
    const ctx = this.ctx;
    const keys = Object.keys(SOUND_URLS) as SoundKey[];
    for (const key of keys) {
      fetch(SOUND_URLS[key])
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((arr) => (arr ? ctx.decodeAudioData(arr) : null))
        .then((decoded) => {
          if (decoded) this.buffers.set(key, decoded);
        })
        .catch(() => {
          // fallback synthesis handles missing decode gracefully
        });
    }
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (!this.muted && this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  getMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  playBlockHit(soft: boolean): void {
    if (this.muted) return;
    const nowMs = performance.now();
    // Rate-limit rapid bounces to keep audio punchy and distortion-free
    if (nowMs - this.lastHitSoundMs < 48) return;
    this.lastHitSoundMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;

    const variant = (1 + Math.floor(Math.random() * 4)) as 1 | 2 | 3 | 4;
    const key = `${soft ? 'grass' : 'stone'}${variant}` as SoundKey;
    const buffer = this.buffers.get(key);
    if (buffer) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = 0.94 + Math.random() * 0.14;
      const g = ctx.createGain();
      g.gain.value = soft ? 0.52 : 0.44;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
    } else {
      this.playSynthTap(soft);
    }
  }

  playTntFuse(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;

    const buffer = this.buffers.get('tnt');
    if (buffer) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = 0.55;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
    }
  }

  playExplosion(mega: boolean): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const dur = mega ? 0.72 : 0.48;
    const len = Math.floor(ctx.sampleRate * dur);
    const noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 1.8);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(mega ? 620 : 880, t);
    filter.frequency.exponentialRampToValueAtTime(110, t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(mega ? 0.75 : 0.55, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(t);

    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(mega ? 95 : 120, t);
    sub.frequency.exponentialRampToValueAtTime(32, t + dur * 0.85);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(mega ? 0.55 : 0.35, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.85);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(t);
    sub.stop(t + dur);
  }

  private playSynthTap(soft: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = soft ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(soft ? 190 : 340, t);
    osc.frequency.exponentialRampToValueAtTime(soft ? 75 : 110, t + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.075);
  }

  dispose(): void {
    if (this.captureNode) {
      this.captureNode.onaudioprocess = null;
      try {
        this.captureNode.disconnect();
      } catch {
        // ignore
      }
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
  }
}
