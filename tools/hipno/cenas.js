// Vídeos hipnóticos: cada cena = init() -> {frames, ev:[{t,k,...}]} e draw(n) SEM estado (qualquer quadro pode ser desenhado sozinho)
const W = 1080, H = 1920, FPS = 60, TAU = Math.PI * 2;
const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { alpha: false });
const hsl = (h, s, l, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), sm = (x) => { x = cl(x); return x * x * (3 - 2 * x); };
const novo = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')); return c; };
const glows = {};
function glow(x, y, r, hue, a, s = 95, l = 60) { // brilho pré-desenhado (24 matizes)
  const k = Math.round((((hue % 360) + 360) % 360) / 15) * 15 + '|' + s + '|' + l;
  const c = (glows[k] ||= novo(128, 128, (q) => { const d = q.createRadialGradient(64, 64, 0, 64, 64, 64), h = +k.split('|')[0]; d.addColorStop(0, hsl(h, s, l + 15, 1)); d.addColorStop(0.35, hsl(h, s, l, 0.4)); d.addColorStop(1, hsl(h, s, l, 0)); q.fillStyle = d; q.fillRect(0, 0, 128, 128); }));
  g.globalAlpha = cl(a); g.drawImage(c, x - r, y - r, r * 2, r * 2); g.globalAlpha = 1;
}
const fundo = (h, s = 45, l = 11) => novo(W, H, (q) => { const d = q.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 1150); d.addColorStop(0, hsl(h, s, l)); d.addColorStop(0.6, hsl(h + 15, s, l * 0.42)); d.addColorStop(1, '#020206'); q.fillStyle = d; q.fillRect(0, 0, W, H); });
const cenas = {};
// RESPIRAÇÃO: a imagem cresce e recolhe ~6x por minuto (o ritmo da respiração lenta estudada); ciclos inteiros = loop sem emenda
const respira = (t, T, ciclos) => (1 - Math.cos((TAU * t * ciclos) / T)) / 2;
// PONTO DE FIXAÇÃO: um miolo claro que nunca some nem sai do lugar
const foco = (r, h, a = 1) => { glow(0, 0, r * 5, h, 0.55 * a); glow(0, 0, r * 2.2, h, 0.9 * a); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); };

