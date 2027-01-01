import { isBoss } from "./logic.js";
// Synthesised sound effects (Web Audio). No asset files.

let ctx = null;
let master = null;
let lastShot = 0;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
}

function tone(freq, freqEnd, dur, type, vol, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise(dur, vol, cutFrom, cutTo, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(cutFrom, t0);
  f.frequency.exponentialRampToValueAtTime(Math.max(40, cutTo), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t0);
}

export const sfx = {
  shot(w) {
    const now = performance.now();
    if (now - lastShot < 38) return;
    lastShot = now;
    if (w === 0) {
      tone(1100, 260, 0.07, "sawtooth", 0.09);
    } else if (w === 1) {
      noise(0.16, 0.35, 2400, 300);
      tone(220, 70, 0.14, "triangle", 0.18);
    } else {
      tone(380, 900, 0.22, "sine", 0.14);
      noise(0.22, 0.12, 900, 3000);
    }
  },
  /** Enemy fire, panned by its bearing: positive = to the pilot's right. */
  eshot(kind, bearing = 0) {
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const dur = 0.14;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    o.type = "sawtooth";
    o.frequency.setValueAtTime(isBoss(kind) ? 180 : 620, t0);
    o.frequency.exponentialRampToValueAtTime(isBoss(kind) ? 90 : 240, t0 + dur);
    g.gain.setValueAtTime(0.05, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    if (pan) {
      pan.pan.value = Math.max(-1, Math.min(1, Math.sin(bearing)));
      g.connect(pan).connect(master);
    } else {
      g.connect(master);
    }
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  },
  hit() {
    tone(1500, 900, 0.045, "square", 0.05);
  },
  kill(kind) {
    noise(0.38, 0.45, 2400, 180);
    tone(200, 40, 0.3, "sine", 0.3);
    if (isBoss(kind)) noise(0.9, 0.35, 900, 60, 0.05);
  },
  boom(size) {
    noise(0.5, Math.min(0.45, 0.2 + size * 0.02), 900, 120);
  },
  hurt() {
    tone(140, 55, 0.35, "square", 0.22);
    noise(0.2, 0.25, 700, 90);
  },
  shard() {
    tone(1200, 1800, 0.08, "sine", 0.08);
  },
  warn() {
    tone(220, 330, 0.35, "sawtooth", 0.07);
    tone(330, 220, 0.35, "sawtooth", 0.07, 0.4);
  },
  wave() {
    [523, 659, 784].forEach((f, i) => tone(f, f, 0.16, "triangle", 0.13, i * 0.09));
  },
  sector() {
    [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.22, "triangle", 0.13, i * 0.1));
  },
  upgrade() {
    tone(660, 660, 0.12, "triangle", 0.12);
    tone(880, 880, 0.16, "triangle", 0.12, 0.08);
  },
  deny() {
    tone(180, 140, 0.12, "square", 0.08);
  },
  over() {
    tone(220, 50, 1.4, "sawtooth", 0.16);
    noise(1.2, 0.2, 800, 60);
  },
  victory() {
    [392, 523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f, 0.35, "triangle", 0.14, i * 0.12));
  },
};
