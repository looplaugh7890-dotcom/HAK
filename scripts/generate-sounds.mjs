#!/usr/bin/env node
/**
 * generate-sounds.mjs
 * -------------------
 * Synthesizes the chess application's sound effects as real, playable
 * 16-bit PCM mono WAV files (44100 Hz) using only Node built-ins.
 *
 * Everything here is generated from scratch (oscillators + shaped white
 * noise), so the resulting files are original works with no third-party
 * audio licensing concerns.  See public/sounds/README.md.
 *
 * Usage:  node scripts/generate-sounds.mjs
 */

import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE = 44100;
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sounds');
const TARGET_PEAK = 0.85; // normalise every sound to this peak (headroom, no clipping)

/* ------------------------------------------------------------------ *
 * Deterministic white noise (mulberry32) so output is reproducible
 * ------------------------------------------------------------------ */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function whiteNoise(n, seed) {
  const rnd = mulberry32(seed);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rnd() * 2 - 1;
  return out;
}

/* ------------------------------------------------------------------ *
 * Filters
 * ------------------------------------------------------------------ */
// One-pole low-pass, optionally cascaded for a steeper slope.
function lowpass(x, fc, poles = 2) {
  const a = 1 - Math.exp((-2 * Math.PI * fc) / SAMPLE_RATE);
  let out = Float32Array.from(x);
  for (let p = 0; p < poles; p++) {
    const o = new Float32Array(out.length);
    let y = 0;
    for (let i = 0; i < out.length; i++) {
      y += a * (out[i] - y);
      o[i] = y;
    }
    out = o;
  }
  return out;
}

// One-pole high-pass (keeps knocks from turning into muddy rumble).
function highpass(x, fc) {
  const dt = 1 / SAMPLE_RATE;
  const alpha = 1 / (1 + 2 * Math.PI * fc * dt);
  const o = new Float32Array(x.length);
  let yPrev = 0;
  let xPrev = x.length ? x[0] : 0;
  for (let i = 0; i < x.length; i++) {
    const y = alpha * (yPrev + x[i] - xPrev);
    o[i] = y;
    yPrev = y;
    xPrev = x[i];
  }
  return o;
}

// State-variable band-pass: this is what turns static-y noise into
// a resonant, woody "knack" (the body of the piece resonating).
function bandpass(x, fc, q) {
  const f = 2 * Math.sin((Math.PI * fc) / SAMPLE_RATE);
  const dq = 1 / q;
  const o = new Float32Array(x.length);
  let low = 0;
  let band = 0;
  for (let i = 0; i < x.length; i++) {
    const high = x[i] - low - dq * band;
    band += f * high;
    low += f * band;
    o[i] = band;
  }
  return o;
}

/* ------------------------------------------------------------------ *
 * Envelope / buffer helpers
 * ------------------------------------------------------------------ */
// Fast linear attack, exponential decay, short linear release so a
// truncated buffer never ends on a discontinuity (no clicks).
function envAt(t, dur, tau, attack, release) {
  const a = t < attack ? t / attack : 1;
  let e = a * Math.exp(-t / tau);
  if (release > 0 && t > dur - release) {
    e *= Math.max(0, (dur - t) / release);
  }
  return e;
}

function peakOf(x) {
  let p = 0;
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i]);
    if (v > p) p = v;
  }
  return p;
}

function rmsOf(x) {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, x.length));
}

// Fraction of signal energy above `fc` Hz (proves a sound is warm, not harsh).
function highEnergyShare(x, fc = 2000) {
  const hi = highpass(x, fc);
  const total = rmsOf(x);
  if (total <= 1e-9) return 0;
  return (rmsOf(hi) / total) ** 2;
}

function addTo(buf, startSec, mono) {
  const s0 = Math.round(startSec * SAMPLE_RATE);
  for (let i = 0; i < mono.length; i++) {
    const idx = s0 + i;
    if (idx >= 0 && idx < buf.length) buf[idx] += mono[i];
  }
}

/* ------------------------------------------------------------------ *
 * Synthesis primitives
 * ------------------------------------------------------------------ */

