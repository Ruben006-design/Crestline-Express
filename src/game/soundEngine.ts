/**
 * Procedural Web Audio synthesizer for diesel mountain coach SFX.
 * Zero external audio files — 100% synthesized in-browser.
 */
export class BusSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private retarderOsc: OscillatorNode | null = null;
  private retarderGain: GainNode | null = null;

  private gravelSource: AudioBufferSourceNode | null = null;
  private gravelGain: GainNode | null = null;

  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.45;
      master.connect(ctx.destination);
      this.masterGain = master;

      // White noise buffer for air brakes, pneumatic doors, and gravel rumble
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuf;

      // Diesel engine continuous synth
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 180;
      filter.Q.value = 2.2;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.14;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 44;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 88;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(engGain);
      engGain.connect(master);

      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = filter;
      this.engineGain = engGain;

      // Exhaust brake / hydraulic retarder growl synth
      const retFilter = ctx.createBiquadFilter();
      retFilter.type = 'bandpass';
      retFilter.frequency.value = 220;
      retFilter.Q.value = 1.6;

      const retGain = ctx.createGain();
      retGain.gain.value = 0;

      const retOsc = ctx.createOscillator();
      retOsc.type = 'sawtooth';
      retOsc.frequency.value = 95;

      retOsc.connect(retFilter);
      retFilter.connect(retGain);
      retGain.connect(master);
      retOsc.start();

      this.retarderOsc = retOsc;
      this.retarderGain = retGain;

      // Continuous off-road gravel rumble
      const gravelSrc = ctx.createBufferSource();
      gravelSrc.buffer = noiseBuf;
      gravelSrc.loop = true;

      const gravelFilter = ctx.createBiquadFilter();
      gravelFilter.type = 'bandpass';
      gravelFilter.frequency.value = 160;
      gravelFilter.Q.value = 0.8;

      const gGain = ctx.createGain();
      gGain.gain.value = 0;

      gravelSrc.connect(gravelFilter);
      gravelFilter.connect(gGain);
      gGain.connect(master);
      gravelSrc.start();

      this.gravelSource = gravelSrc;
      this.gravelGain = gGain;

      // Dual-tone pneumatic bus horn
      const hGain = ctx.createGain();
      hGain.gain.value = 0;

      const hornFilter = ctx.createBiquadFilter();
      hornFilter.type = 'lowpass';
      hornFilter.frequency.value = 1400;

      const hOsc1 = ctx.createOscillator();
      hOsc1.type = 'sawtooth';
      hOsc1.frequency.value = 262;

      const hOsc2 = ctx.createOscillator();
      hOsc2.type = 'sawtooth';
      hOsc2.frequency.value = 329.6;

      hOsc1.connect(hornFilter);
      hOsc2.connect(hornFilter);
      hornFilter.connect(hGain);
      hGain.connect(master);

      hOsc1.start();
      hOsc2.start();

      this.hornOsc1 = hOsc1;
      this.hornOsc2 = hOsc2;
      this.hornGain = hGain;

      this.initialized = true;
    } catch {
      // Ignore Web Audio errors in headless environments
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateEngine(
    rpmRatio: number,
    throttle: number,
    speedKmh: number,
    offRoad: boolean,
    active: boolean,
    retarderRatio = 0,
  ): void {
    if (!this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain) return;
    const now = this.ctx.currentTime;

    if (!active) {
      this.engineGain.gain.setTargetAtTime(0.03, now, 0.12);
      if (this.gravelGain) this.gravelGain.gain.setTargetAtTime(0, now, 0.08);
      if (this.retarderGain) this.retarderGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const baseFreq = 36 + rpmRatio * 94;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.055);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.055);

    const cutoff = 145 + rpmRatio * 390 + throttle * 250;
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.07);

    const vol = 0.11 + throttle * 0.11 + rpmRatio * 0.055;
    this.engineGain.gain.setTargetAtTime(vol, now, 0.07);

    if (this.retarderOsc && this.retarderGain) {
      const retFreq = 72 + rpmRatio * 95 + speedKmh * 0.65;
      this.retarderOsc.frequency.setTargetAtTime(retFreq, now, 0.06);
      this.retarderGain.gain.setTargetAtTime(retarderRatio * 0.14, now, 0.06);
    }

    if (this.gravelGain) {
      const rumble = offRoad ? Math.min(0.24, (Math.abs(speedKmh) / 40) * 0.24) : 0;
      this.gravelGain.gain.setTargetAtTime(rumble, now, 0.06);
    }
  }

  public playGearShift(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    // Subtle pneumatic shift click/puff
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1200;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.075, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.12);
  }

  public setHorn(active: boolean): void {
    if (!this.ctx || !this.hornGain) return;
    this.hornGain.gain.setTargetAtTime(active ? 0.22 : 0, this.ctx.currentTime, 0.025);
  }

  public playAirBrakeHiss(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.36);
  }

  public playDoorChime(opening: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = opening ? [523.25, 659.25] : [659.25, 493.88];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const gain = this.ctx.createGain();
      const start = now + idx * 0.14;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.3);
    });

    this.playAirBrakeHiss();
  }

  public playBoardingComplete(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = this.ctx.createGain();
      const start = now + idx * 0.09;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.32);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.34);
    });
  }

  public playImpact(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.15, Math.min(1, intensity));

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.35 * clamped, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 600;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.22 * clamped, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.18);
  }

  public dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.retarderOsc?.stop();
      this.gravelSource?.stop();
      this.hornOsc1?.stop();
      this.hornOsc2?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.initialized = false;
  }
}