// ============================================================ 1) FUGA DOS ANÉIS
cenas.aneis = {
  init() {
    const NR = 15, RB = 19, cx = W / 2, cy = H / 2; let melhor = null;
    for (let seed = 1; seed < 400 && !melhor; seed++) {
      const r = rng(seed), an = Array.from({ length: NR }, (_, i) => ({ a: r() * TAU, w: (i % 2 ? -1 : 1) * (0.7 + r() * 0.6), gap: 0.86 - i * 0.012, R: 150 + i * 25 }));
      let x = 0, y = 0, vx = (r() - 0.5) * 500, vy = -200, q = 0, out = null; const fr = [], ev = [], dt = 1 / 960;
      for (let s = 0; s < 960 * 46; s++) {
        const t = s * dt;
        if (s % 16 === 0) fr.push({ x, y, q, R: an.map((o) => o.R), a: an.map((o) => o.a) });
        if (out != null && t > out + 2.2) break;
        for (let i = q; i < NR; i++) { const o = an[i]; o.a += o.w * dt; o.R += (150 + (i - q) * 25 - o.R) * dt * 3.2; }
        vy += 900 * dt; x += vx * dt; y += vy * dt;
        if (q < NR) {
          const o = an[q], d = Math.hypot(x, y), th = Math.atan2(y, x); let df = ((th - o.a) % TAU + TAU) % TAU; if (df > Math.PI) df -= TAU;
          const livre = Math.abs(df) < o.gap / 2 - (RB * 0.8) / o.R;
          if (d > o.R + 4 && livre) { ev.push({ t, k: 'quebra', i: q, R: o.R, a: o.a, x, y }); q++; if (q === NR) { out = t; ev.push({ t, k: 'fim', x, y }); } }
          else if (d + RB + 6 > o.R && !livre) {
            const nx = x / d, ny = y / d, vn = vx * nx + vy * ny; x = nx * (o.R - RB - 6); y = ny * (o.R - RB - 6);
            if (vn > 0) { vx -= 2 * vn * nx; vy -= 2 * vn * ny; const v = Math.hypot(vx, vy), a2 = Math.atan2(vy, vx) + (r() - 0.5) * 0.16, v2 = cl(v * 1.01, 640, 980); vx = Math.cos(a2) * v2; vy = Math.sin(a2) * v2; ev.push({ t, k: 'bate', i: q, x: nx * o.R, y: ny * o.R, pan: nx }); }
          }
        }
      }
      if (out > 27 && out < 40) melhor = { fr, ev, seed };
    }
    const pr = rng(9); this.p = Array.from({ length: 60 }, () => [pr(), pr(), pr(), pr()]);
    Object.assign(this, melhor, { NR, RB, cx, cy, bg: fundo(255) }); return { frames: melhor.fr.length, ev: melhor.ev };
  },
  draw(n) {
    const F = this.fr[n], t = n / FPS, { cx, cy, NR, RB } = this; const hue = (i) => 205 + i * 20 + t * 12;
    let zoom = cl(512 / F.R[NR - 1], 1, 1.95), tr = 0; if (F.q >= NR) zoom = 1.95; for (const e of this.ev) if (e.k !== 'bate' && t >= e.t && t < e.t + 0.6) { const k = Math.exp(-(t - e.t) * 9); zoom += 0.035 * k; tr += 9 * k; }
    g.drawImage(this.bg, 0, 0); g.save(); g.translate(cx + Math.sin(t * 91) * tr, cy + Math.cos(t * 77) * tr); g.scale(zoom, zoom);
    g.globalCompositeOperation = 'lighter'; glow(0, 0, 880, hue(F.q) + 40, 0.2 + 0.05 * Math.sin(t * 2)); glow(F.x, F.y, 330, hue(F.q), 0.28);
    for (let i = F.q; i < NR; i++) {
      const R = F.R[i], a0 = F.a[i] + this.gapDe(i) / 2, a1 = F.a[i] + TAU - this.gapDe(i) / 2; let br = i === F.q ? 0.35 : 0;
      for (let j = this.ev.length - 1; j >= 0; j--) { const e = this.ev[j]; if (e.t > t) continue; if (t - e.t > 0.5) break; if (e.k === 'bate') br += Math.exp(-(t - e.t) * 8) * Math.exp(-(i - e.i) * 0.45); }
      br = cl(br); const c = hue(i); g.lineCap = 'round';
      for (const [lw, al] of [[34, 0.07 + 0.16 * br], [21, 0.13 + 0.2 * br]]) { g.strokeStyle = hsl(c, 95, 60, al); g.lineWidth = lw; g.beginPath(); g.arc(0, 0, R, a0, a1); g.stroke(); }
      g.strokeStyle = hsl(c, 92, 58 + 26 * br); g.lineWidth = 9; g.beginPath(); g.arc(0, 0, R, a0, a1); g.stroke();
    }
    for (const e of this.ev) { // anel quebrando em faíscas
      const u = t - e.t; if (u < 0 || u > 1.1 || e.k === 'bate') continue; const fim = e.k === 'fim', R = fim ? 60 : e.R, k = u / 1.1;
      g.strokeStyle = hsl(hue(e.i ?? 3), 95, 70, (1 - k) ** 2 * 0.8); g.lineWidth = 14 * (1 - k); g.beginPath(); g.arc(fim ? e.x : 0, fim ? e.y : 0, R + (fim ? 1400 : 260) * (1 - (1 - k) ** 3), 0, TAU); g.stroke();
      for (const p of this.p) { const a = p[0] * TAU, d = R + (120 + 420 * p[1]) * (fim ? 2 : 1) * (1 - Math.exp(-u * 3)), x = (fim ? e.x : 0) + Math.cos(a) * d, y = (fim ? e.y : 0) + Math.sin(a) * d + 300 * u * u; glow(x, y, (10 + 26 * p[2]) * (1 - k), hue((e.i ?? 0) + p[3] * 3), 1 - k); }
    }
    for (let j = 34; j > 0; j--) { const q = this.fr[n - j]; if (q) glow(q.x, q.y, RB * (2.1 - j * 0.045), hue(F.q) + 150 - j * 5, 0.42 * (1 - j / 35)); }
    glow(F.x, F.y, RB * 3.4, 45, 0.9); g.globalCompositeOperation = 'source-over';
    const s = g.createRadialGradient(F.x - 6, F.y - 7, 2, F.x, F.y, RB); s.addColorStop(0, '#fff'); s.addColorStop(0.6, '#fff3c4'); s.addColorStop(1, '#ffb92e'); g.fillStyle = s; g.beginPath(); g.arc(F.x, F.y, RB, 0, TAU); g.fill();
    g.restore();
  },
  gapDe: (i) => 0.86 - i * 0.012,
};

