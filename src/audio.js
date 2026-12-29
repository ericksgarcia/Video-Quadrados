// Motor de áudio 100% sintetizado (Web Audio API) — sem arquivos de som.
// Funciona igual com AudioContext (tempo real) e OfflineAudioContext (render do vídeo),
// então o som do MP4 exportado é idêntico ao que você ouve no navegador.

import { makeRng } from './rng.js';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function makeImpulse(ctx, seconds = 2.2, decay = 3.2) {
  const rate = ctx.sampleRate, len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // reflexões iniciais + cauda difusa
      const early = i < rate * 0.03 && Math.random() < 0.02 ? 0.8 : 0;
      d[i] = ((Math.random() * 2 - 1) * 0.6 + early) * Math.pow(1 - t, decay);
    }
  }
  return buf;
}

function makeNoise(ctx, seconds = 2) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

export class AudioEngine {
  constructor(ctx, { music = true, volume = 0.9 } = {}) {
    this.ctx = ctx;
    this.musicOn = music;
    const c = ctx;
    this.master = c.createGain(); this.master.gain.value = volume;
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -18; this.comp.knee.value = 8; this.comp.ratio.value = 3.5;
    this.comp.attack.value = 0.004; this.comp.release.value = 0.18;
    this.sfx = c.createGain(); this.sfx.gain.value = 1;
    this.musicBus = c.createGain(); this.musicBus.gain.value = 0.42;
    this.reverb = c.createConvolver(); this.reverb.buffer = makeImpulse(c);
    this.revSend = c.createGain(); this.revSend.gain.value = 0.22;
    this.revReturn = c.createGain(); this.revReturn.gain.value = 0.9;
    // "ducking": a música abaixa um pouco quando acontece algo importante
    this.duck = c.createGain(); this.duck.gain.value = 1;
    this.sfx.connect(this.comp);
    this.sfx.connect(this.revSend);
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 18000; this.lp.Q.value = 0.7; // câmera lenta abafa a música
    this.musicBus.connect(this.lp); this.lp.connect(this.duck); this.duck.connect(this.comp);
    this.musicBus.connect(this.revSend);
    this.revSend.connect(this.reverb); this.reverb.connect(this.revReturn); this.revReturn.connect(this.comp);
    // ganho de compensação: deixa o áudio final perto de -14 LUFS (padrão do TikTok)
    this.makeup = c.createGain(); this.makeup.gain.value = 2.0;
    this.comp.connect(this.makeup); this.makeup.connect(this.limiter); this.limiter.connect(this.master); this.master.connect(c.destination);
    this.noise = makeNoise(c);
    this.voices = 0;
    this.transpose = 0; // semitons: acompanha o tom da música deste vídeo
    this.rumble = null;
  }

  // ronco da massa: ruído grave contínuo que cresce quando ela chega perto de alguém
  danger(t, v) {
    if (!this.rumble) {
      const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.5;
      f.type = 'lowpass'; f.frequency.value = 170; f.Q.value = 1.2; g.gain.value = 0;
      s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t);
      this.rumble = g;
    }
    this.rumble.gain.setTargetAtTime(v * v * 0.34, t, 0.18);
  }

  static realtime(opts) {
    const AC = window.AudioContext || window.webkitAudioContext;
    return new AudioEngine(new AC({ latencyHint: 'interactive' }), opts);
  }

  get now() { return this.ctx.currentTime; }

  play(name, p = {}, t = this.ctx.currentTime) {
    const fn = SFX[name];
    if (fn) fn(this, Math.max(t, this.ctx.currentTime || 0), p);
  }

  duckFor(t, amount = 0.45, dur = 0.8) {
    const g = this.duck.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t); else { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); }
    g.linearRampToValueAtTime(amount, t + 0.03);
    g.linearRampToValueAtTime(1, t + dur);
  }

  // ---------------------------------------------------------- blocos de construção
  out(pan = 0, dest = this.sfx) {
    if (!pan || !this.ctx.createStereoPanner) return dest;
    const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(dest);
    return p;
  }

  env(t, { a = 0.003, d = 0.2, peak = 0.3, dest }) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(dest);
    return g;
  }

  osc(t, { type = 'sine', f = 440, f2, glide = 0.1, dur = 0.3, a, d, peak = 0.2, dest = this.sfx, detune = 0, filter }) {
    const o = this.ctx.createOscillator();
    o.type = type; o.detune.value = detune;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + glide);
    let target = this.env(t, { a: a ?? 0.003, d: d ?? dur, peak, dest });
    if (filter) {
      const bq = this.ctx.createBiquadFilter();
      bq.type = filter.type || 'lowpass'; bq.Q.value = filter.Q ?? 0.8;
      bq.frequency.setValueAtTime(filter.f, t);
      if (filter.f2) bq.frequency.exponentialRampToValueAtTime(filter.f2, t + (filter.glide ?? dur));
      bq.connect(target); target = bq;
    }
    o.connect(target);
    o.start(t); o.stop(t + (a ?? 0.003) + (d ?? dur) + 0.05);
    return o;
  }

  noiseHit(t, { dur = 0.2, a = 0.002, peak = 0.3, type = 'bandpass', f = 1000, f2, Q = 1, dest = this.sfx, rate = 1 }) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise; s.playbackRate.value = rate;
    const bq = this.ctx.createBiquadFilter();
    bq.type = type; bq.Q.value = Q; bq.frequency.setValueAtTime(f, t);
    if (f2) bq.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = this.env(t, { a, d: dur, peak, dest });
    s.connect(bq); bq.connect(g);
    const off = Math.random() * 1.5;
    s.start(t, off); s.stop(t + a + dur + 0.05);
  }

  bell(t, { f = 880, dur = 0.9, peak = 0.18, ratio = 2.76, index = 1.6, dest = this.sfx }) {
    const c = this.ctx;
    const car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain();
    car.frequency.value = f; mod.frequency.value = f * ratio;
    mg.gain.setValueAtTime(f * index, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur * 0.6);
    mod.connect(mg); mg.connect(car.frequency);
    const g = this.env(t, { a: 0.002, d: dur, peak, dest });
    car.connect(g);
    car.start(t); mod.start(t); car.stop(t + dur + 0.1); mod.stop(t + dur + 0.1);
  }
}