/**
 * Percussive knock: filtered noise burst (the "click"/contact) optionally
 * mixed with a pitch-dropping sine thump (the mass of the piece).
 */
function addKnock(buf, opts) {
  const {
    start = 0,
    dur,
    noiseAmp = 0,
    noiseFc = 1500,
    noiseQ = 4,
    noiseMode = 'bp', // 'bp' | 'lp'
    noiseTau = 0.02,
    hp = 0,
    seed = 1,
    thumpAmp = 0,
    fStart = 200,
    fEnd = 175,
    thumpTau = 0.025,
    attack = 0.0008,
    release = 0.012,
  } = opts;

  const n = Math.round(dur * SAMPLE_RATE);
  const out = new Float32Array(n);

  if (noiseAmp > 0) {
    let src = whiteNoise(n, seed);
    if (hp > 0) src = highpass(src, hp);
    src = noiseMode === 'bp' ? bandpass(src, noiseFc, noiseQ) : lowpass(src, noiseFc, 2);
    const p = peakOf(src);
    if (p > 0) for (let i = 0; i < n; i++) src[i] /= p; // predictable level
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      out[i] += src[i] * envAt(t, dur, noiseTau, attack, release) * noiseAmp;
    }
  }

  if (thumpAmp > 0) {
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      // slight downward pitch sweep = the wooden "body" of the knock
      const f = fEnd + (fStart - fEnd) * Math.exp(-t / 0.012);
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      out[i] += Math.sin(phase) * envAt(t, dur, thumpTau, attack, release) * thumpAmp;
    }
  }

  addTo(buf, start, out);
  return out;
}

/**
 * Tonal note with harmonics (used for chimes and arpeggios).
 */
function addTone(buf, opts) {
  const {
    start = 0,
    dur,
    freq,
    amp = 1,
    tau = 0.1,
    attack = 0.004,
    release = 0.02,
    harmonics = [[1, 1]],
  } = opts;

  const n = Math.round(dur * SAMPLE_RATE);
  const out = new Float32Array(n);
  let phase = 0;
  const step = (2 * Math.PI * freq) / SAMPLE_RATE;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    phase += step;
    let s = 0;
    for (const [mult, a] of harmonics) s += a * Math.sin(phase * mult);
    out[i] = s * envAt(t, dur, tau, attack, release) * amp;
  }
  addTo(buf, start, out);
  return out;
}

/**
 * Bell-ish tone: slightly inharmonic partials with individually
 * staggered decays (higher partials die faster) -> clear chime.
 */
function addBell(buf, opts) {
  const { start = 0, dur, freq, amp = 1, tau = 0.12, attack = 0.003, release = 0.03 } = opts;
  const partials = [
    [1.0, 1.0, 1.0],
    [2.01, 0.4, 0.65],
    [3.02, 0.2, 0.45],
    [4.06, 0.1, 0.3],
    [5.4, 0.05, 0.2],
  ];
  const n = Math.round(dur * SAMPLE_RATE);
  const out = new Float32Array(n);
  for (const [mult, a, k] of partials) {
    let phase = 0;
    const step = (2 * Math.PI * freq * mult) / SAMPLE_RATE;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      phase += step;
      out[i] += Math.sin(phase) * envAt(t, dur, tau * k, attack, release) * a;
    }
  }
  const p = peakOf(out);
  if (p > 0) for (let i = 0; i < n; i++) out[i] = (out[i] / p) * amp;
  addTo(buf, start, out);
}

/* ------------------------------------------------------------------ *
 * The actual sound designs
 * ------------------------------------------------------------------ */

function sec(ms) {
  return ms / 1000;
}

/** Soft wooden knock: noise burst + ~180 Hz thump, ~90 ms. */
function makeMove() {
  const buf = new Float32Array(Math.round(sec(90) * SAMPLE_RATE));
  addKnock(buf, {
    dur: sec(78),
    noiseAmp: 0.85,
    noiseFc: 1350,
    noiseQ: 4.5,
    hp: 400,
    noiseTau: 0.016,
    seed: 11,
    thumpAmp: 0.95,
    fStart: 245,
    fEnd: 178,
    thumpTau: 0.024,
    release: 0.014,
  });
  return buf;
}

