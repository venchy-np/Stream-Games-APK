/**
 * Always-on Web Audio engine featuring:
 * - CC0 SFX from /public/sfx/ (relative ./sfx/ URLs for seamless web & .exe playback)
 * - Rich layered propeller-plane flight bed (blade-chop LFOs, sub-rumble, wind airflow)
 * - 4 distinct copyright-safe offline instrumental BGM tracks balanced LOW beneath SFX
 *   (also supports dropping custom Google/YouTube Audio Library .mp3 files into /public/music/)
 * - Graceful voiceover hooks (/sfx/vo/*.mp3) for countdown, countries-added, and winners
 */

type SfxKey =
  | 'vote'
  | 'join'
  | 'takeoff'
  | 'boost'
  | 'overtake1'
  | 'overtake2'
  | 'crash1'
  | 'crash2'
  | 'crash3'
  | 'crash4'
  | 'winner'
  | 'firework';

const SFX_URLS: Record<SfxKey, string> = {
  vote: './sfx/vote.wav',
  join: './sfx/join.wav',
  takeoff: './sfx/takeoff.ogg',
  boost: './sfx/boost.ogg',
  overtake1: './sfx/overtake-1.wav',
  overtake2: './sfx/overtake-2.wav',
  crash1: './sfx/crash-1.ogg',
  crash2: './sfx/crash-2.ogg',
  crash3: './sfx/crash-3.ogg',
  crash4: './sfx/crash-4.ogg',
  winner: './sfx/winner.ogg',
  firework: './sfx/firework.ogg',
};

const CRASH_KEYS: SfxKey[] = ['crash1', 'crash2', 'crash3', 'crash4'];
const OVERTAKE_KEYS: SfxKey[] = ['overtake1', 'overtake2'];

interface BgmTrackDef {
  bpm: number;
  chords: number[][];
  melody: number[];
  bass: number[];
}

// 4 upbeat royalty-free instrumental loops cycling cleanly across map themes
const BGM_TRACKS: BgmTrackDef[] = [
  // Track 0: Sunset Valley (Bright C Major adventure)
  {
    bpm: 118,
    chords: [[261.6, 329.6, 392.0], [220.0, 261.6, 329.6], [174.6, 220.0, 261.6], [196.0, 246.9, 293.7]],
    melody: [523.3, 659.3, 587.3, 523.3, 440.0, 523.3, 659.3, 587.3, 349.2, 440.0, 523.3, 440.0, 392.0, 493.9, 587.3, 659.3],
    bass: [130.8, 110.0, 87.3, 98.0],
  },
  // Track 1: Alpine Dawn (Airy G Major soaring)
  {
    bpm: 122,
    chords: [[196.0, 246.9, 293.7], [164.8, 196.0, 246.9], [261.6, 329.6, 392.0], [293.7, 369.9, 440.0]],
    melody: [392.0, 493.9, 587.3, 659.3, 493.9, 587.3, 659.3, 783.9, 523.3, 659.3, 587.3, 523.3, 587.3, 493.9, 440.0, 587.3],
    bass: [98.0, 82.4, 130.8, 146.8],
  },
  // Track 2: Amber Canyon (Warm D Major pulse)
  {
    bpm: 126,
    chords: [[293.7, 369.9, 440.0], [220.0, 277.2, 329.6], [246.9, 293.7, 369.9], [196.0, 246.9, 293.7]],
    melody: [587.3, 587.3, 659.3, 740.0, 659.3, 587.3, 554.4, 440.0, 493.9, 587.3, 740.0, 659.3, 587.3, 493.9, 440.0, 587.3],
    bass: [146.8, 110.0, 123.5, 98.0],
  },
  // Track 3: Twilight Meadow (Crisp A Minor synth sky)
  {
    bpm: 114,
    chords: [[220.0, 261.6, 329.6], [174.6, 220.0, 261.6], [261.6, 329.6, 392.0], [196.0, 246.9, 293.7]],
    melody: [440.0, 523.3, 659.3, 587.3, 523.3, 440.0, 392.0, 440.0, 523.3, 659.3, 783.9, 659.3, 587.3, 523.3, 493.9, 392.0],
    bass: [110.0, 87.3, 130.8, 98.0],
  },
];