// ------------------------------------------------------------------ efeitos
export const SFX = {
  // quique na parede: nota musical (pentatônica) — fica "satisfatório" de ouvir
  bounce(e, t, { note = 72, pan = 0 }) {
    const dest = e.out(pan * 0.7);
    const f = mtof(note + e.transpose);
    e.osc(t, { type: 'triangle', f, dur: 0.22, peak: 0.13, dest });
    e.osc(t, { type: 'sine', f: f * 2, dur: 0.09, peak: 0.05, dest });
    e.osc(t, { type: 'sine', f: f * 0.5, f2: f * 0.48, dur: 0.12, peak: 0.06, dest });
    e.noiseHit(t, { dur: 0.012, peak: 0.05, type: 'highpass', f: 4000, dest });
  },

  // quadrado bate em quadrado
  clack(e, t, { pan = 0 }) {
    const dest = e.out(pan * 0.7);
    e.noiseHit(t, { dur: 0.04, peak: 0.28, type: 'bandpass', f: 1900, Q: 4, dest });
    e.osc(t, { type: 'sine', f: 620, f2: 300, glide: 0.05, dur: 0.07, peak: 0.16, dest });
    e.osc(t, { type: 'square', f: 1240, dur: 0.02, peak: 0.03, dest, filter: { f: 3000 } });
  },

  // tijolo levou dano
  brickHit(e, t, { hp = 1, maxHp = 4, x = 500 }) {
    const dest = e.out((x / 1008) * 1.4 - 0.7);
    const k = 1 - hp / maxHp;
    e.osc(t, { type: 'sine', f: 190 + k * 60, f2: 70, glide: 0.09, dur: 0.14, peak: 0.42, dest });
    e.noiseHit(t, { dur: 0.08, peak: 0.25, type: 'lowpass', f: 1800, f2: 400, dest });
    e.noiseHit(t + 0.004, { dur: 0.03, peak: 0.12, type: 'bandpass', f: 3200, Q: 3, dest });
  },

  // tijolo destruído: estrondo + estilhaços
  brickBreak(e, t, { x = 500, sword = false, cells = [] }) {
    const dest = e.out((x / 1008) * 1.4 - 0.7);
    const big = Math.min(1, cells.length / 6);
    e.osc(t, { type: 'sine', f: 140, f2: 38, glide: 0.3, dur: 0.38, peak: 0.75, dest });
    e.osc(t, { type: 'triangle', f: 90, f2: 45, glide: 0.2, dur: 0.25, peak: 0.25, dest });
    e.noiseHit(t, { dur: 0.45 + big * 0.3, peak: 0.45, type: 'bandpass', f: 2600, f2: 300, Q: 0.7, dest });
    e.noiseHit(t, { dur: 0.25, peak: 0.3, type: 'lowpass', f: 900, f2: 120, dest });
    const n = 7 + Math.floor(big * 6);
    for (let i = 0; i < n; i++) {
      const tt = t + 0.02 + Math.random() * (0.18 + big * 0.2);
      e.noiseHit(tt, { dur: 0.015 + Math.random() * 0.03, peak: 0.08 + Math.random() * 0.1, type: 'bandpass', f: 1800 + Math.random() * 4500, Q: 6, dest });
    }
    if (sword) SFX.swordHit(e, t, { x });
    e.duckFor(t, 0.6, 0.5);
  },

  bumper(e, t, { pan = 0 }) {
    const dest = e.out(pan * 0.7);
    const f = 660 * (1 + Math.floor(Math.random() * 3) * 0.25);
    e.bell(t, { f, dur: 0.6, peak: 0.16, dest });
    e.osc(t, { type: 'sine', f: f / 2, f2: f / 4, glide: 0.12, dur: 0.15, peak: 0.25, dest });
    e.noiseHit(t, { dur: 0.02, peak: 0.12, type: 'highpass', f: 5000, dest });
  },

  spinner(e, t, { pan = 0 }) {
    const dest = e.out(pan * 0.7);
    e.osc(t, { type: 'square', f: 300, f2: 900, glide: 0.08, dur: 0.1, peak: 0.08, dest, filter: { f: 2200 } });
    e.noiseHit(t, { dur: 0.1, peak: 0.2, type: 'bandpass', f: 1400, f2: 4000, Q: 2, dest });
    e.osc(t, { type: 'sine', f: 180, f2: 90, dur: 0.1, peak: 0.25, dest });
  },

  boost(e, t, { x = 500 }) {
    const dest = e.out((x / 1008) * 1.2 - 0.6);
    e.osc(t, { type: 'sawtooth', f: 180, f2: 1100, glide: 0.22, dur: 0.26, peak: 0.1, dest, filter: { f: 500, f2: 5000, glide: 0.22, Q: 4 } });
    e.noiseHit(t, { dur: 0.3, peak: 0.16, type: 'bandpass', f: 600, f2: 5000, Q: 1.5, dest });
  },

  portal(e, t) {
    const c = e.ctx;
    const o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(1500, t + 0.32);
    lfo.frequency.value = 18; lg.gain.value = 40; lfo.connect(lg); lg.connect(o.frequency);
    const g = e.env(t, { a: 0.01, d: 0.42, peak: 0.16, dest: e.sfx });
    o.connect(g); o.start(t); lfo.start(t); o.stop(t + 0.5); lfo.stop(t + 0.5);
    e.osc(t + 0.12, { type: 'triangle', f: 1500, f2: 300, glide: 0.3, dur: 0.35, peak: 0.08 });
    e.noiseHit(t, { dur: 0.4, peak: 0.08, type: 'bandpass', f: 3000, f2: 600, Q: 5 });
  },

  pickup(e, t, { kind }) {
    if (kind === 'sword' || kind === 'knife') {
      // "shiiing" metálico
      e.noiseHit(t, { dur: 0.6, peak: 0.18, type: 'highpass', f: 6000, dest: e.sfx });
      [2350, 3520, 4690, 6100].forEach((f, i) => e.osc(t, { type: 'sine', f, dur: 0.9 - i * 0.15, peak: 0.07, a: 0.005 }));
      e.osc(t, { type: 'sawtooth', f: 900, f2: 2400, glide: 0.08, dur: 0.12, peak: 0.05, filter: { f: 4000 } });
    } else if (kind === 'zap') {
      for (let i = 0; i < 5; i++) e.osc(t + i * 0.035, { type: 'square', f: 600 + i * 260, dur: 0.07, peak: 0.07, filter: { f: 4500 } });
      e.noiseHit(t, { dur: 0.25, peak: 0.12, type: 'bandpass', f: 3000, f2: 8000, Q: 3 });
    } else if (kind === 'freeze') {
      [96, 91, 88, 84, 79].forEach((n, i) => e.bell(t + i * 0.05, { f: mtof(n), dur: 0.7, peak: 0.06, ratio: 3.5, index: 0.6 }));
      e.noiseHit(t, { dur: 0.8, peak: 0.08, type: 'highpass', f: 7000 });
    } else {
      [0, 4, 7, 12].forEach((n, i) => e.osc(t + i * 0.055, { type: 'square', f: mtof(76 + n), dur: 0.12, peak: 0.06, filter: { f: 3500 } }));
    }
  },

  // faca voando: silvo que gira e sobe
  knifeDrop(e, t) { for (let i = 0; i < 5; i++) e.noiseHit(t + i * 0.13, { dur: 0.1, peak: 0.09, type: 'bandpass', f: 1800 + i * 350, f2: 3600 + i * 350, Q: 4 }); },
  // pancada na massa em movimento: baque de concreto
  massHit(e, t, { v = 1 }) { e.osc(t, { type: 'sine', f: 95, f2: 42, glide: 0.09, dur: 0.18, peak: Math.min(0.22, 0.09 + v * 0.03) }); e.noiseHit(t, { dur: 0.07, peak: 0.06, type: 'lowpass', f: 700 }); },

  pickupSpawn(e, t) { e.bell(t, { f: 1568, dur: 0.3, peak: 0.04 }); },

  // facada: golpe rápido + impacto + nota grave dramática
  stab(e, t, { x = 500 }) {
    const dest = e.out((x / 1008) * 1.2 - 0.6);
    e.noiseHit(t, { dur: 0.12, peak: 0.35, type: 'bandpass', f: 2500, f2: 7000, Q: 2, dest });
    [2900, 4300].forEach((f) => e.osc(t, { type: 'sine', f, f2: f * 0.8, glide: 0.3, dur: 0.35, peak: 0.06, dest }));
    e.osc(t + 0.05, { type: 'sine', f: 110, f2: 40, glide: 0.25, dur: 0.35, peak: 0.7, dest });
    e.noiseHit(t + 0.05, { dur: 0.25, peak: 0.3, type: 'lowpass', f: 900, f2: 150, dest });
    e.osc(t + 0.12, { type: 'sawtooth', f: 98, dur: 0.9, peak: 0.07, a: 0.02, filter: { f: 700, f2: 200, glide: 0.8 } });
    e.osc(t + 0.12, { type: 'sawtooth', f: 104, dur: 0.9, peak: 0.07, a: 0.02, filter: { f: 700, f2: 200, glide: 0.8 } });
    e.duckFor(t, 0.3, 1.4);
  },

  swordHit(e, t, { x = 500 }) {
    const dest = e.out((x / 1008) * 1.2 - 0.6);
    e.noiseHit(t, { dur: 0.35, peak: 0.25, type: 'highpass', f: 3500, dest });
    [1800, 2700, 4100].forEach((f) => e.osc(t, { type: 'sine', f, f2: f * 0.9, glide: 0.4, dur: 0.5, peak: 0.07, dest }));
    e.osc(t, { type: 'sine', f: 120, f2: 50, dur: 0.2, peak: 0.4, dest });
  },

  door(e, t, { open, x = 500 }) {
    const dest = e.out((x / 1008) * 1.2 - 0.6);
    e.noiseHit(t, { dur: 0.22, peak: 0.07, type: 'bandpass', f: open ? 900 : 1600, f2: open ? 2200 : 500, Q: 2, dest });
    e.osc(t + 0.18, { type: 'square', f: 70, dur: 0.07, peak: 0.08, dest, filter: { f: 500 } });
  },

  floodStart(e, t) {
    // sirene de alerta
    for (let i = 0; i < 4; i++) {
      e.osc(t + i * 0.22, { type: 'square', f: i % 2 ? 660 : 880, dur: 0.18, peak: 0.07, a: 0.01, filter: { f: 2500 } });
    }
    e.noiseHit(t, { dur: 1.4, peak: 0.12, type: 'lowpass', f: 300, f2: 900, a: 0.4 });
  },

  bubble(e, t) {
    e.osc(t, { type: 'sine', f: 300 + Math.random() * 300, f2: 900 + Math.random() * 600, glide: 0.06, dur: 0.07, peak: 0.05 });
  },

  // a onda alcançou o quadrado (modo "empurra")
  splash(e, t, { x = 500 }) {
    const dest = e.out((x / 1008) * 1.2 - 0.6);
    e.noiseHit(t, { dur: 0.45, peak: 0.3, type: 'lowpass', f: 2600, f2: 300, dest });
    e.noiseHit(t + 0.01, { dur: 0.15, peak: 0.12, type: 'bandpass', f: 1400, Q: 3, dest });
    e.osc(t, { type: 'sine', f: 380, f2: 900, glide: 0.12, dur: 0.16, peak: 0.16, dest });
    for (let i = 0; i < 4; i++) SFX.bubble(e, t + 0.08 + Math.random() * 0.35);
  },

  eliminate(e, t, { x = 500, by }) {
    if (by != null) return; // som já tocado no 'stab'
    const dest = e.out((x / 1008) * 1.2 - 0.6);
    // splash
    e.noiseHit(t, { dur: 0.6, peak: 0.4, type: 'lowpass', f: 3000, f2: 250, dest });
    e.noiseHit(t + 0.02, { dur: 0.25, peak: 0.18, type: 'bandpass', f: 1200, Q: 3, dest });
    e.osc(t, { type: 'sine', f: 700, f2: 140, glide: 0.25, dur: 0.3, peak: 0.25, dest });
    for (let i = 0; i < 5; i++) SFX.bubble(e, t + 0.15 + Math.random() * 0.4);
    // "womp womp"
    e.osc(t + 0.15, { type: 'sawtooth', f: 330, f2: 220, glide: 0.25, dur: 0.3, peak: 0.08, filter: { f: 1200 } });
    e.osc(t + 0.5, { type: 'sawtooth', f: 247, f2: 110, glide: 0.5, dur: 0.6, peak: 0.08, filter: { f: 1000, f2: 300 } });
    e.duckFor(t, 0.4, 1.2);
  },

  danger(e, t, { v }) { e.danger(t, v); },

  // câmera lenta: a música afunda (abafada), um sopro desce e, na chegada, o coração bate; na saída ela volta de uma vez
  slowmo(e, t, { dur = 1.5, final = false }) {
    const f = e.lp.frequency;
    f.setTargetAtTime(380, t, 0.07); f.setTargetAtTime(18000, t + dur, 0.1);
    e.noiseHit(t, { dur: 0.7, a: 0.05, peak: 0.16, type: 'bandpass', f: 3500, f2: 220, Q: 1.1 });
    e.osc(t, { type: 'sine', f: 150, f2: 42, glide: 0.8, dur: 0.9, a: 0.04, peak: 0.34 });
    e.noiseHit(t + Math.max(0.1, dur - 0.45), { dur: 0.06, a: 0.42, peak: 0.13, type: 'bandpass', f: 500, f2: 5000, Q: 1 });
    if (final) for (let b = 0.25; b < dur - 0.3; b += 0.62) for (const d of [0, 0.17]) e.osc(t + b + d, { type: 'sine', f: 72, f2: 38, glide: 0.1, dur: 0.2, peak: d ? 0.45 : 0.7 });
  },

  // alguém escapou da prisão: pancada grave + brilho (a música abre junto)
  escape(e, t) {
    e.osc(t, { type: 'sine', f: 95, f2: 34, glide: 0.45, dur: 0.7, peak: 0.8 });
    e.noiseHit(t, { dur: 1.3, peak: 0.13, type: 'highpass', f: 5500 });
    [0, 7, 12, 19].forEach((n, i) => e.bell(t + i * 0.05, { f: mtof(69 + e.transpose + n), dur: 0.8, peak: 0.06, ratio: 2, index: 0.7 }));
  },

  // troca de líder: duas notinhas subindo (junto com a coroa mudando de dono)
  lead(e, t, { x = 500 }) {
    const dest = e.out((x / 1008) * 1.2 - 0.6);
    [0, 7].forEach((n, i) => e.osc(t + i * 0.07, { type: 'triangle', f: mtof(81 + e.transpose + n), dur: 0.16, peak: 0.12, dest }));
  },

  finish(e, t, { place = 1, screen = false }) {
    if (place === 1 && !screen) { // o vídeo acaba 0,5s depois: acorde cheio NA HORA (antes a fanfarra era cortada no começo)
      e.duckFor(t, 0.15, 1.5);
      e.osc(t, { type: 'sine', f: 110, f2: 38, glide: 0.35, dur: 0.5, peak: 0.8 });
      e.noiseHit(t, { dur: 0.5, peak: 0.16, type: 'highpass', f: 6000 });
      [57, 64, 69, 73, 76, 81].forEach((n) => [-6, 6].forEach((det) => e.osc(t, { type: 'sawtooth', f: mtof(n + e.transpose), detune: det, a: 0.004, dur: 0.46, peak: 0.05, filter: { f: 4500, f2: 900, glide: 0.4 } })));
      [0, 4, 7, 12].forEach((n, i) => e.bell(t + i * 0.045, { f: mtof(81 + e.transpose + n), dur: 0.5, peak: 0.1, ratio: 2, index: 0.8 }));
      return;
    }
    const base = place === 1 ? 84 : place === 2 ? 81 : 79;
    [0, 4, 7, 12].forEach((n, i) => e.bell(t + i * 0.06, { f: mtof(base + n), dur: 1.2, peak: 0.09, ratio: 2, index: 0.8 }));
    e.noiseHit(t, { dur: 0.6, peak: 0.08, type: 'highpass', f: 8000 });
    if (place === 1) SFX.fanfare(e, t + 0.25);
    e.duckFor(t, 0.35, 1.5);
  },

  fanfare(e, t) {
    const chord = (notes, at, dur, peak = 0.06) => notes.forEach((n) => [-7, 0, 7].forEach((det) => e.osc(at, {
      type: 'sawtooth', f: mtof(n), detune: det, dur, a: 0.02, peak, filter: { f: 900, f2: 4000, glide: 0.1, Q: 1 },
    })));
    chord([67, 72], t, 0.14); chord([72, 76], t + 0.15, 0.14); chord([76, 79], t + 0.3, 0.14);
    chord([72, 76, 79, 84], t + 0.45, 1.4, 0.055);
    e.osc(t + 0.45, { type: 'sine', f: 65, f2: 40, dur: 0.4, peak: 0.6 });
    e.noiseHit(t + 0.45, { dur: 1.6, peak: 0.16, type: 'highpass', f: 6000 });
  },

  count(e, t, { n }) {
    e.osc(t, { type: 'square', f: 660, dur: 0.14, peak: 0.08, filter: { f: 3000 } });
    e.osc(t, { type: 'sine', f: 660, dur: 0.2, peak: 0.15 });
  },

  go(e, t) {
    e.osc(t, { type: 'square', f: 1320, dur: 0.4, peak: 0.08, filter: { f: 5000 } });
    e.osc(t, { type: 'sine', f: 1320, dur: 0.5, peak: 0.15 });
    e.osc(t, { type: 'sine', f: 90, f2: 40, dur: 0.3, peak: 0.6 });
    e.noiseHit(t, { dur: 0.8, peak: 0.12, type: 'highpass', f: 5000 });
  },

  results(e, t) {
    e.noiseHit(t, { dur: 1.2, peak: 0.1, type: 'bandpass', f: 400, f2: 4000, Q: 0.8, a: 0.6 });
  },
};