/** Harder, lower, longer, noisier than move: ~140 ms. */
function makeCapture() {
  const buf = new Float32Array(Math.round(sec(140) * SAMPLE_RATE));
  // main body
  addKnock(buf, {
    dur: sec(130),
    noiseAmp: 1.0,
    noiseFc: 950,
    noiseQ: 3.2,
    hp: 250,
    noiseTau: 0.03,
    seed: 23,
    thumpAmp: 1.05,
    fStart: 195,
    fEnd: 128,
    thumpTau: 0.04,
    release: 0.02,
  });
  // sharp contact transient for extra "crunch"
  addKnock(buf, {
    dur: sec(34),
    noiseAmp: 0.5,
    noiseFc: 2900,
    noiseQ: 2.4,
    hp: 900,
    noiseTau: 0.008,
    seed: 24,
    release: 0.006,
  });
  return buf;
}

/** Brighter urgent double-tap, two knocks ~60 ms apart. */
function makeCheck() {
  const buf = new Float32Array(Math.round(sec(132) * SAMPLE_RATE));
  const tap = (start, seed, gain) => {
    addKnock(buf, {
      start,
      dur: sec(66),
      noiseAmp: 0.8 * gain,
      noiseFc: 2700,
      noiseQ: 5,
      hp: 700,
      noiseTau: 0.012,
      seed,
      thumpAmp: 0.85 * gain,
      fStart: 395,
      fEnd: 305,
      thumpTau: 0.017,
      release: 0.012,
    });
  };
  tap(0, 31, 1.0);
  tap(sec(60), 32, 0.92);
  return buf;
}

/** Double knock (rook + king), two thumps ~80 ms apart, lower than check. */
function makeCastle() {
  const buf = new Float32Array(Math.round(sec(172) * SAMPLE_RATE));
  // rook
  addKnock(buf, {
    start: 0,
    dur: sec(86),
    noiseAmp: 0.85,
    noiseFc: 1050,
    noiseQ: 4,
    hp: 300,
    noiseTau: 0.02,
    seed: 41,
    thumpAmp: 0.95,
    fStart: 185,
    fEnd: 145,
    thumpTau: 0.028,
    release: 0.014,
  });
  // king (heavier, lower)
  addKnock(buf, {
    start: sec(80),
    dur: sec(90),
    noiseAmp: 0.9,
    noiseFc: 820,
    noiseQ: 4,
    hp: 250,
    noiseTau: 0.026,
    seed: 42,
    thumpAmp: 1.05,
    fStart: 150,
    fEnd: 112,
    thumpTau: 0.034,
    release: 0.016,
  });
  return buf;
}

/** Short ascending two-note chime (bell-ish). */
function makePromote() {
  const buf = new Float32Array(Math.round(sec(360) * SAMPLE_RATE));
  addBell(buf, { start: 0, dur: sec(230), freq: 523.25, amp: 0.72, tau: 0.1 }); // C5
  addBell(buf, { start: sec(120), dur: sec(240), freq: 783.99, amp: 0.78, tau: 0.12 }); // G5
  return buf;
}

/** Dull muted thud, heavily low-passed, ~70 ms. */
function makeIllegal() {
  const buf = new Float32Array(Math.round(sec(70) * SAMPLE_RATE));
  addKnock(buf, {
    dur: sec(64),
    noiseAmp: 1.0,
    noiseMode: 'lp',
    noiseFc: 480,
    noiseTau: 0.02,
    seed: 53,
    thumpAmp: 0.9,
    fStart: 118,
    fEnd: 88,
    thumpTau: 0.024,
    release: 0.012,
  });
  // extra damping so nothing bright survives
  return lowpass(buf, 900, 2);
}