// ============================================================ 2) MANDALA MUSICAL (começo = fim: loop perfeito)
cenas.mandala = {
  init() {
    this.T = 40; this.K = 17; this.n = Array.from({ length: this.K }, (_, i) => 26 - i); this.R = this.n.map((_, i) => 92 + i * 25.5); this.bg = fundo(285, 50, 10);
    const ev = []; this.hits = this.n.map((n, i) => { const h = []; for (let k = 0; k < 2 * n; k++) { const t = (k * this.T) / (2 * n); h.push(t); ev.push({ t, k: 'nota', i, lado: k % 2 }); } return h; });
    ev.sort((a, b) => a.t - b.t); return { frames: this.T * FPS, ev };
  },
  ang(i, t) { const u = (((t * this.n[i]) / this.T) % 1 + 1) % 1; return Math.PI * (u < 0.5 ? u * 2 : 2 - u * 2); }, // 0 = direita, PI = esquerda
  draw(f) {
    const t = f / FPS, cx = W / 2, cy = H / 2, K = this.K; const hue = (i) => 185 + i * 10.5 + 360 * (t / this.T);
    g.drawImage(this.bg, 0, 0); g.save(); g.translate(cx, cy); g.rotate(TAU * (t / this.T)); g.globalCompositeOperation = 'lighter'; const rs = respira(t, this.T, 4); g.scale(0.93 + 0.09 * rs, 0.93 + 0.09 * rs);
    glow(0, 0, 900, hue(4), 0.1 + 0.16 * rs); const br = this.n.map((n, i) => Math.exp(-((t % (this.T / (2 * n)))) * 4.5));
    for (let i = 0; i < K; i++) { g.strokeStyle = hsl(hue(i), 85, 55, 0.16 + 0.6 * br[i]); g.lineWidth = 2.5 + 4 * br[i]; g.beginPath(); g.arc(0, 0, this.R[i], 0, TAU); g.stroke(); }
    for (const sg of [1, -1]) { // metade de cima e o espelho de baixo
      const P = this.R.map((R, i) => { const a = this.ang(i, t); return [sg * R * Math.cos(a), -sg * R * Math.sin(a)]; });
      for (const [lw, al] of [[16, 0.09], [4, 0.5]]) for (let i = 0; i < K - 1; i++) { g.strokeStyle = hsl(hue(i), 90, 62, al); g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); g.moveTo(...P[i]); g.lineTo(...P[i + 1]); g.stroke(); }
      for (let i = 0; i < K; i++) {
        for (let j = 1; j <= 16; j++) { const a = this.ang(i, t - j * 0.016); glow(sg * this.R[i] * Math.cos(a), -sg * this.R[i] * Math.sin(a), 21 - j, hue(i), 0.32 * (1 - j / 17)); }
        glow(...P[i], 34 + 46 * br[i], hue(i), 0.75 + 0.25 * br[i]);
        g.fillStyle = '#fff'; g.beginPath(); g.arc(...P[i], 8.5 + 4 * br[i], 0, TAU); g.fill();
      }
      for (let i = 0; i < K; i++) glow(sg * this.R[i], 0, 60 * br[i] + 1, hue(i), br[i]);
    }
    const c = br.reduce((a, b) => a + b, 0) / K; glow(0, 0, 90 + 190 * c, hue(3), 0.5 + 0.5 * c); foco(10 + 3 * rs, hue(3)); if (c > 0.35) glow(0, 0, 900 * c, hue(8), 0.5 * c);
    g.restore();
  },
};