// ------------------------------------------------------------------ música procedural
// Cada vídeo tem a SUA música: progressão, arpejo, andamento e tom saem da seed. Todas as progressões usam só as notas de
// dó maior/lá menor, então as notas dos quiques (pentatônica) sempre combinam. Intensidade 1 = presos (tensa, vazia),
// 2 = alguém escapou (entra tudo), 3 = reta final (dobra o chimbal, oitava acima, riser).
const PROGS = [
  { c: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], b: [45, 41, 36, 43] },   // Am F C G
  { c: [[57, 60, 64], [55, 59, 62], [53, 57, 60], [55, 59, 62]], b: [45, 43, 41, 43] },   // Am G F G
  { c: [[50, 53, 57], [57, 60, 64], [53, 57, 60], [55, 59, 62]], b: [38, 45, 41, 43] },   // Dm Am F G
  { c: [[53, 57, 60], [55, 59, 62], [57, 60, 64], [48, 52, 55]], b: [41, 43, 45, 36] },   // F G Am C
  { c: [[57, 60, 64], [52, 55, 59], [53, 57, 60], [48, 52, 55]], b: [45, 40, 41, 36] },   // Am Em F C
];
const ARPS = [[0, 1, 2, 1, 0, 2, 1, 2], [0, 2, 1, 2, 0, 1, 2, 1], [2, 1, 0, 1, 2, 0, 1, 0], [0, 0, 1, 2, 2, 1, 0, 2]];
const BAIXOS = [[0, 1, 0, 1, 0, 1, 0, 1], [0, 0, 1, 0, 0, 1, 0, 1], [0, 0, 0, 1, 0, 0, 1, 1]];