function createNoiseBuffer(ctx: AudioContext, seconds = 2.0): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const len = Math.floor(sampleRate * seconds);
  const buffer = ctx.createBuffer(1, len, sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.14) * 0.9));
  }
  return buffer;
}

function floatStereoToInt16Base64(left: Float32Array, right: Float32Array): string {
  const frameCount = Math.min(left.length, right.length);
  const bytes = new Uint8Array(frameCount * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < frameCount; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(i * 4, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(i * 4 + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

interface StreamAudioBridgeGlobal {
  StreamAudioBridge?: {
    onPcmFrame: (base64Pcm: string, sampleRate: number, channels: number) => void;
  };
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private captureNode: ScriptProcessorNode | null = null;
  private silentSink: GainNode | null = null;
  private silentCaptureMode = false;
  private muted = false;
  private buffers = new Map<SfxKey, AudioBuffer>();
  private voBuffers = new Map<string, AudioBuffer | null>();
  private voLoading = new Set<string>();
  private loadingStarted = false;
  private lastCrashAt = 0;
  private lastVoteAt = 0;
  private lastOvertakeAt = 0;
  private gestureBound = false;

  // Low-volume background music loop state
  private bgmTimerId: number | null = null;
  private bgmStep = 0;
  private bgmTrackIndex = 0;

  // Rich continuous prop-plane flight bed
  private fleetOscA: OscillatorNode | null = null;
  private fleetOscB: OscillatorNode | null = null;
  private fleetSub: OscillatorNode | null = null;
  private fleetLfo: OscillatorNode | null = null;
  private fleetFilter: BiquadFilterNode | null = null;
  private fleetGain: GainNode | null = null;

  private focusOscA: OscillatorNode | null = null;
  private focusSub: OscillatorNode | null = null;
  private focusLfo: OscillatorNode | null = null;
  private focusFilter: BiquadFilterNode | null = null;
  private focusGain: GainNode | null = null;

  private windSrc: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    }
  }

  setSilentCaptureMode(enabled: boolean): void {
    this.silentCaptureMode = enabled;
    if (this.ctx && this.masterGain) {
      this.routeMasterOutput(this.ctx, this.masterGain);
    }
  }

  private routeMasterOutput(ctx: AudioContext, master: GainNode): void {
    try {
      master.disconnect();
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
    if (this.silentSink) {
      try {
        this.silentSink.disconnect();
      } catch {
        // ignore
      }
      this.silentSink = null;
    }

    const win = typeof window !== 'undefined' ? (window as unknown as StreamAudioBridgeGlobal) : null;
    if (this.silentCaptureMode && win?.StreamAudioBridge) {
      const processor = ctx.createScriptProcessor(1024, 2, 2);
      const sink = ctx.createGain();
      sink.gain.value = 0;
      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        const bridge = (window as unknown as StreamAudioBridgeGlobal).StreamAudioBridge;
        if (!bridge) return;
        const left = event.inputBuffer.getChannelData(0);
        const right =
          event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : left;
        const outL = event.outputBuffer.getChannelData(0);
        const outR = event.outputBuffer.getChannelData(1);
        outL.fill(0);
        outR.fill(0);
        if (this.muted) return;
        try {
          const b64 = floatStereoToInt16Base64(left, right);
          bridge.onPcmFrame(b64, ctx.sampleRate, 2);
        } catch {
          // ignore transient bridge error
        }
      };
      master.connect(processor);
      processor.connect(sink);
      sink.connect(ctx.destination);
      this.captureNode = processor;
      this.silentSink = sink;
      return;
    }

    master.connect(ctx.destination);
  }

  setBgmTrack(gameNumber: number): void {
    const nextIdx = ((Math.max(1, Math.floor(gameNumber)) - 1) % BGM_TRACKS.length + BGM_TRACKS.length) % BGM_TRACKS.length;
    if (nextIdx !== this.bgmTrackIndex) {
      this.bgmTrackIndex = nextIdx;
      this.bgmStep = 0;
    }
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => undefined);
      }
      this.preloadBuffers();
      this.startBgmScheduler();
      return;
    }

    const tryInit = () => {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => undefined);
        }
        this.preloadBuffers();
        this.startBgmScheduler();
        return true;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;

      try {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : 0.85;
        this.routeMasterOutput(ctx, master);

        // Low-balanced BGM bus so music sits softly behind plane SFX & voiceovers
        const bgmGain = ctx.createGain();
        bgmGain.gain.value = 0.14;
        bgmGain.connect(master);

        this.ctx = ctx;
        this.masterGain = master;
        this.bgmGain = bgmGain;
        this.initEngineBed(ctx, master);
        this.startBgmScheduler();

        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => undefined);
        }
        this.preloadBuffers();
        return ctx.state === 'running';
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.bgmGain = null;
        return false;
      }
    };

    if (tryInit()) return;
    if (this.gestureBound) return;
    this.gestureBound = true;

    const onGesture = () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('click', onGesture);
      window.removeEventListener('keydown', onGesture);
      this.gestureBound = false;
      tryInit();
    };

    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('touchstart', onGesture, { once: true });
    window.addEventListener('click', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
  }

  private startBgmScheduler(): void {
    if (this.bgmTimerId !== null || typeof window === 'undefined') return;
    const scheduleBeat = () => {
      const track = BGM_TRACKS[this.bgmTrackIndex] ?? BGM_TRACKS[0];
      const stepMs = (60_000 / track.bpm) * 0.5; // eighth-note groove
      if (this.ctx && this.bgmGain && this.ctx.state === 'running') {
        this.playBgmStep(this.ctx, this.bgmGain, track, this.bgmStep);
      }
      this.bgmStep = (this.bgmStep + 1) % 16;
      this.bgmTimerId = window.setTimeout(scheduleBeat, stepMs);
    };
    scheduleBeat();
  }

  private playBgmStep(
    ctx: AudioContext,
    bus: GainNode,
    track: BgmTrackDef,
    step: number,
  ): void {
    const now = ctx.currentTime;
    const barIdx = Math.floor(step / 4) % track.chords.length;

    // Soft warm pad chord on each downbeat
    if (step % 4 === 0) {
      const chord = track.chords[barIdx];
      for (const freq of chord) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.11, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.96);
        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 1.0);
      }
    }

    // Gentle bouncing bass pulse on beats
    if (step % 2 === 0) {
      const bassOsc = ctx.createOscillator();
      const bg = ctx.createGain();
      bassOsc.type = 'sine';
      bassOsc.frequency.value = track.bass[barIdx];
      bg.gain.setValueAtTime(0.0001, now);
      bg.gain.linearRampToValueAtTime(0.26, now + 0.02);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      bassOsc.connect(bg);
      bg.connect(bus);
      bassOsc.start(now);
      bassOsc.stop(now + 0.36);
    }

    // Light plucky lead melody (airy, upbeat, non-fatiguing)
    const melFreq = track.melody[step % track.melody.length];
    if (melFreq > 0) {
      const melOsc = ctx.createOscillator();
      const mg = ctx.createGain();
      melOsc.type = 'sine';
      melOsc.frequency.value = melFreq;
      mg.gain.setValueAtTime(0.0001, now);
      mg.gain.linearRampToValueAtTime(0.14, now + 0.015);
      mg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      melOsc.connect(mg);
      mg.connect(bus);
      melOsc.start(now);
      melOsc.stop(now + 0.26);
    }
  }

  private initEngineBed(ctx: AudioContext, master: GainNode): void {
    // --- Layer 1: Multi-plane squadron prop rumble (first 10s of race) ---
    const fleetFilter = ctx.createBiquadFilter();
    fleetFilter.type = 'lowpass';
    fleetFilter.frequency.value = 280;
    fleetFilter.Q.value = 2.2;

    const fleetChopGain = ctx.createGain();
    fleetChopGain.gain.value = 0.8;
    const fleetLfo = ctx.createOscillator();
    fleetLfo.type = 'triangle';
    fleetLfo.frequency.value = 17;
    const fleetLfoAmt = ctx.createGain();
    fleetLfoAmt.gain.value = 0.25;
    fleetLfo.connect(fleetLfoAmt);
    fleetLfoAmt.connect(fleetChopGain.gain);

    const fleetGain = ctx.createGain();
    fleetGain.gain.value = 0;

    const fleetOscA = ctx.createOscillator();
    fleetOscA.type = 'sawtooth';
    fleetOscA.frequency.value = 58;
    const fleetOscB = ctx.createOscillator();
    fleetOscB.type = 'sawtooth';
    fleetOscB.frequency.value = 74;
    const fleetSub = ctx.createOscillator();
    fleetSub.type = 'triangle';
    fleetSub.frequency.value = 34;

    fleetOscA.connect(fleetFilter);
    fleetOscB.connect(fleetFilter);
    fleetSub.connect(fleetFilter);
    fleetFilter.connect(fleetChopGain);
    fleetChopGain.connect(fleetGain);
    fleetGain.connect(master);

    fleetOscA.start();
    fleetOscB.start();
    fleetSub.start();
    fleetLfo.start();

    // --- Layer 2: Focused single cartoon propeller engine (>10s) ---
    const focusFilter = ctx.createBiquadFilter();
    focusFilter.type = 'lowpass';
    focusFilter.frequency.value = 390;
    focusFilter.Q.value = 3.0;

    const focusChopGain = ctx.createGain();
    focusChopGain.gain.value = 0.78;
    const focusLfo = ctx.createOscillator();
    focusLfo.type = 'sine';
    focusLfo.frequency.value = 22;
    const focusLfoAmt = ctx.createGain();
    focusLfoAmt.gain.value = 0.34;
    focusLfo.connect(focusLfoAmt);
    focusLfoAmt.connect(focusChopGain.gain);

    const focusGain = ctx.createGain();
    focusGain.gain.value = 0;

    const focusOscA = ctx.createOscillator();
    focusOscA.type = 'sawtooth';
    focusOscA.frequency.value = 84;
    const focusSub = ctx.createOscillator();
    focusSub.type = 'triangle';
    focusSub.frequency.value = 42;

    focusOscA.connect(focusFilter);
    focusSub.connect(focusFilter);
    focusFilter.connect(focusChopGain);
    focusChopGain.connect(focusGain);
    focusGain.connect(master);

    focusOscA.start();
    focusSub.start();
    focusLfo.start();

    // --- Layer 3: Continuous airflow / rushing wind noise bed ---
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = createNoiseBuffer(ctx, 2.5);
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 740;
    windFilter.Q.value = 0.75;

    const windGain = ctx.createGain();
    windGain.gain.value = 0;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    this.fleetOscA = fleetOscA;
    this.fleetOscB = fleetOscB;
    this.fleetSub = fleetSub;
    this.fleetLfo = fleetLfo;
    this.fleetFilter = fleetFilter;
    this.fleetGain = fleetGain;

    this.focusOscA = focusOscA;
    this.focusSub = focusSub;
    this.focusLfo = focusLfo;
    this.focusFilter = focusFilter;
    this.focusGain = focusGain;

    this.windSrc = windSrc;
    this.windFilter = windFilter;
    this.windGain = windGain;
  }

  updateRaceEngineAudio(active: boolean, raceTimeSec: number, focusedSpeed: number): void {
    if (
      !this.ctx ||
      !this.fleetGain ||
      !this.focusGain ||
      !this.windGain ||
      !this.fleetOscA ||
      !this.fleetOscB ||
      !this.fleetSub ||
      !this.fleetLfo ||
      !this.fleetFilter ||
      !this.focusOscA ||
      !this.focusSub ||
      !this.focusLfo ||
      !this.focusFilter ||
      !this.windFilter
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.ctx.state !== 'running') {
      this.fleetGain.gain.setTargetAtTime(0, now, 0.14);
      this.focusGain.gain.setTargetAtTime(0, now, 0.14);
      this.windGain.gain.setTargetAtTime(0, now, 0.14);
      return;
    }

    const speedRatio = Math.max(0.65, Math.min(1.65, focusedSpeed / 96));
    const focusBlend = Math.max(0, Math.min(1, (raceTimeSec - 9.4) / 1.2));
    const fleetTarget = 0.056 * (1 - focusBlend);
    const focusTarget = 0.068 * (0.26 + 0.74 * focusBlend);
    const windTarget = 0.048 * Math.min(1.3, 0.55 + speedRatio * 0.45);

    this.fleetGain.gain.setTargetAtTime(fleetTarget, now, 0.16);
    this.focusGain.gain.setTargetAtTime(focusTarget, now, 0.16);
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.2);

    this.fleetOscA.frequency.setTargetAtTime(56 * speedRatio, now, 0.16);
    this.fleetOscB.frequency.setTargetAtTime(71 * speedRatio, now, 0.16);
    this.fleetSub.frequency.setTargetAtTime(32 * speedRatio, now, 0.16);
    this.fleetLfo.frequency.setTargetAtTime(15 + 5 * speedRatio, now, 0.2);
    this.fleetFilter.frequency.setTargetAtTime(220 + 140 * speedRatio, now, 0.2);

    this.focusOscA.frequency.setTargetAtTime(78 * speedRatio, now, 0.12);
    this.focusSub.frequency.setTargetAtTime(39 * speedRatio, now, 0.12);
    this.focusLfo.frequency.setTargetAtTime(18 + 8 * speedRatio, now, 0.14);
    this.focusFilter.frequency.setTargetAtTime(290 + 210 * speedRatio, now, 0.16);

    this.windFilter.frequency.setTargetAtTime(540 + 420 * speedRatio, now, 0.18);
  }

  private preloadBuffers(): void {
    if (this.loadingStarted || !this.ctx) return;
    this.loadingStarted = true;
    const ctx = this.ctx;

    (Object.entries(SFX_URLS) as Array<[SfxKey, string]>).forEach(([key, url]) => {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((data) => (data && this.ctx === ctx ? ctx.decodeAudioData(data) : null))
        .then((decoded) => {
          if (decoded && this.ctx === ctx) {
            this.buffers.set(key, decoded);
          }
        })
        .catch(() => undefined);
    });
  }

  private isReady(): boolean {
    return this.ctx !== null && this.masterGain !== null && this.ctx.state === 'running';
  }

  private playBuffer(key: SfxKey, volume = 0.65, playbackRate = 1.0, delaySec = 0): boolean {
    if (!this.isReady() || !this.ctx || !this.masterGain) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(this.ctx.currentTime + delaySec);
    return true;
  }

  /**
   * Drop-in voiceover loader & player for sliced TTS clips placed inside /public/sfx/vo/<key>.mp3.
   * Fails silently if clips have not been added yet (zero console errors).
   */
  private playVoClip(voKey: string, volume = 0.95, delaySec = 0): Promise<number> {
    if (!this.isReady() || !this.ctx || !this.masterGain) return Promise.resolve(0);
    const ctx = this.ctx;
    const master = this.masterGain;

    const existing = this.voBuffers.get(voKey);
    if (existing !== undefined) {
      if (!existing) return Promise.resolve(0);
      const src = ctx.createBufferSource();
      src.buffer = existing;
      const g = ctx.createGain();
      g.gain.value = volume;
      src.connect(g);
      g.connect(master);
      src.start(ctx.currentTime + delaySec);
      return Promise.resolve(existing.duration);
    }

    if (this.voLoading.has(voKey)) return Promise.resolve(0);
    this.voLoading.add(voKey);

    return fetch(`./sfx/vo/${voKey}.mp3`)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((data) => (data && this.ctx === ctx ? ctx.decodeAudioData(data) : null))
      .then((decoded) => {
        this.voBuffers.set(voKey, decoded);
        if (!decoded || this.ctx !== ctx) return 0;
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        const g = ctx.createGain();
        g.gain.value = volume;
        src.connect(g);
        g.connect(master);
        src.start(ctx.currentTime + delaySec);
        return decoded.duration;
      })
      .catch(() => {
        this.voBuffers.set(voKey, null);
        return 0;
      })
      .finally(() => {
        this.voLoading.delete(voKey);
      });
  }

  playCountdownVo(step: '3' | '2' | '1' | 'go'): void {
    this.playVoClip(`countdown_${step}`, 0.95);
  }

  playCountriesAddedVo(voKey: string): void {
    this.playVoClip(voKey, 0.95);
  }

  playWinnerVo(countryCode: string): void {
    const code = countryCode.toLowerCase();
    this.playVoClip(`country_${code}`, 0.95).then((dur) => {
      if (dur > 0) {
        this.playVoClip('winner_suffix', 0.95, Math.max(0.05, dur - 0.04));
      }
    });
  }

  playVote(): void {
    if (!this.isReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastVoteAt < 0.14) return;
    this.lastVoteAt = now;
    const pitch = 0.92 + Math.random() * 0.24;
    this.playBuffer('vote', 0.36, pitch);
  }

  playJoin(): void {
    if (!this.isReady()) return;
    this.playBuffer('join', 0.48, 1.0);
  }

  playPointsAward(): void {
    if (!this.isReady()) return;
    this.playBuffer('vote', 0.44, 1.18);
    this.playBuffer('vote', 0.38, 1.38, 0.12);
  }

  playTakeoff(): void {
    if (!this.isReady()) return;
    this.playBuffer('takeoff', 0.68, 1.0);
    this.playBuffer('boost', 0.46, 0.95, 0.24);
  }

  playOvertake(): void {
    if (!this.isReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastOvertakeAt < 0.28) return;
    this.lastOvertakeAt = now;
    const key = OVERTAKE_KEYS[Math.floor(Math.random() * OVERTAKE_KEYS.length)];
    this.playBuffer(key, 0.56, 0.92 + Math.random() * 0.2);
  }

  playCrash(): void {
    if (!this.isReady() || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrashAt < 0.16) return;
    this.lastCrashAt = now;
    const key = CRASH_KEYS[Math.floor(Math.random() * CRASH_KEYS.length)];
    this.playBuffer(key, 0.66, 0.9 + Math.random() * 0.22);
  }

  playWinner(): void {
    if (!this.isReady()) return;
    this.playBuffer('firework', 0.52, 1.0);
    this.playBuffer('winner', 0.72, 1.0, 0.08);
  }

  dispose(): void {
    this.loadingStarted = false;
    this.buffers.clear();
    if (this.bgmTimerId !== null) {
      window.clearTimeout(this.bgmTimerId);
      this.bgmTimerId = null;
    }
    try {
      this.fleetOscA?.stop();
      this.fleetOscB?.stop();
      this.fleetSub?.stop();
      this.fleetLfo?.stop();
      this.focusOscA?.stop();
      this.focusSub?.stop();
      this.focusLfo?.stop();
      this.windSrc?.stop();
    } catch {
      // Ignore already-stopped nodes
    }
    this.fleetOscA = null;
    this.fleetOscB = null;
    this.fleetSub = null;
    this.fleetLfo = null;
    this.fleetFilter = null;
    this.fleetGain = null;
    this.focusOscA = null;
    this.focusSub = null;
    this.focusLfo = null;
    this.focusFilter = null;
    this.focusGain = null;
    this.windSrc = null;
    this.windFilter = null;
    this.windGain = null;
    this.bgmGain = null;
    if (this.captureNode) {
      try {
        this.captureNode.disconnect();
      } catch {
        // ignore
      }
      this.captureNode.onaudioprocess = null;
      this.captureNode = null;
    }
    if (this.silentSink) {
      try {
        this.silentSink.disconnect();
      } catch {
        // ignore
      }
      this.silentSink = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.masterGain = null;
    }
  }
}