// ============================================================ 3) CAOS VIRA IMAGEM
cenas.caos = {
  init() {
    const R = 15.2, X0 = 42, X1 = W - 42, Y1 = 1690, N = 1130, SUB = 5, S = 60, TT = 35.5, r = rng(12); // bolinhas
    const x = new Float32Array(N), y = new Float32Array(N), px = new Float32Array(N), py = new Float32Array(N), nasc = new Float32Array(N), pegs = [];
    for (let l = 0; l < 5; l++) for (let c = 0; c < 9 - (l % 2); c++) pegs.push([W / 2 + (c - (8 - (l % 2)) / 2) * 104, 330 + l * 82]);
    for (let i = 0; i < N; i++) nasc[i] = 0.2 + (i / N) * 26.5;
    const F = Math.round(TT * S), T = new Float32Array(F * N * 2), CW = 32, GX = Math.ceil(W / CW) + 2, GY = Math.ceil(H / CW) + 12, cab = new Int32Array(GX * GY), prox = new Int32Array(N), ev = [], ult = new Float32Array(pegs.length).fill(-9), dt = 1 / (S * SUB); let viv = 0; const D = 2 * R;
    for (let f = 0; f < F; f++) {
      for (let s = 0; s < SUB; s++) {
        const t = f / S + s * dt;
        while (viv < N && nasc[viv] <= t) { const i = viv++; x[i] = W / 2 + 330 * Math.sin(nasc[i] * 1.55) + (r() - 0.5) * 60; y[i] = -20 - r() * 40; px[i] = x[i] - (r() - 0.5) * 2; py[i] = y[i] - 2.2; }
        for (let i = 0; i < viv; i++) { let vx = (x[i] - px[i]) * 0.9985, vy = (y[i] - py[i]) * 0.9985; const v = Math.hypot(vx, vy); if (v > 6.5) { vx *= 6.5 / v; vy *= 6.5 / v; } if (v < 0.02) { vx = 0; vy *= 0.5; } px[i] = x[i]; py[i] = y[i]; x[i] += vx; y[i] += vy + 1500 * dt * dt; }
        for (let it = 0; it < 3; it++) {
          cab.fill(-1); for (let i = 0; i < viv; i++) { const c = ((x[i] / CW) | 0) + 1 + ((((y[i] + 200) / CW) | 0) * GX); prox[i] = cab[c]; cab[c] = i; }
          for (let i = 0; i < viv; i++) {
            const cx = ((x[i] / CW) | 0) + 1, cy = ((y[i] + 200) / CW) | 0;
            for (let b = Math.max(0, cy - 1); b <= Math.min(GY - 1, cy + 1); b++) for (let a = cx - 1; a <= cx + 1; a++) for (let j = cab[a + b * GX]; j >= 0; j = prox[j]) if (j > i) { const dx = x[j] - x[i], dy = y[j] - y[i], d2 = dx * dx + dy * dy; if (d2 < D * D && d2 > 1e-6) { const d = Math.sqrt(d2), k = ((D - d) / d) * 0.48; x[i] -= dx * k; y[i] -= dy * k; x[j] += dx * k; y[j] += dy * k; } }
            if (y[i] < 760 && y[i] > 280) for (let p = 0; p < pegs.length; p++) { const dx = x[i] - pegs[p][0], dy = y[i] - pegs[p][1], d = Math.hypot(dx, dy), m = R + 13; if (d < m && d > 1e-4) { x[i] = pegs[p][0] + (dx / d) * m; y[i] = pegs[p][1] + (dy / d) * m; if (t - ult[p] > 0.16) { ult[p] = t; ev.push({ t, k: 'pino', p, pan: pegs[p][0] / 540 - 1 }); } } }
            if (x[i] < X0 + R) { x[i] = X0 + R + r() * 0.5; px[i] = x[i] - 0.25; } if (x[i] > X1 - R) { x[i] = X1 - R - r() * 0.5; px[i] = x[i] + 0.25; } if (y[i] > Y1 - R) { y[i] = Y1 - R; px[i] += (x[i] - px[i]) * 0.3; }
          }
        }
      }
      for (let i = 0; i < N; i++) { T[(f * N + i) * 2] = i < viv ? x[i] : -99; T[(f * N + i) * 2 + 1] = y[i]; }
    }
    // a cor de cada bolinha vem de ONDE ela vai parar: o desenho só aparece quando todas chegam
    let topo = Y1; for (let i = 0; i < N; i++) topo = Math.min(topo, y[i]);
    const img = novo(W, H, (q) => this.arte(q, X0, X1, Y1 - 1000, Y1)), d = img.getContext('2d').getImageData(0, 0, W, H).data;
    this.cor = Array.from({ length: N }, (_, i) => { let a = [0, 0, 0], c = 0; for (let v = -8; v <= 8; v += 4) for (let u = -8; u <= 8; u += 4) { const k = ((cl(Math.round(y[i] + v), 0, H - 1)) * W + cl(Math.round(x[i] + u), 0, W - 1)) * 4; a[0] += d[k]; a[1] += d[k + 1]; a[2] += d[k + 2]; c++; } return a.map((z) => Math.round((z / c) / 24) * 24); });
    this.spr = {}; for (const c of this.cor) this.spr[c.join()] ||= novo(40, 40, (q) => { const f = (k) => `rgb(${c.map((z) => Math.min(255, Math.round(k > 0 ? z + (255 - z) * k : z * (1 + k)))).join()})`, e = q.createRadialGradient(14, 13, 1, 20, 20, 19); e.addColorStop(0, f(0.75)); e.addColorStop(0.35, f(0.12)); e.addColorStop(0.8, f(-0.08)); e.addColorStop(1, f(-0.45)); q.fillStyle = e; q.beginPath(); q.arc(20, 20, 18.6, 0, TAU); q.fill(); });
    Object.assign(this, { N, T, F, pegs, X0, X1, Y1, R, tFim: 29.8, bg: fundo(222, 45, 13) }); ev.push({ t: this.tFim, k: 'revela' }); ev.sort((a, b) => a.t - b.t); this.pev = ev; this.topo = topo; return { frames: F, ev, topo };
  },
  arte(q, x0, x1, y0, y1) { // bola de futebol no gramado, com céu de pôr do sol
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - 35, R = 345; const c = q.createLinearGradient(0, y0, 0, y1); c.addColorStop(0, '#2a1a8a'); c.addColorStop(0.35, '#c22a9a'); c.addColorStop(0.62, '#ff7a2e'); c.addColorStop(0.8, '#ffc93a'); q.fillStyle = c; q.fillRect(0, 0, W, H);
    for (let i = 0; i < 9; i++) { q.fillStyle = i % 2 ? '#0c9a3c' : '#19c24e'; q.fillRect(x0 + ((x1 - x0) / 9) * i, y1 - 180, (x1 - x0) / 9 + 1, 400); }
    q.fillStyle = '#ffffff'; q.beginPath(); q.arc(cx, cy, R, 0, TAU); q.fill(); q.save(); q.clip(); q.fillStyle = '#111118'; q.strokeStyle = '#111118'; q.lineWidth = 24;
    const pent = (x, y, s, a) => { q.beginPath(); for (let i = 0; i < 5; i++) q.lineTo(x + Math.cos(a + (i * TAU) / 5) * s, y + Math.sin(a + (i * TAU) / 5) * s); q.closePath(); q.fill(); };
    pent(cx, cy, 128, -Math.PI / 2); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * TAU) / 5; q.beginPath(); q.moveTo(cx + Math.cos(a) * 110, cy + Math.sin(a) * 110); q.lineTo(cx + Math.cos(a) * 235, cy + Math.sin(a) * 235); q.stroke(); pent(cx + Math.cos(a) * 330, cy + Math.sin(a) * 330, 122, a + Math.PI); } q.restore();
  },
  draw(n) {
    const t = n / FPS, { N, T, X0, X1, Y1, R } = this; g.drawImage(this.bg, 0, 0);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(X0, 760, X1 - X0, Y1 - 760);
    g.globalCompositeOperation = 'lighter'; glow(W / 2 + 330 * Math.sin(t * 1.55), 20, 260, 200 + t * 14, t < 27 ? 0.55 : 0.55 * cl(28 - t)); g.globalCompositeOperation = 'source-over';
    const hit = {}; for (const e of this.pev) if (e.k === 'pino' && e.t <= t && t - e.t < 0.4) hit[e.p] = Math.exp(-(t - e.t) * 9);
    this.pegs.forEach(([x, y], i) => { const h = hit[i] || 0; g.globalCompositeOperation = 'lighter'; glow(x, y, 30 + 34 * h, 190 + i * 7, 0.25 + 0.75 * h); g.globalCompositeOperation = 'source-over'; g.fillStyle = hsl(190 + i * 7, 80, 62 + 30 * h); g.beginPath(); g.arc(x, y, 12, 0, TAU); g.fill(); });
    const rv = t - this.tFim;
    for (let i = 0; i < N; i++) {
      const o = (n * N + i) * 2, x = T[o]; if (x < 0) continue; const y = T[o + 1], sp = this.spr[this.cor[i].join()];
      if (n > 2) { const a = o - N * 4, dx = x - T[a], dy = y - T[a + 1]; if (T[a] > 0 && dx * dx + dy * dy > 160) { g.globalAlpha = 0.25; g.drawImage(sp, x - dx - R, y - dy - R, 2 * R, 2 * R); g.globalAlpha = 0.5; g.drawImage(sp, x - dx / 2 - R, y - dy / 2 - R, 2 * R, 2 * R); g.globalAlpha = 1; } }
      let z = 1; if (rv > 0) { const d = Math.hypot(x - W / 2, y - 1190) / 900, u = rv - d * 1.1; if (u > 0 && u < 0.6) z = 1 + 0.38 * Math.sin((u / 0.6) * Math.PI); }
      const s = (R + 1) * z; g.drawImage(sp, x - s, y - s, 2 * s, 2 * s);
      if (z > 1.12) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = (z - 1.12) * 1.4; g.drawImage(sp, x - s, y - s, 2 * s, 2 * s); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    }
    g.strokeStyle = 'rgba(190,215,255,.75)'; g.lineWidth = 7; g.lineJoin = 'round'; g.beginPath(); g.moveTo(X0 - 5, 740); g.lineTo(X0 - 5, Y1 + 5); g.lineTo(X1 + 5, Y1 + 5); g.lineTo(X1 + 5, 740); g.stroke();
  },
};