/** Short pleasant ascending 3-note arpeggio. */
function makeWin() {
  const buf = new Float32Array(Math.round(sec(375) * SAMPLE_RATE));
  const notes = [523.25, 659.25, 783.99]; // C5 E5 G5
  notes.forEach((f, i) => {
    addTone(buf, {
      start: sec(i * 100),
      dur: sec(170),
      freq: f,
      amp: 0.68,
      tau: 0.075,
      attack: 0.004,
      release: 0.03,
      harmonics: [
        [1, 1],
        [2, 0.3],
        [3, 0.1],
        [4, 0.04],
      ],
    });
  });
  return buf;
}

/** Short descending 3-note arpeggio, subdued. */
function makeLose() {
  const buf = new Float32Array(Math.round(sec(375) * SAMPLE_RATE));
  const notes = [659.25, 523.25, 440.0]; // E5 C5 A4
  notes.forEach((f, i) => {
    addTone(buf, {
      start: sec(i * 100),
      dur: sec(170),
      freq: f,
      amp: 0.6,
      tau: 0.085,
      attack: 0.007,
      release: 0.03,
      harmonics: [
        [1, 1],
        [2, 0.16],
        [3, 0.05],
      ],
    });
  });
  return lowpass(buf, 4500, 1); // darker / softer
}

/** Two neutral even tones. */
function makeDraw() {
  const buf = new Float32Array(Math.round(sec(345) * SAMPLE_RATE));
  const tone = (start) =>
    addTone(buf, {
      start,
      dur: sec(180),
      freq: 440.0,
      amp: 0.62,
      tau: 0.1,
      attack: 0.006,
      release: 0.04,
      harmonics: [
        [1, 1],
        [2, 0.24],
        [3, 0.07],
      ],
    });
  tone(0);
  tone(sec(160));
  return buf;
}

/** Very quiet, short high click for the clock. */
function makeTick() {
  const buf = new Float32Array(Math.round(sec(25) * SAMPLE_RATE));
  addKnock(buf, {
    dur: sec(22),
    noiseAmp: 1.0,
    noiseFc: 4300,
    noiseQ: 2.6,
    hp: 1800,
    noiseTau: 0.0038,
    seed: 61,
    thumpAmp: 0.3,
    fStart: 4200,
    fEnd: 3600,
    thumpTau: 0.004,
    attack: 0.0004,
    release: 0.005,
  });
  return buf;
}

/**
 * Warm dice tumble (Ludo, D25): a soft wooden-felt roll instead of harsh
 * plastic clicks. A quiet tumbling felt bed glides underneath six gentle
 * body knocks (~700–1300 Hz band-passed noise + low ~160–230 Hz thumps,
 * soft 4 ms attacks) and the whole thing is low-passed so nothing is bright
 * or piercing. ~440 ms.
 */
function makeDice() {
  const duration = sec(440);
  const n = Math.round(duration * SAMPLE_RATE);
  const buf = new Float32Array(n);

  // Soft felt roll bed: slowly swelling low-passed noise, never a hiss.
  {
    const seed = 70;
    let src = whiteNoise(n, seed);
    src = bandpass(src, 420, 0.9);
    const p = peakOf(src) || 1;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      // fade in over 35 ms, long gentle decay, tiny settle fade at the end
      const rise = Math.min(1, t / 0.035);
      const tail = Math.max(0, (duration - t) / 0.08);
      const env = rise * Math.exp(-t / 0.24) * Math.min(1, tail);
      buf[i] += (src[i] / p) * env * 0.22;
    }
  }

  // Six soft knocks: low-mid body thump + warm band-passed friction.
  const knocks = [
    { at: 6, gain: 0.9, fc: 1020, f: 214, seed: 71 },
    { at: 68, gain: 0.72, fc: 1180, f: 226, seed: 72 },
    { at: 128, gain: 0.84, fc: 930, f: 196, seed: 73 },
    { at: 190, gain: 0.62, fc: 1240, f: 218, seed: 74 },
    { at: 252, gain: 0.68, fc: 880, f: 182, seed: 75 },
    { at: 318, gain: 0.5, fc: 1060, f: 170, seed: 76 },
    { at: 378, gain: 0.36, fc: 820, f: 152, seed: 77 },
  ];
  for (const k of knocks) {
    addKnock(buf, {
      start: sec(k.at),
      dur: sec(68),
      noiseAmp: 0.5 * k.gain,
      noiseFc: k.fc,
      noiseQ: 1.9,
      noiseMode: 'bp',
      noiseTau: 0.026,
      hp: 180,
      seed: k.seed,
      thumpAmp: 0.7 * k.gain,
      fStart: k.f,
      fEnd: k.f * 0.62,
      thumpTau: 0.036,
      attack: 0.004,
      release: 0.03,
    });
  }

  // Roll off any remaining upper-mid edge; keep it round and cosy.
  return lowpass(buf, 2200, 2);
}