export function musicStyle(seed) {
  const r = makeRng((seed ?? 1) ^ 0x51ed270b);
  return { prog: r.pick(PROGS), arp: r.pick(ARPS), baixo: r.pick(BAIXOS), bpm: r.int(118, 132), tom: r.int(-3, 3) };
}

export class Music {
  constructor(engine, style = musicStyle(1)) {
    this.e = engine; this.st = style; this.bpm = style.bpm;
    engine.transpose = style.tom;
    this.step16 = 60 / style.bpm / 4;
    this.nextStep = 0; this.nextTime = 0; this.playing = false;
  }

  start(t) { this.playing = true; this.nextTime = t; this.nextStep = 0; }
  stop() { this.playing = false; }

  // agenda notas entre agora e "until" (usado em tempo real e offline)
  schedule(until, intensityAt) {
    while (this.playing && this.nextTime < until) {
      this.playStep(this.nextStep, this.nextTime, intensityAt(this.nextTime));
      this.nextStep++; this.nextTime += this.step16;
    }
  }

  playStep(i, t, lvl) {
    const e = this.e, bus = e.musicBus;
    const s = i % 16, bar = Math.floor(i / 16), chordIdx = bar % 4;
    const { prog, arp, baixo, tom } = this.st;
    const chord = prog.c[chordIdx].map((n) => n + tom);
   
    // bumbo
    if (lvl >= 2 ? s % 4 === 0 : s % 8 === 0) { // presos: bumbo pela metade (tensão); depois da fuga: 4 por compasso
      e.osc(t, { type: 'sine', f: 150, f2: 42, glide: 0.12, dur: 0.28, peak: lvl >= 1 ? 0.85 : 0.5, dest: bus });
      e.noiseHit(t, { dur: 0.01, peak: 0.1, type: 'highpass', f: 3000, dest: bus });
    }
    // chimbal
    if (s % 2 === 1 || (lvl >= 3 && s % 2 === 0)) e.noiseHit(t, { dur: s % 4 === 2 ? 0.07 : 0.03, peak: s % 4 === 2 ? 0.1 : 0.06, type: 'highpass', f: 8000, dest: bus });
    // palma
    if (lvl >= 2 && (s === 4 || s === 12)) {
      for (let k = 0; k < 3; k++) e.noiseHit(t + k * 0.01, { dur: 0.12, peak: 0.16, type: 'bandpass', f: 1500, Q: 1.2, dest: bus });
    }
    // baixo (oitavas, pulsando)
    if (lvl >= 1 && s % 2 === 0) {
      const n = prog.b[chordIdx] + tom + 12 * baixo[s / 2];
      e.osc(t, { type: 'sawtooth', f: mtof(n), dur: this.step16 * 1.6, peak: 0.13, dest: bus, filter: { f: lvl >= 3 ? 1500 : lvl === 2 ? 900 : 320, f2: 200, glide: 0.15, Q: 4 } });
    }
    // pad de acordes (início de cada compasso)
    if (s === 0) chord.forEach((n) => [-9, 9].forEach((det) => e.osc(t, {
      type: 'sawtooth', f: mtof(n), detune: det, a: 0.25, dur: this.step16 * 16, peak: 0.022, dest: bus, filter: { f: 1600, Q: 0.5 },
    })));
    // arpejo
    if (lvl >= 2) {
      const n = chord[arp[s % 8]] + 12 + (s >= 8 && lvl >= 3 ? 12 : 0);
      e.osc(t, { type: 'square', f: mtof(n), dur: this.step16 * 0.9, peak: 0.035, dest: bus, filter: { f: 2600, f2: 800, glide: 0.1 } });
    }
    // melodia simples por cima na reta final
    if (lvl >= 3 && s % 4 === 0) {
      const n = chord[arp[(s / 4 + bar) % 8]] + 24;
      e.osc(t, { type: 'triangle', f: mtof(n), dur: this.step16 * 3, peak: 0.07, dest: bus });
    }
    // riser na intensidade máxima
    if (lvl >= 3 && s === 0 && bar % 2 === 0) e.noiseHit(t, { dur: this.step16 * 16, a: this.step16 * 14, peak: 0.05, type: 'bandpass', f: 500, f2: 6000, Q: 1, dest: bus });
  }
}