// ============================================================ 4) FLOR INFINITA (loop perfeito)
cenas.flor = {
  init() {
    this.T = 32; this.M = 150; this.N = 1050; this.G = Math.PI * (3 - Math.sqrt(5)); this.bg = fundo(325, 55, 8); this.bat = 32 / 53; /* 1,656 Hz (99 bpm) */ const ev = [];
    for (let b = 0; b * this.bat < this.T - 0.01; b++) { ev.push({ t: b * this.bat, k: 'pulso', b }); for (const o of [0, 0.25, 0.5, 0.75]) ev.push({ t: (b + o) * this.bat, k: 'arp', b, o: o * 4 }); } this.nb = Math.round(this.T / this.bat); return { frames: this.T * FPS, ev };
  },
  delta(u) { return 0.0062 * Math.sin(TAU * u) + 0.001 * Math.sin(TAU * 2 * u); },
  draw(f) {
    const u = f / (this.T * FPS), t = u * this.T, { M, N, G } = this; g.drawImage(this.bg, 0, 0); g.save(); g.translate(W / 2, H / 2);
    const desl = u * M, j0 = Math.floor(desl), de = this.delta(u), rs = respira(t, this.T, 3), comp = -((M * G) % TAU) * u - TAU * u - 480 * de, C = 31; const pb = t / this.bat, fase = pb % 1;
    g.globalCompositeOperation = 'lighter'; g.scale(1 + 0.13 * rs, 1 + 0.13 * rs); glow(0, 0, 420 + 90 * Math.exp(-fase * 4) + 190 * rs, 330 + 360 * u, 0.3 + 0.22 * rs);
    const L = []; for (let i = N; i >= 0; i--) {
      const j = j0 - i, k = desl - j; if (k < 0.02) continue; const r = C * Math.sqrt(k), a = j * G + k * de + comp, x = r * Math.cos(a), y = r * Math.sin(a); if (Math.abs(x) > 580 || Math.abs(y) > 1000) continue;
      let p = 0; for (let w = 0; w < 3; w++) { const d = r - (fase + w) * 460; p += 0.62 * Math.exp(-(d * d) / 9000) * Math.min(1, (fase + w) * 3) * (1 - (fase + w) / 3); }
      L.push([x, y, r, cl(p), (3 + 12.5 * sm(r / 700) + 4.5 * cl(p)) * cl(k / 3 + 0.2)]);
    }
    for (const [x, y, r, p, s] of L) glow(x, y, s * (2.2 + 1.6 * p), 190 + r * 0.33 - 360 * u, 0.28 + 0.6 * p);
    g.globalCompositeOperation = 'source-over';
    for (const [x, y, r, p, s] of L) { const h = 190 + r * 0.33 - 360 * u; g.fillStyle = hsl(h, 90, 56 + 30 * p); g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill(); g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.arc(x - s * 0.3, y - s * 0.32, s * 0.28, 0, TAU); g.fill(); }
    g.globalCompositeOperation = 'lighter'; foco(9 + 3 * rs, 330 + 360 * u);
    g.restore();
  },
};
const vin = novo(W, H, (q) => { const d = q.createRadialGradient(W / 2, H / 2, 620, W / 2, H / 2, 1180); d.addColorStop(0, 'rgba(0,0,0,0)'); d.addColorStop(1, 'rgba(0,0,0,.6)'); q.fillStyle = d; q.fillRect(0, 0, W, H); });
let atual; window.init = (nome) => { atual = cenas[nome]; return atual.init(); };
window.quadro = (n) => { g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; atual.draw(n); g.drawImage(vin, 0, 0); return cv.toDataURL('image/jpeg', 0.95); };