/* ------------------------------------------------------------------ *
 * WAV encoding (manual RIFF/WAVE header, 16-bit PCM mono)
 * ------------------------------------------------------------------ */
function encodeWav(samples, sampleRate) {
  const n = samples.length;
  const dataSize = n * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4); // RIFF chunk size = rest of file
  buf.write('WAVE', 8, 'ascii');

  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // fmt chunk size (PCM)
  buf.writeUInt16LE(1, 20); // audio format = PCM
  buf.writeUInt16LE(1, 22); // channels = mono
  buf.writeUInt32LE(sampleRate, 24); // sample rate
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample

  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < n; i++) {
    let s = samples[i];
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

function finalise(samples, targetPeak) {
  // global edge fades: guarantee the file starts/ends at silence
  const fadeIn = Math.min(samples.length, Math.round(0.001 * SAMPLE_RATE));
  const fadeOut = Math.min(samples.length, Math.round(0.008 * SAMPLE_RATE));
  for (let i = 0; i < fadeIn; i++) samples[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) {
    const idx = samples.length - 1 - i;
    samples[idx] *= i / fadeOut;
  }

  const p = peakOf(samples);
  if (!(p > 1e-6)) throw new Error('refusing to write a silent/degenerate sound');
  const gain = targetPeak / p;
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}

/* ------------------------------------------------------------------ *
 * Analysis used for the report / sanity checks
 * ------------------------------------------------------------------ */
function dominantFreq(x, fromHz = 70, toHz = 9000, bins = 110) {
  const n = x.length;
  let best = -1;
  let bestF = 0;
  for (let b = 0; b < bins; b++) {
    const f = fromHz * Math.pow(toHz / fromHz, b / (bins - 1));
    const w = (2 * Math.PI * f) / SAMPLE_RATE;
    const c = 2 * Math.cos(w);
    let s1 = 0;
    let s2 = 0;
    let s0 = 0;
    for (let i = 0; i < n; i++) {
      s0 = x[i] + c * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const power = s1 * s1 + s2 * s2 - c * s1 * s2;
    if (power > best) {
      best = power;
      bestF = f;
    }
  }
  return bestF;
}

// Amplitude envelope follower: rectify then one-pole smooth. This avoids
// the ripple/aliasing artifacts a raw frame-energy detector produces on
// tonal material, so multi-hit sounds can be counted reliably.
function envelope(x, fc = 30) {
  const a = 1 - Math.exp((-2 * Math.PI * fc) / SAMPLE_RATE);
  const out = new Float32Array(x.length);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    y += a * (Math.abs(x[i]) - y);
    out[i] = y;
  }
  return out;
}

// Onset detection on the smoothed envelope (confirms multi-hit sounds).
// Peaks must be prominent (>=10% above the envelope 15 ms before and
// after) so residual 2f ripple in the rectified tone can't fake a hit.
function onsets(x) {
  const raw = envelope(x, 30);
  const hop = Math.round(0.001 * SAMPLE_RATE); // 1 ms resolution
  const vals = [];
  for (let i = 0; i < raw.length; i += hop) vals.push(raw[i]);
  const last = vals.length - 1;
  const sm = vals.map((v, i) => {
    const a = vals[Math.max(0, i - 1)];
    const b = vals[Math.min(last, i + 1)];
    return (a + v + b) / 3;
  });

  const max = Math.max(...sm, 1e-12);
  const look = 15; // ms of context for the prominence test
  const hits = [];
  for (let i = 1; i < last; i++) {
    const v = sm[i];
    if (v < max * 0.3) continue;
    if (!(v >= sm[i - 1] && v >= sm[i + 1])) continue;
    const before = sm[Math.max(0, i - look)];
    const after = sm[Math.min(last, i + look)];
    if (v < before * 1.1 || v < after * 1.1) continue;
    if (hits.length && i - hits[hits.length - 1] < 25) continue; // >= 25 ms apart
    hits.push(i);
  }
  return hits;
}

// Dominant frequency inside a time window (used to prove arpeggios really
// ascend / descend rather than being flat or silent).
function windowHz(x, fromMs, toMs) {
  const a = Math.max(0, Math.round((fromMs / 1000) * SAMPLE_RATE));
  const b = Math.min(x.length, Math.round((toMs / 1000) * SAMPLE_RATE));
  if (b - a < 256) return 0;
  return Math.round(dominantFreq(x.subarray(a, b)));
}

/* ------------------------------------------------------------------ *
 * Main
 * ------------------------------------------------------------------ */
const SOUNDS = [
  { name: 'move', make: makeMove },
  { name: 'capture', make: makeCapture },
  { name: 'check', make: makeCheck },
  { name: 'castle', make: makeCastle },
  { name: 'promote', make: makePromote },
  { name: 'illegal', make: makeIllegal },
  { name: 'win', make: makeWin },
  { name: 'lose', make: makeLose },
  { name: 'draw', make: makeDraw },
  { name: 'tick', make: makeTick, peak: 0.22 }, // clock tick is deliberately quiet
  { name: 'dice', make: makeDice }, // Ludo dice rattle
];

mkdirSync(OUT_DIR, { recursive: true });

const results = new Map();
const rows = [];

/**
 * Per-sound semantic assertions: each sound must actually have the
 * character the brief asks for (hit counts, pitch relationships,
 * ascending/descending arpeggios), not merely be non-empty audio.
 */
function verify(name, a) {
  const bad = (msg) => `FAIL: ${msg}`;
  const spacing = a.hits.length >= 2 ? a.hits[1] - a.hits[0] : 0;
  switch (name) {
    case 'move':
      return a.hits.length === 1 && a.hz >= 120 && a.hz <= 420
        ? ''
        : bad(`1 knock near 180 Hz expected, got hits=[${a.hits}] ${a.hz} Hz`);
    case 'capture': {
      const move = results.get('move');
      return a.hits.length >= 1 && move && a.hz < move.hz && a.ms > move.ms
        ? ''
        : bad(`should be lower/longer than move (move ${move?.hz} Hz ${move?.ms} ms), got ${a.hz} Hz ${a.ms} ms`);
    }
    case 'check': {
      const move = results.get('move');
      return a.hits.length === 2 && spacing >= 50 && spacing <= 70 && move && a.hz > move.hz
        ? ''
        : bad(`2 hits ~60 ms apart and brighter than move, got hits=[${a.hits}] ${a.hz} Hz`);
    }
    case 'castle': {
      const check = results.get('check');
      return a.hits.length === 2 && spacing >= 70 && spacing <= 95 && check && a.hz < check.hz
        ? ''
        : bad(`2 thumps ~80 ms apart and lower than check, got hits=[${a.hits}] ${a.hz} Hz vs check ${check?.hz} Hz`);
    }
    case 'promote': {
      const n1 = windowHz(a.x, 0, 100);
      const n2 = windowHz(a.x, 135, 300);
      return n1 > 400 && n2 > 400 && n2 > n1 * 1.2
        ? ''
        : bad(`ascending 2-note chime expected, got ${n1} Hz -> ${n2} Hz`);
    }
    case 'illegal':
      return a.hz < 200 && a.hits.length >= 1
        ? ''
        : bad(`dull low thud expected, got ${a.hz} Hz hits=[${a.hits}]`);
    case 'win': {
      const n = [windowHz(a.x, 0, 95), windowHz(a.x, 100, 195), windowHz(a.x, 200, 300)];
      return n[0] > 400 && n[1] > n[0] && n[2] > n[1]
        ? ''
        : bad(`ascending 3-note arpeggio expected, got ${n.join(' -> ')} Hz`);
    }
    case 'lose': {
      const n = [windowHz(a.x, 0, 95), windowHz(a.x, 100, 195), windowHz(a.x, 200, 300)];
      return n[0] > 350 && n[1] < n[0] && n[2] < n[1]
        ? ''
        : bad(`descending 3-note arpeggio expected, got ${n.join(' -> ')} Hz`);
    }
    case 'draw': {
      const n1 = windowHz(a.x, 0, 140);
      const n2 = windowHz(a.x, 170, 330);
      return a.hits.length === 2 && n1 > 350 && Math.abs(n2 - n1) / n1 < 0.08
        ? ''
        : bad(`2 even tones expected, got hits=[${a.hits}] ${n1} Hz vs ${n2} Hz`);
    }
    case 'tick':
      return a.hz >= 3000 && a.rms < 0.09 && a.hits.length >= 1
        ? ''
        : bad(`quiet high click expected, got ${a.hz} Hz rms=${a.rms} hits=[${a.hits}]`);
    case 'dice':
      return a.hits.length >= 5 &&
        a.hits.length <= 8 &&
        a.ms >= 380 &&
        a.ms <= 460 &&
        a.hz >= 110 &&
        a.hz <= 1500 &&
        a.hi <= 0.16
        ? ''
        : bad(
            `warm dice tumble expected (5-8 soft hits, 380-460 ms, 110-1500 Hz, <=16% energy above 2.2 kHz), got hits=[${a.hits}] ${a.ms} ms ${a.hz} Hz hi=${(a.hi * 100).toFixed(1)}%`,
          );
    default:
      return '';
  }
}

let failed = false;

for (const { name, make, peak = TARGET_PEAK } of SOUNDS) {
  const samples = finalise(make(), peak);
  const wav = encodeWav(samples, SAMPLE_RATE);
  const file = join(OUT_DIR, `${name}.wav`);
  writeFileSync(file, wav);

  const bytes = statSync(file).size;
  const rms = rmsOf(samples);
  const hz = Math.round(dominantFreq(samples));
  const hits = onsets(samples);
  const ms = Math.round((samples.length / SAMPLE_RATE) * 1000);
  const hi = highEnergyShare(samples, 2200);
  results.set(name, { hz, ms, rms, hits });

  const problems = [];
  if (bytes !== 44 + samples.length * 2) problems.push('size mismatch');
  if (bytes > 40 * 1024) problems.push('> 40 KB');
  if (peakOf(samples) > TARGET_PEAK + 1e-6) problems.push('clipping');
  if (rms < 0.005) problems.push('silent');
  const sem = verify(name, { x: samples, hz, ms, rms, hits, hi });
  if (sem) problems.push(sem);

  if (problems.length) failed = true;
  rows.push({
    file: `${name}.wav`,
    bytes,
    ms,
    peak: +peakOf(samples).toFixed(3),
    rms: +rms.toFixed(4),
    hz,
    onsets: hits.length ? hits.join(',') : '-',
    state: problems.length ? 'FAIL' : 'ok',
    note: problems.join('; '),
  });
}

const pad = (s, n) => String(s).padEnd(n);
console.log(
  `${pad('file', 14)}${pad('bytes', 8)}${pad('ms', 6)}${pad('peak', 7)}${pad('rms', 8)}${pad('dom.Hz', 9)}${pad('onsets(ms)', 16)}state`
);
for (const r of rows) {
  console.log(
    pad(r.file, 14) +
      pad(r.bytes, 8) +
      pad(r.ms, 6) +
      pad(r.peak, 7) +
      pad(r.rms, 8) +
      pad(r.hz, 9) +
      pad(r.onsets, 16) +
      r.state +
      (r.note ? `  ${r.note}` : '')
  );
}

if (failed) {
  console.error('\nERROR: one or more sounds failed validation.');
  process.exit(1);
}
console.log(`\nWrote ${rows.length} files to ${OUT_DIR}`);