// ------------------------------------------------------------------ render offline
// Gera o áudio completo do vídeo a partir da lista de eventos da simulação.
// Os sons são agendados aos poucos (ctx.suspend): com todos os nós criados de uma vez, o render levava minutos,
// porque o Web Audio processa cada nó em todos os blocos, mesmo calado.
// Torcida do estádio (sintetizada): um coro de 70 vozes + sopro de multidão em loop, que cresce nos momentos da corrida; e o apito inicial.
function torcida(e, events, duration, seed) {
  const c = e.ctx, sr = c.sampleRate, N = Math.floor(sr * 7), buf = c.createBuffer(2, N, sr), rnd = makeRng(seed * 31 + 5), F = Math.floor(sr * 0.6);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch), L = N + F, x = new Float32Array(L);
    for (let v = 0; v < 35; v++) { // cada voz: dente de serra com vibrato, entrando e saindo
      const f = 120 * Math.pow(2, rnd() * 1.7), vib = 4 + rnd() * 3, a = rnd() * 6.28, b = rnd() * 6.28, w = 0.15 + rnd() * 0.5, de = 0.02 + rnd() * 0.02; let ph = rnd();
      for (let i = 0; i < L; i++) { const t = i / sr; ph += (f * (1 + de * Math.sin(vib * 6.28 * t + a) + 0.03 * Math.sin(w * 6.28 * t))) / sr; ph -= Math.floor(ph); const m = 0.5 + 0.5 * Math.sin(w * 6.28 * t + b); x[i] += (ph * 2 - 1) * m * m * 0.05; }
    }
    let p = 0; for (let i = 0; i < L; i++) { p += 0.35 * ((rnd() * 2 - 1) - p); x[i] += p * 0.5; }
    for (let i = 0; i < N; i++) { const k = i < F ? i / F : 1; d[i] = x[i] * Math.sqrt(k) + (i < F ? x[N + i] * Math.sqrt(1 - k) : 0); } // emenda do loop
  }
  const bus = c.createGain(); bus.gain.value = 0.42; bus.connect(e.comp); bus.connect(e.revSend);
  const camada = (rate, fs, pts) => { // pts: [t, ganho] com rampas
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; g.gain.setValueAtTime(pts[0][1], 0); for (const [t, v] of pts.slice(1)) g.gain.linearRampToValueAtTime(v, Math.max(0.001, t));
    for (const [f, Q, a] of fs) { const b = c.createBiquadFilter(), h = c.createGain(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = Q; h.gain.value = a; s.connect(b); b.connect(h); h.connect(g); }
    g.connect(bus); s.start(0, rate * 1.3); s.stop(duration);
  };
  const FMT = [[620, 1.4, 1], [1150, 1.8, 0.8], [2500, 1.2, 0.35]], GRITO = [[850, 1.3, 1], [1350, 1.5, 1], [2900, 1, 0.5]], OOH = [[380, 2, 1.2], [780, 2.5, 0.8], [2200, 1.5, 0.12]];
  camada(1, FMT, [[0, 0.16], [duration, 0.2]]); // murmúrio constante
  const onda = (nome, forca, sobe, segura, desce) => { // envelope que nunca sobrepõe: pega o maior
    const P = []; const evs = events.filter((v) => nome[v.name]); const passo = 0.1;
    for (let t = 0; t <= duration; t += passo) { let m = 0; for (const v of evs) { const u = t - v.t, k = nome[v.name] * forca; if (u < 0 || u > sobe + segura + desce) continue; m = Math.max(m, k * (u < sobe ? u / sobe : u < sobe + segura ? 1 : (1 - (u - sobe - segura) / desce) ** 2)); } P.push([t, m]); }
    return P;
  };
  camada(1.12, GRITO, onda({ lead: 0.55, escape: 0.9, pickup: 0.35, finish: 0 }, 0.75, 0.2, 0.5, 1.9));
  camada(0.86, OOH, onda({ stab: 1, eliminate: 0.8 }, 0.9, 0.12, 0.45, 1.2));
  camada(1.2, GRITO, onda({ finish: 1 }, 1.9, 0.12, 2, 1));
  const g = c.createGain(); g.gain.value = 0; g.connect(e.sfx); // apito do juiz
  for (const [t, d] of [[0.04, 0.12], [0.22, 0.34]]) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.015); g.gain.setValueAtTime(0.09, t + d); g.gain.linearRampToValueAtTime(0, t + d + 0.04); }
  for (const f of [2870, 3120]) { const o = c.createOscillator(), l = c.createOscillator(), lg = c.createGain(); o.frequency.value = f; l.frequency.value = 38; lg.gain.value = 90; l.connect(lg); lg.connect(o.frequency); o.connect(g); o.start(0); l.start(0); o.stop(0.7); l.stop(0.7); }
}

