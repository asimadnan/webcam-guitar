import { NOTES } from './instrument.js';

// Karplus-Strong: a burst of noise circulating in a loop as long as one wave,
// losing a little energy each time round, sounds like a plucked string.
function renderString(sampleRate, freq, brightness, ring) {
  const seconds = ring * 0.75;
  const period = Math.round(sampleRate / freq + 0.5);
  const loop = new Float32Array(period);
  let low = 0;
  for (let i = 0; i < period; i++) {
    low += (0.12 + 0.75 * brightness) * (Math.random() * 2 - 1 - low);
    loop[i] = low;
  }
  // Plucking a fifth of the way along hollows out some overtones.
  const gap = Math.round(period * 0.2);
  const burst = loop.map((v, i) => v - loop[(i - gap + period) % period]);
  const mean = burst.reduce((sum, v) => sum + v, 0) / period;
  const peak = burst.reduce((max, v) => Math.max(max, Math.abs(v - mean)), 0);
  for (let i = 0; i < period; i++) burst[i] = (burst[i] - mean) / peak;

  const out = new Float32Array(Math.floor(sampleRate * seconds));
  const loss = 10 ** (-3 / (freq * ring));
  for (let i = 0; i < out.length; i++) {
    const at = i % period;
    out[i] = burst[at];
    burst[at] = loss * 0.5 * (burst[at] + burst[(at + 1) % period]);
  }
  const fade = Math.floor(sampleRate * 0.1);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  // Averaging with the next sample shortens the loop by half a sample; `rate`
  // corrects the pitch.
  return { data: out, rate: (freq * (period - 0.5)) / sampleRate };
}

const BRIGHTNESS = [0.15, 0.5, 1];

export class Guitar {
  constructor() {
    // Must be created from a click, or browsers keep it silent.
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.playing = new Map();
    const { ctx } = this;

    this.sounds = NOTES.map((note, i) =>
      BRIGHTNESS.map((b) => {
        const { data, rate } = renderString(ctx.sampleRate, note.freq, b, 7 - i * 0.6);
        const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
        buffer.copyToChannel(data, 0);
        return { buffer, rate };
      }),
    );

    // The wooden body: two gentle resonances and a softened top end.
    const body = this.#filter('peaking', 105, 1.2, 4);
    const top = this.#filter('peaking', 220, 1.4, 3);
    const soften = this.#filter('lowpass', 6500, 0.5);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    const room = ctx.createConvolver();
    room.buffer = this.#roomEcho();
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    body.connect(top).connect(soften).connect(limiter).connect(ctx.destination);
    soften.connect(room).connect(wet).connect(limiter);
    this.input = body;
  }

  #filter(type, freq, q, gain = 0) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.gain.value = gain;
    return f;
  }

  #roomEcho() {
    const { sampleRate } = this.ctx;
    const echo = this.ctx.createBuffer(2, sampleRate * 1.4, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = echo.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.5;
    }
    return echo;
  }

  // A hand laid over the strings.
  mute() {
    for (const { source, gain } of this.playing.values()) {
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      source.stop(this.ctx.currentTime + 0.4);
    }
    this.playing.clear();
  }

  pluck(note, strength = 0.7, u = 0.5, delayMs = 0) {
    const { ctx } = this;
    if (ctx.state === 'suspended') ctx.resume();
    const at = ctx.currentTime + delayMs / 1000;

    // A real string can only ring once at a time.
    const old = this.playing.get(note);
    if (old) {
      old.gain.gain.setTargetAtTime(0, at, 0.008);
      old.source.stop(at + 0.08);
    }

    // Harder, or nearer an end, sounds brighter.
    const bright = strength * 0.7 + Math.abs(u - 0.5) * 0.9;
    const { buffer, rate } = this.sounds[note][bright < 0.4 ? 0 : bright < 0.75 ? 1 : 2];
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = 0.55 * strength;
    const pan = ctx.createStereoPanner();
    pan.pan.value = (note - 2.5) * 0.12;
    source.connect(gain).connect(pan).connect(this.input);
    source.start(at);
    this.playing.set(note, { source, gain });
  }
}
