import type { GrainKind, PhysicsEvent } from './types';
import { WORLD_W } from './types';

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

/**
 * Pure binaural Web Audio API ASMR foley synthesizer.
 * Zero BGM, zero melodic synths — strictly tactile dry-grain clicks,
 * slate taps, teak wood contacts, kinetic-energy friction whispers,
 * and organic refill pouring cascades.
 */
export class AsmrAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private dryNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private roomConvolver: ConvolverNode | null = null;

  // Continuous friction bed nodes (real-time modulated by moving grains!)
  private rustleGain: GainNode | null = null;
  private rustleFilter: BiquadFilterNode | null = null;
  private rustlePan: StereoPannerNode | null = null;
  private pourGain: GainNode | null = null;
  private pourFilter: BiquadFilterNode | null = null;

  private muted = false;
  private volume = 0.85;
  private unlocked = false;
  private silentCaptureMode = false;
  private captureNode: ScriptProcessorNode | null = null;
  private zeroSink: GainNode | null = null;

  // Polyphony and timing guards so 24/7 audio stays velvety & never clips
  private lastGrainClickAt = 0;
  private lastWoodClickAt = 0;
  private lastSlateTapAt = 0;
  private lastPourTickAt = 0;
  private smoothEnergy = 0;
  private smoothPour = 0;

  public unlock(): void {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      let ctx: AudioContext;
      try {
        ctx = new AudioCtx({ sampleRate: 48000, latencyHint: 'interactive' });
      } catch {
        ctx = new AudioCtx({ latencyHint: 'interactive' });
      }
      this.ctx = ctx;

      // Gentle close-mic master conditioning chain
      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = 95;

      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 3900;
      presence.Q.value = 0.9;
      presence.gain.value = 2.2;

      const silkRollOff = ctx.createBiquadFilter();
      silkRollOff.type = 'lowpass';
      silkRollOff.frequency.value = 11800;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 14;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;
      this.compressor = comp;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      this.masterGain = master;

      // Tiny deadened studio-booth impulse response (~0.13s) for authentic intimate depth
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createStudioImpulse(ctx);
      this.roomConvolver = convolver;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.15;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.92;

      // Route graph
      comp.connect(highPass);
      highPass.connect(presence);
      presence.connect(silkRollOff);
      silkRollOff.connect(dryGain);
      silkRollOff.connect(convolver);
      convolver.connect(wetGain);
      dryGain.connect(master);
      wetGain.connect(master);
      this.routeMasterOutput(ctx, master);

      // Pre-bake white & pink noise buffers once
      this.dryNoiseBuffer = this.createNoiseBuffer(ctx, 2.0, false);
      this.pinkNoiseBuffer = this.createNoiseBuffer(ctx, 2.5, true);

      // Continuous grain-push friction whisper bed (silent until grains move!)
      this.setupFrictionBeds(ctx);

      this.unlocked = true;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
    } catch {
      // Fail quietly if Web Audio blocked in sandbox
    }
  }

  private createStudioImpulse(ctx: AudioContext): AudioBuffer {
    const duration = 0.13;
    const len = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 3.2);
        // Very subtle early slate reflection
        const early = i === Math.floor(len * 0.12) ? 0.35 : 0;
        data[i] = ((Math.random() * 2 - 1) * env * 0.25) + early * (ch === 0 ? 1 : 0.85);
      }
    }
    return buffer;
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number, pink: boolean): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const out = buf.getChannelData(0);
    if (!pink) {
      for (let i = 0; i < len; i++) {
        out[i] = Math.random() * 2 - 1;
      }
    } else {
      // Paul Kellet refined pink noise approximation (organic dry hiss without harshness)
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.065;
        b6 = white * 0.115926;
      }
    }
    return buf;
  }

  private setupFrictionBeds(ctx: AudioContext): void {
    if (!this.pinkNoiseBuffer || !this.compressor) return;

    // 1. Sliding dry-grain friction rustle (driven directly by physics kinetic energy)
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 3400;
    filter.Q.value = 1.65;

    const pan = ctx.createStereoPanner();
    pan.pan.value = 0;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(pan);
    pan.connect(gain);
    gain.connect(this.compressor);
    src.start();

    this.rustleFilter = filter;
    this.rustlePan = pan;
    this.rustleGain = gain;

    // 2. Smooth refill pouring wash layer
    const pSrc = ctx.createBufferSource();
    pSrc.buffer = this.pinkNoiseBuffer;
    pSrc.loop = true;

    const pFilter = ctx.createBiquadFilter();
    pFilter.type = 'bandpass';
    pFilter.frequency.value = 2600;
    pFilter.Q.value = 0.9;

    const pGain = ctx.createGain();
    pGain.gain.value = 0;

    pSrc.connect(pFilter);
    pFilter.connect(pGain);
    pGain.connect(this.compressor);
    pSrc.start();

    this.pourFilter = pFilter;
    this.pourGain = pGain;
  }

  public setSilentCaptureMode(enabled: boolean): void {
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
    if (this.zeroSink) {
      try {
        this.zeroSink.disconnect();
      } catch {
        // ignore
      }
      this.zeroSink = null;
    }

    const win = typeof window !== 'undefined' ? (window as unknown as StreamAudioBridgeGlobal) : null;
    if (this.silentCaptureMode && win?.StreamAudioBridge && typeof ctx.createScriptProcessor === 'function') {
      // 2048 stereo samples (~42.6ms at 48kHz) keeps RTMP AAC feed smooth with zero local speaker output
      const proc = ctx.createScriptProcessor(2048, 2, 2);
      const zero = ctx.createGain();
      zero.gain.value = 0;
      proc.onaudioprocess = (event: AudioProcessingEvent) => {
        const bridge = (window as unknown as StreamAudioBridgeGlobal).StreamAudioBridge;
        if (!bridge?.onPcmFrame || this.muted) return;
        const left = event.inputBuffer.getChannelData(0);
        const right =
          event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : left;
        const outL = event.outputBuffer.getChannelData(0);
        const outR = event.outputBuffer.getChannelData(1);
        outL.fill(0);
        outR.fill(0);
        try {
          const b64 = floatStereoToInt16Base64(left, right);
          bridge.onPcmFrame(b64, ctx.sampleRate || 48000, 2);
        } catch {
          // ignore transient bridge error
        }
      };
      master.connect(proc);
      proc.connect(zero);
      zero.connect(ctx.destination);
      this.captureNode = proc;
      this.zeroSink = zero;
      return;
    }

    master.connect(ctx.destination);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, now, 0.03);
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public silenceContinuous(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.smoothEnergy = 0;
    this.smoothPour = 0;
    this.rustleGain?.gain.setTargetAtTime(0, now, 0.04);
    this.pourGain?.gain.setTargetAtTime(0, now, 0.05);
  }

  /** Updates real-time sliding/rustling friction bed from live physics energy */
  public updateContinuousBeds(
    kineticEnergy: number,
    stickContactEnergy: number,
    activePanX: number,
    isRefilling: boolean,
    spawnedThisFrame: number,
    paused: boolean
  ): void {
    if (!this.ctx || !this.unlocked || this.ctx.state !== 'running' || paused || this.muted) {
      if (this.smoothEnergy > 0.001 || this.smoothPour > 0.001) {
        this.silenceContinuous();
      }
      return;
    }

    const now = this.ctx.currentTime;
    const targetRustle = Math.min(
      0.26,
      (kineticEnergy / 2800) * 0.14 + Math.min(0.18, stickContactEnergy * 0.055)
    );
    const prevEnergy = this.smoothEnergy;
    this.smoothEnergy += (targetRustle - this.smoothEnergy) * 0.22;

    if (this.rustleGain && this.rustleFilter && this.rustlePan) {
      if (Math.abs(this.smoothEnergy - prevEnergy) > 0.0015 || (this.smoothEnergy < 0.002 && prevEnergy >= 0.002)) {
        this.rustleGain.gain.setTargetAtTime(this.smoothEnergy < 0.002 ? 0 : this.smoothEnergy, now, 0.045);
        const freq = 2600 + Math.min(3400, (kineticEnergy / 1200) * 2100 + stickContactEnergy * 700);
        this.rustleFilter.frequency.setTargetAtTime(freq, now, 0.05);
        const panVal = Math.max(-0.8, Math.min(0.8, (activePanX / WORLD_W) * 2 - 1));
        this.rustlePan.pan.setTargetAtTime(panVal, now, 0.08);
      }
    }

    const targetPour = isRefilling ? Math.min(0.24, 0.05 + spawnedThisFrame * 0.045) : 0;
    const prevPour = this.smoothPour;
    this.smoothPour += (targetPour - this.smoothPour) * 0.16;
    if (this.pourGain && this.pourFilter) {
      if (Math.abs(this.smoothPour - prevPour) > 0.002 || (this.smoothPour < 0.002 && prevPour >= 0.002)) {
        this.pourGain.gain.setTargetAtTime(this.smoothPour < 0.002 ? 0 : this.smoothPour, now, 0.06);
        this.pourFilter.frequency.setTargetAtTime(2200 + Math.sin(now * 3.1) * 450, now, 0.08);
      }
    }
  }

  /** Consumes discrete physics events and schedules crisp binaural micro-impacts */
  public playEvents(events: PhysicsEvent[], paused: boolean): void {
    if (!this.ctx || !this.unlocked || this.ctx.state !== 'running' || paused || this.muted || events.length === 0) return;

    const now = this.ctx.currentTime;
    // Cap burst density per frame so big cascades feel granular, never noisy
    let grainClicks = 0;
    let pourTicks = 0;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const pan = Math.max(-0.82, Math.min(0.82, (ev.x / WORLD_W) * 2 - 1));
      const vol = Math.max(0.08, Math.min(1, ev.intensity));

      if (ev.type === 'slate_tap') {
        if (now - this.lastSlateTapAt > 0.075) {
          this.lastSlateTapAt = now;
          this.triggerSlateTap(now, pan, vol);
        }
      } else if (ev.type === 'wood_click') {
        if (now - this.lastWoodClickAt > 0.055) {
          this.lastWoodClickAt = now;
          this.triggerWoodClick(now, pan, vol);
        }
      } else if (ev.type === 'pour_land') {
        if (pourTicks < 3 && now - this.lastPourTickAt > 0.014) {
          this.lastPourTickAt = now;
          pourTicks++;
          this.triggerGrainClick(now + Math.random() * 0.012, pan, vol * 0.58, ev.kind ?? 'rice');
        }
      } else if (ev.type === 'grain_hit' || ev.type === 'chopstick_grain') {
        if (grainClicks < 4 && now - this.lastGrainClickAt > 0.016) {
          this.lastGrainClickAt = now;
          grainClicks++;
          const scale = ev.type === 'chopstick_grain' ? 0.85 : 0.62;
          this.triggerGrainClick(now + Math.random() * 0.008, pan, vol * scale, ev.kind ?? 'rice');
        }
      }
    }
  }

  /** Dry rice clink vs warmer denser red lentil matte clack */
  private triggerGrainClick(time: number, pan: number, intensity: number, kind: GrainKind): void {
    const ctx = this.ctx!;
    if (!this.dryNoiseBuffer || !this.compressor) return;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, time);
    panner.connect(this.compressor);

    const pitchJitter = 0.88 + Math.random() * 0.28;

    // Layer 1: Ultra-short micro transient snap (hull-on-hull / hull-on-slate)
    const snap = ctx.createBufferSource();
    snap.buffer = this.dryNoiseBuffer;
    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'bandpass';
    snapFilter.frequency.value = (kind === 'rice' ? 5200 : 2850) * pitchJitter;
    snapFilter.Q.value = kind === 'rice' ? 3.2 : 2.5;

    const snapGain = ctx.createGain();
    const peak = intensity * (kind === 'rice' ? 0.28 : 0.34);
    const dur = kind === 'rice' ? 0.011 : 0.016;
    snapGain.gain.setValueAtTime(0.0001, time);
    snapGain.gain.exponentialRampToValueAtTime(peak, time + 0.0012);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    snap.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(panner);
    snap.start(time, Math.random() * 1.4, dur + 0.008);

    // Layer 2: Damped micro resonant body (distinct material identity!)
    const osc = ctx.createOscillator();
    osc.type = kind === 'rice' ? 'triangle' : 'sine';
    const baseFreq = kind === 'rice' ? 2350 : 1280;
    osc.frequency.setValueAtTime(baseFreq * pitchJitter * 1.12, time);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * pitchJitter * 0.84, time + 0.014);

    const bodyGain = ctx.createGain();
    const bodyPeak = intensity * (kind === 'rice' ? 0.042 : 0.068);
    bodyGain.gain.setValueAtTime(0.0001, time);
    bodyGain.gain.exponentialRampToValueAtTime(bodyPeak, time + 0.001);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + (kind === 'rice' ? 0.013 : 0.019));

    osc.connect(bodyGain);
    bodyGain.connect(panner);
    osc.start(time);
    osc.stop(time + 0.025);
  }

  /** Teak chopstick tip gently tapping the matte charcoal slate stone */
  private triggerSlateTap(time: number, pan: number, intensity: number): void {
    const ctx = this.ctx!;
    if (!this.dryNoiseBuffer || !this.compressor) return;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, time);
    panner.connect(this.compressor);

    const jitter = 0.9 + Math.random() * 0.22;

    // Warm hollow wood-on-stone body thud
    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(440 * jitter, time);
    body.frequency.exponentialRampToValueAtTime(195 * jitter, time + 0.032);

    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, time);
    bGain.gain.exponentialRampToValueAtTime(0.19 * intensity, time + 0.0018);
    bGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.038);

    body.connect(bGain);
    bGain.connect(panner);
    body.start(time);
    body.stop(time + 0.046);

    // Crisp slate tip contact tick
    const tick = ctx.createBufferSource();
    tick.buffer = this.dryNoiseBuffer;
    const tf = ctx.createBiquadFilter();
    tf.type = 'bandpass';
    tf.frequency.value = 2350 * jitter;
    tf.Q.value = 4.0;

    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.0001, time);
    tGain.gain.exponentialRampToValueAtTime(0.28 * intensity, time + 0.0009);
    tGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.016);

    tick.connect(tf);
    tf.connect(tGain);
    tGain.connect(panner);
    tick.start(time, Math.random() * 1.2, 0.025);
  }

  /** Delicate wooden chopstick tip click with warm hollow teak wood resonance */
  private triggerWoodClick(time: number, pan: number, intensity: number): void {
    const ctx = this.ctx!;
    if (!this.dryNoiseBuffer || !this.compressor) return;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, time);
    panner.connect(this.compressor);

    const jitter = 0.91 + Math.random() * 0.2;

    // Fundamental warm teak wood body
    const wood = ctx.createOscillator();
    wood.type = 'sine';
    wood.frequency.setValueAtTime(980 * jitter, time);
    wood.frequency.exponentialRampToValueAtTime(620 * jitter, time + 0.022);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.13 * intensity, time + 0.0011);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.026);

    wood.connect(g);
    g.connect(panner);
    wood.start(time);
    wood.stop(time + 0.032);

    // Subtle upper wood harmonic
    const woodHi = ctx.createOscillator();
    woodHi.type = 'triangle';
    woodHi.frequency.setValueAtTime(1920 * jitter, time);
    woodHi.frequency.exponentialRampToValueAtTime(1320 * jitter, time + 0.013);

    const gh = ctx.createGain();
    gh.gain.setValueAtTime(0.0001, time);
    gh.gain.exponentialRampToValueAtTime(0.06 * intensity, time + 0.0009);
    gh.gain.exponentialRampToValueAtTime(0.0001, time + 0.015);

    woodHi.connect(gh);
    gh.connect(panner);
    woodHi.start(time);
    woodHi.stop(time + 0.02);

    // Dry tip-to-tip fiber transient
    const snap = ctx.createBufferSource();
    snap.buffer = this.dryNoiseBuffer;
    const sf = ctx.createBiquadFilter();
    sf.type = 'bandpass';
    sf.frequency.value = 3550 * jitter;
    sf.Q.value = 3.6;

    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, time);
    sg.gain.exponentialRampToValueAtTime(0.24 * intensity, time + 0.0008);
    sg.gain.exponentialRampToValueAtTime(0.0001, time + 0.012);

    snap.connect(sf);
    sf.connect(sg);
    sg.connect(panner);
    snap.start(time, Math.random() * 1.1, 0.02);
  }

  public dispose(): void {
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
      void this.ctx.close();
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