export async function renderOffline(events, duration, { music = true, sampleRate = 48000, seed = 1, estadio = false } = {}) {
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  const e = new AudioEngine(ctx, { music });
  const style = musicStyle(seed);
  e.transpose = style.tom;
  if (estadio) { torcida(e, events, duration, seed); e.master.gain.value = 0.72; } // a torcida soma volume: volta para ~-14 LUFS
  const levels = events.filter((ev) => ev.name === 'intensity').map((ev) => [ev.t, ev.p.level]);
  const intensityAt = (t) => { let l = 0; for (const [tt, v] of levels) { if (tt <= t) l = v; else break; } return l; };
  const on = events.find((ev) => ev.name === 'music' && ev.p.on), off = events.find((ev) => ev.name === 'music' && !ev.p.on);
  const fim = events.find((ev) => ev.name === 'finish');
  const m = music && on ? new Music(e, style) : null;
  if (m) m.start(on.t);
  const mEnd = Math.min(duration, off?.t ?? duration, fim?.t ?? duration); // a música para no acorde da vitória
  const screen = events.some((ev) => ev.name === 'results');
  let k = 0;
  const plan = (until) => { // agenda tudo que começa antes de 'until'
    if (m) m.schedule(Math.min(until, mEnd), intensityAt);
    for (; k < events.length && events[k].t < until; k++) { const ev = events[k]; if (SFX[ev.name]) SFX[ev.name](e, ev.t + 0.0001, { screen, ...ev.p }); }
  };
  const STEP = 0.2, AHEAD = 0.3;
  plan(STEP + AHEAD);
  for (let t = STEP; t < duration; t += STEP) ctx.suspend(t).then(() => { plan(t + STEP + AHEAD); ctx.resume(); });
  return encodeWav(await ctx.startRendering());
}

export function encodeWav(buf) {
  const ch = buf.numberOfChannels, sr = buf.sampleRate, n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const v = Math.max(-1, Math.min(1, data[c][i]));
    out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2;
  }
  return new Uint8Array(out.buffer);
}
