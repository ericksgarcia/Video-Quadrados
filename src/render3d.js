// Visual "3D" (padrão desde 27/12/2026): a mesma corrida vista como uma maquete — paredes, tijolos, massa, pistões e quadrados
// são blocos com altura, luz vinda de cima à esquerda, sombra no chão e textura. O visual chapado antigo: --visual flat.
//
// Projeção: o TOPO de cada bloco fica exatamente onde a física diz (nada muda de lugar) e a face da frente desce HB px abaixo
// dele. Por isso a ordem é sempre: chão -> sombras -> faces -> topos. O que não se move é desenhado uma vez, na resolução final.
// Todo acaso vem de makeRng ou do Math.random semeado por quadro (main.js): o render em paralelo depende disso.
import { TILE, COLS, ROWS, U } from './game.js';
import { makeRng } from './rng.js';
import { Renderer, W, H, shade, colorDist, clamp, hexRgb, drawKnife, drawHammer } from './render.js';

const HB = 13;                       // altura dos blocos (px do jogo)
const INK = '#14171b';
const rgba = (hex, a) => { const [r, g, b] = hexRgb(hex); return `rgba(${r},${g},${b},${a})`; };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const GOLD = '#ffc928';

function glowSprite(hex, a = 1) {
  const c = canvas(128, 128), g = c.getContext('2d'), k = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  k.addColorStop(0, rgba(hex, a)); k.addColorStop(0.35, rgba(hex, a * 0.55)); k.addColorStop(1, rgba(hex, 0));
  g.fillStyle = k; g.fillRect(0, 0, 128, 128);
  return c;
}

// textura de concreto: manchas largas + grãos + furinhos
function concrete(size, base, rnd, { grain = 0.05, holes = 26, cracks = 0 } = {}) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  const wrap = (x, y, r, fn) => { for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) if (x + dx > -r && x + dx < size + r && y + dy > -r && y + dy < size + r) fn(x + dx, y + dy); };
  for (let i = 0; i < 26; i++) {
    const r = 40 + rnd() * 90, light = rnd() < 0.5;
    wrap(rnd() * size, rnd() * size, r, (x, y) => { const k = g.createRadialGradient(x, y, 0, x, y, r); k.addColorStop(0, light ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.055)'); k.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = k; g.fillRect(x - r, y - r, 2 * r, 2 * r); });
  }
  for (let i = 0; i < size * size * 0.035; i++) { g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${grain * rnd()})` : `rgba(0,0,0,${grain * 1.4 * rnd()})`; const s = 1 + rnd() * 1.8; g.fillRect(rnd() * size, rnd() * size, s, s); }
  for (let i = 0; i < holes; i++) { const x = rnd() * size, y = rnd() * size, r = 0.8 + rnd() * 1.9; g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.arc(x + 0.6, y + 0.9, r * 0.7, 0, 7); g.fill(); }
  for (let i = 0; i < cracks; i++) {
    let x = rnd() * size, y = rnd() * size, a = rnd() * 7;
    const pts = [[x, y]]; for (let k = 0; k < 7; k++) { a += (rnd() - 0.5) * 1.3; x += Math.cos(a) * (8 + rnd() * 14); y += Math.sin(a) * (8 + rnd() * 14); pts.push([x, y]); }
    for (const [d, col] of [[1.2, 'rgba(255,255,255,.10)'], [0, 'rgba(0,0,0,.38)']]) { g.strokeStyle = col; g.lineWidth = 1.4; g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px + d, py + d) : g.moveTo(px + d, py + d))); g.stroke(); }
  }
  return c;
}

export class Renderer3D extends Renderer {
  attach(game) {
    this.opts.efeitos = true;
    this.crownSize = 32;
    this.glows = new Map(); this.brickCache = new Map(); this.pistonPrev = new Map();
    super.attach(game);
    this.g.imageSmoothingQuality = 'high';
    this.tops = game.racers.map((r) => this.makeTop(r));
    this.lastPos = game.racers.map((r) => [r.x, r.y]);
    this.finishC = null;
    if (game.finishTiles.length) {
      const cs = game.finishTiles.map((k) => k.c), rs = game.finishTiles.map((k) => k.r);
      this.finishC = { x0: Math.min(...cs) * TILE, x1: (Math.max(...cs) + 1) * TILE, y0: Math.min(...rs) * TILE, y1: (Math.max(...rs) + 1) * TILE };
    }
    this.sprShadow = this.makeShadow();
    this.ripple = []; // ondas de choque correndo por dentro da massa
    this.led = { cor: '#dfe8f2', ant: '#dfe8f2', k: 1, pulso: 0 }; // iluminação da arena: branca com todos presos, depois a cor do líder
    this.small = canvas(135, 240);
    this.vignette = canvas(W, H);
    const v = this.vignette.getContext('2d'), k = v.createRadialGradient(W * 0.45, H * 0.43, H * 0.3, W * 0.45, H * 0.43, H * 0.68);
    k.addColorStop(0, 'rgba(0,0,0,0)'); k.addColorStop(1, 'rgba(0,0,0,.42)'); v.fillStyle = k; v.fillRect(0, 0, W, H);
  }

  glow(hex) { let s = this.glows.get(hex); if (!s) this.glows.set(hex, (s = glowSprite(hex))); return s; }
  drawGlow(hex, x, y, r, a) { const g = this.g; g.globalAlpha = a; g.drawImage(this.glow(hex), x - r, y - r, 2 * r, 2 * r); g.globalAlpha = 1; }

  makeShadow() {
    const c = canvas(160, 160), g = c.getContext('2d');
    g.filter = 'blur(9px)'; g.fillStyle = '#000'; g.beginPath(); g.roundRect(34, 34, 92, 92, 12); g.fill();
    return c; // o quadrado ocupa 92/160 do desenho
  }

  // topo do quadrado: moldura brilhante na cor do clube + placa branca com o escudo
  makeTop(r) {
    const S = 192, c = canvas(S, S), g = c.getContext('2d'), col = this.colorOf(r.i), dark = colorDist(col, '#000000') < 90;
    g.imageSmoothingQuality = 'high';
    const R = S * 0.13;
    const k = g.createLinearGradient(0, 0, S, S);
    k.addColorStop(0, shade(col, dark ? 0.32 : 0.38)); k.addColorStop(0.45, col); k.addColorStop(1, shade(col, -0.28));
    g.fillStyle = k; g.beginPath(); g.roundRect(3, 3, S - 6, S - 6, R); g.fill();
    const img = r.team.crest?.img;
    if (img) {
      const m = S * 0.145;
      g.fillStyle = shade(col, -0.5); g.beginPath(); g.roundRect(m - 2, m - 3, S - 2 * m + 4, S - 2 * m + 5, R * 0.7); g.fill();
      const p = g.createLinearGradient(0, m, 0, S - m); p.addColorStop(0, '#ffffff'); p.addColorStop(1, '#e4e7ec');
      g.fillStyle = p; g.beginPath(); g.roundRect(m, m, S - 2 * m, S - 2 * m, R * 0.6); g.fill();
      const q = (S - 2 * m) * 0.97 / Math.max(img.width, img.height), w = img.width * q, h = img.height * q;
      g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 5; g.shadowOffsetY = 3;
      g.drawImage(img, (S - w) / 2, (S - h) / 2, w, h); g.shadowColor = 'transparent';
    } else if (r.team.type !== 'color') { g.save(); g.beginPath(); g.roundRect(8, 8, S - 16, S - 16, R * 0.8); g.clip(); g.drawImage(this.badges[r.i], 0, 0, S, S); g.restore(); }
    // reflexo suave na diagonal + fio de luz em cima/esquerda
    g.save(); g.beginPath(); g.roundRect(3, 3, S - 6, S - 6, R); g.clip();
    g.fillStyle = 'rgba(255,255,255,.13)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(S * 0.62, 0); g.lineTo(0, S * 0.62); g.fill(); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 4; g.beginPath(); g.moveTo(8, S - R); g.lineTo(8, R); g.quadraticCurveTo(8, 8, R, 8); g.lineTo(S - R, 8); g.stroke();
    g.strokeStyle = INK; g.lineWidth = 7; g.beginPath(); g.roundRect(3.5, 3.5, S - 7, S - 7, R); g.stroke();
    return c;
  }

  // ------------------------------------------------------------ cenário (uma vez só, na resolução final)
  world(g) { const { z, x, y } = this.view; g.translate(this.screenC.x, this.screenC.y); g.scale(z, z); g.translate(-x, -y); }

  buildStatic() { // duas resoluções: 1x para o mapa inteiro, 2x para os closes (o zoom continua nítido)
    this.backdrop = this.buildBackdrop();
    this.lay = [this.buildLayers(1)];
    if (this.opts.camera !== false) this.lay.push(this.buildLayers(2));
  }
  buildBackdrop() { // fundo de estádio: fica parado quando a câmera anda (dá profundidade)
    const th = this.theme, c = canvas(W, H), b0 = c.getContext('2d');
    const bg = b0.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, shade(th.bg, -0.52)); bg.addColorStop(0.42, shade(th.bg, -0.34)); bg.addColorStop(1, shade(th.bg, -0.72));
    b0.fillStyle = bg; b0.fillRect(0, 0, W, H);
    for (const [x0, a] of [[-160, 0.42], [W + 160, -0.42]]) { // fachos de refletor de estádio, bem fracos
      b0.save(); b0.translate(x0, -160); b0.rotate(-a); const b = b0.createLinearGradient(0, 0, 0, 1500); b.addColorStop(0, 'rgba(255,255,255,.15)'); b.addColorStop(1, 'rgba(255,255,255,0)');
      b0.fillStyle = b; b0.filter = `blur(${60 }px)`; b0.beginPath(); b0.moveTo(-40, 0); b0.lineTo(40, 0); b0.lineTo(330, 1500); b0.lineTo(-330, 1500); b0.fill(); b0.restore();
    }
    return c;
  }
  buildLayers(q) {
    const game = this.game, rnd = makeRng(4242), th = this.theme;
    const solid = (r, c) => { const k = game.cell(r, c); return !k || k.k === 'wall'; };
    let r0 = ROWS, r1 = 0, c0 = COLS, c1 = 0;
    const open = new Path2D(), fin = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (solid(r, c)) continue;
      r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c);
      open.rect(c * TILE - 0.3, r * TILE - 0.3, TILE + 0.6, TILE + 0.6);
      if (game.grid[r][c].k === 'finish') fin.push([r, c]);
    }
    const z = this.view.z, M = 17 / z, bx = c0 * TILE - M, by = r0 * TILE - M, bw = (c1 - c0 + 1) * TILE + 2 * M, bh = (r1 - r0 + 1) * TILE + 2 * M;
    this.board = [bx, by, bw, bh];
    this.inner = [c0 * TILE, r0 * TILE, (c1 - c0 + 1) * TILE, (r1 - r0 + 1) * TILE];
    const mk = () => { const c = canvas(W * q, H * q), g = c.getContext('2d'); g.scale(q, q); g.imageSmoothingQuality = 'high'; return [c, g]; };

    // ---- topo das paredes: placa de concreto com os corredores recortados
    const [wc, w] = mk();
    w.save(); this.world(w);
    w.fillStyle = w.createPattern(concrete(512, th.bg, rnd, { grain: 0.09, holes: 40 }), 'repeat');
    w.beginPath(); w.roundRect(bx, by, bw, bh, 12); w.fill();
    const lg = w.createLinearGradient(bx, by, bx + bw * 0.6, by + bh);
    lg.addColorStop(0, 'rgba(255,255,255,.20)'); lg.addColorStop(0.5, 'rgba(255,255,255,.02)'); lg.addColorStop(1, 'rgba(0,0,0,.20)');
    w.fillStyle = lg; w.fill();
    w.globalCompositeOperation = 'destination-out'; w.fillStyle = '#000'; w.fill(open); w.restore();
    // chanfro: fio claro onde a luz bate (bordas de cima/esquerda do bloco), escuro do outro lado
    const [ec, e] = mk(); e.save(); this.world(e); e.lineWidth = 2.6; e.lineCap = 'square';
    for (const pass of [0, 1]) {
      e.strokeStyle = pass ? 'rgba(0,0,0,.42)' : 'rgba(255,255,255,.42)'; e.beginPath();
      for (let r = r0 - 1; r <= r1 + 1; r++) for (let c = c0 - 1; c <= c1 + 1; c++) {
        if (!solid(r, c)) continue;
        const x = c * TILE, y = r * TILE, o = 1.3;
        if (!pass) { if (!solid(r - 1, c)) { e.moveTo(x, y + o); e.lineTo(x + TILE, y + o); } if (!solid(r, c - 1)) { e.moveTo(x + o, y); e.lineTo(x + o, y + TILE); } }
        else { if (!solid(r + 1, c)) { e.moveTo(x, y + TILE - o); e.lineTo(x + TILE, y + TILE - o); } if (!solid(r, c + 1)) { e.moveTo(x + TILE - o, y); e.lineTo(x + TILE - o, y + TILE); } }
      }
      e.stroke();
    }
    e.strokeStyle = 'rgba(255,255,255,.28)'; e.lineWidth = 2; e.beginPath(); e.roundRect(bx + 1, by + 1, bw - 2, bh - 2, 11); e.stroke();
    e.restore();
    // silhueta das paredes em preto (para sombra e face)
    const [sc, s] = mk(); s.drawImage(wc, 0, 0, W, H); s.globalCompositeOperation = 'source-in'; s.fillStyle = '#000'; s.fillRect(0, 0, W, H);
    w.drawImage(ec, 0, 0, W, H);

    // ---- fundo + chão
    const [fc, f] = mk();
    f.save(); this.world(f);
    f.save(); f.shadowColor = 'rgba(0,0,0,.75)'; f.shadowBlur = 60 * q; f.shadowOffsetY = 34 * q; f.fillStyle = shade(th.bg, -0.6); f.beginPath(); f.roundRect(bx, by, bw, bh + HB * 1.7, 14); f.fill(); f.restore(); // maquete com sombra
    const bs = f.createLinearGradient(0, by + bh, 0, by + bh + HB * 1.7); bs.addColorStop(0, shade(th.bg, -0.38)); bs.addColorStop(1, shade(th.bg, -0.7));
    f.fillStyle = bs; f.beginPath(); f.roundRect(bx, by + bh - 20, bw, 20 + HB * 1.7, 12); f.fill();
    f.save(); f.clip(open);
    f.fillStyle = f.createPattern(concrete(512, th.floor, rnd, { grain: 0.035, holes: 0 }), 'repeat'); f.fillRect(bx, by, bw, bh);
    f.strokeStyle = 'rgba(40,46,54,.085)'; f.lineWidth = 1.6; f.beginPath(); // juntas do piso, uma por unidade
    for (let x = (c0 % 2 ? c0 - 1 : c0) * TILE; x <= bx + bw; x += U) { f.moveTo(x, by); f.lineTo(x, by + bh); }
    for (let y = (r0 % 2 ? r0 - 1 : r0) * TILE; y <= by + bh; y += U) { f.moveTo(bx, y); f.lineTo(bx + bw, y); }
    f.stroke();
    for (const [r, c] of fin) {
      const x = c * TILE, y = r * TILE, k = f.createLinearGradient(x, y, x + TILE, y + TILE), d = (r + c) % 2;
      k.addColorStop(0, d ? '#2b2f3a' : '#ffffff'); k.addColorStop(1, d ? '#12141b' : '#dfe1e6'); f.fillStyle = k; f.fillRect(x, y, TILE, TILE);
    }
    f.restore(); f.restore();
    // sombra das paredes no chão (oclusão em volta + sombra projetada) e face da frente
    const [hc, h] = mk();
    h.filter = `blur(${7 * z * q}px)`; h.globalAlpha = 0.34; h.drawImage(sc, 0, 0, W, H);
    h.filter = `blur(${5 * z * q}px)`; h.globalAlpha = 0.36; h.drawImage(sc, 7 * z, (HB + 7) * z, W, H);
    h.filter = 'none'; h.globalAlpha = 1;
    const [ac, a] = mk(); a.fillStyle = '#000'; this.world(a); a.fill(open);
    const N = Math.round(HB * z * q);
    for (let i = N; i >= 1; i--) { // empilha a silhueta descendo: mais clara junto ao topo
      const [tc, t] = mk();
      t.drawImage(sc, 0, 0, W, H); t.globalCompositeOperation = 'source-in'; t.fillStyle = shade(th.bg, -0.36 - 0.24 * (i / N)); t.fillRect(0, 0, W, H);
      h.drawImage(tc, 0, i / q, W, H);
    }
    h.globalCompositeOperation = 'destination-in'; h.drawImage(ac, 0, 0, W, H);
    f.drawImage(hc, 0, 0, W, H);
    // texturas da massa e dos pistões
    this.massPat = this.g.createPattern(concrete(1024, th.water, rnd, { grain: 0.13, holes: 200, cracks: 34 }), 'repeat');
    return { floor: fc, wall: wc };
  }

  // ------------------------------------------------------------ rastro pintado no chão
  paint() {
    const m = this.marksG; if (!m || !this.lastPos) return;
    this.pn = (this.pn || 0) + 1;
    if (this.pn % 24 === 0) { m.save(); m.globalCompositeOperation = 'destination-out'; m.globalAlpha = 0.06; m.fillRect(-20, -20, this.marks.width, this.marks.height); m.restore(); } // vai sumindo devagar
    for (const r of this.game.racers) {
      const p = this.lastPos[r.i];
      if (r.state === 'alive' && Math.hypot(r.x - p[0], r.y - p[1]) < 30) { m.globalAlpha = 0.17; m.strokeStyle = this.colorOf(r.i); m.lineWidth = r.size * 0.3; m.lineCap = 'butt'; m.beginPath(); m.moveTo(p[0], p[1]); m.lineTo(r.x, r.y); m.stroke(); }
      p[0] = r.x; p[1] = r.y;
    }
  }
  skip(dt) { super.skip(dt); this.paint(); this.stepLed(dt); }

  // ------------------------------------------------------------ luz da arena na cor do líder
  stepLed(dt) {
    const L = this.led, S = this.game.story, w = this.story.win;
    L.k = Math.min(1, L.k + dt * 3.5); L.pulso = Math.max(0, L.pulso - dt * 1.8);
    const i = w ? w.i : S.escapeT != null ? S.lead : null;
    if (i == null) return;
    const c = this.colorOf(i), cor = colorDist(c, '#000000') < 90 ? '#c9d2dc' : c; // clube preto: luz prateada
    if (cor !== L.cor) { L.ant = L.cor; L.cor = cor; L.k = 0; L.pulso = 1; }
  }
  drawLedBack() { // refletores tingidos atrás da maquete (feitos pequenos e ampliados: são só luz borrada)
    const L = this.led, t = this.time, c = (this.ledC ||= canvas(135, 240)), q = c.getContext('2d');
    q.globalCompositeOperation = 'source-over'; q.fillStyle = '#000'; q.fillRect(0, 0, 135, 240); q.globalCompositeOperation = 'screen';
    const luz = (cor, x, y, r, a) => { q.globalAlpha = Math.min(1, a); q.drawImage(this.glow(cor), (x - r) / 8, (y - r) / 8, r / 4, r / 4); };
    for (const [cor, a] of [[L.ant, 1 - L.k], [L.cor, L.k]]) {
      if (a <= 0) continue;
      const f = a * (0.34 + 0.3 * L.pulso + 0.05 * Math.sin(t * 2));
      luz(cor, 60 + 60 * Math.sin(t * 0.5), 120, 620, f); luz(cor, W - 60 + 60 * Math.sin(t * 0.43 + 2), 200, 600, f); luz(cor, W * 0.45, H * 0.8, 820, f * 0.9);
    }
    q.globalAlpha = 1;
    const g = this.g; g.globalCompositeOperation = 'screen'; g.drawImage(c, 0, 0, W, H); g.globalCompositeOperation = 'source-over';
  }
  drawLed() { // fita de LED na borda da maquete
    const g = this.g, L = this.led, [x, y, w, h] = this.board;
    for (const [c, a] of [[L.ant, 1 - L.k], [L.cor, L.k]]) {
      if (a <= 0) continue;
      g.strokeStyle = c;
      for (const [lw, f] of [[20, 0.10], [12, 0.18], [6, 0.9]]) { g.globalAlpha = Math.min(1, a * f * (1 + L.pulso)); g.lineWidth = lw * (1 + L.pulso * 0.5); g.beginPath(); g.roundRect(x + 5, y + 5, w - 10, h - 10, 9); g.stroke(); }
      g.strokeStyle = '#ffffff'; g.globalAlpha = a * (0.55 + 0.45 * L.pulso); g.lineWidth = 1.8; g.beginPath(); g.roundRect(x + 5, y + 5, w - 10, h - 10, 9); g.stroke();
      // luz correndo pela fita
      const P = 2 * (w + h); g.setLineDash([90, P / 3 - 90]); g.lineDashOffset = -this.time * (260 + 500 * L.pulso); g.lineWidth = 4; g.globalAlpha = a * 0.9; g.beginPath(); g.roundRect(x + 5, y + 5, w - 10, h - 10, 9); g.stroke(); g.setLineDash([]);
    }
    g.globalAlpha = 1;
  }
  drawRays(r) { // raios de luz girando atrás do vencedor
    const g = this.g, t = this.story.win.t, k = clamp(t / 0.25, 0, 1);
    g.save(); g.translate(r.x, r.y); g.rotate(this.time * 0.9); g.globalCompositeOperation = 'screen';
    const R = U * 6.5 * k, q = g.createRadialGradient(0, 0, 10, 0, 0, Math.max(11, R)); q.addColorStop(0, rgba(GOLD, 0.85)); q.addColorStop(1, rgba(GOLD, 0)); g.fillStyle = q;
    for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(-R * 0.1, -R); g.lineTo(R * 0.1, -R); g.fill(); }
    g.restore();
  }

  // ------------------------------------------------------------ partículas com altura (x,y no chão + z)
  add(p) { p.max = p.life; this.particles.push(p); }
  chunks(x, y, n, color, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = (50 + Math.random() * 190) * power;
      this.add({ k: 'chunk', x, y, z: 8 + Math.random() * 10, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (150 + Math.random() * 230) * power, life: 0.9 + Math.random() * 0.8, size: 5 + Math.random() * 9, color: shade(color, (Math.random() - 0.5) * 0.4), side: shade(color, -0.5), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 18 });
    }
  }
  puff(x, y, n, color, sp = 60, size = 16, a = 0.4) {
    for (let i = 0; i < n; i++) { const t = Math.random() * 6.283, s = sp * (0.4 + Math.random()); this.add({ k: 'puff', x, y, vx: Math.cos(t) * s, vy: Math.sin(t) * s, life: 0.45 + Math.random() * 0.4, size: size * (0.7 + Math.random() * 0.7), color, a }); }
  }
  sparks(x, y, n, color, sp = 330) {
    for (let i = 0; i < n; i++) { const t = Math.random() * 6.283, s = sp * (0.4 + Math.random() * 0.8); this.add({ k: 'spark', x, y, vx: Math.cos(t) * s, vy: Math.sin(t) * s, life: 0.2 + Math.random() * 0.22, color }); }
  }
  wave(x, y, r0, r1, color, life = 0.45, lw = 7) { this.add({ k: 'wave', x, y, r0, r1, color, life, lw }); }
  flash(x, y, r, color, life = 0.35, a = 0.8) { this.add({ k: 'flash', x, y, r, color, life, a }); }
  star(x, y, color = '#ffe27a') { this.add({ k: 'star', x, y, life: 0.5, size: 7 + Math.random() * 7, color, rot: Math.random() }); }

  onEvent(name, p) {
    const game = this.game;
    switch (name) {
      case 'brickBreak': {
        const col = p.owner == null ? this.theme.brickDark : this.colorOf(p.owner);
        const xs = p.cells.map(([c]) => c), ys = p.cells.map(([, r]) => r);
        const cx = ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * TILE, cy = ((Math.min(...ys) + Math.max(...ys) + 1) / 2) * TILE;
        const n = Math.min(40, 4 + p.cells.length * 3);
        for (let i = 0; i < n; i++) { const [c, r] = p.cells[i % p.cells.length]; this.chunks((c + Math.random()) * TILE, (r + Math.random()) * TILE, 1, col); }
        this.puff(cx, cy, 7, shade(col, 0.55), 80, 24, 0.42);
        this.flash(cx, cy, U * 1.7, p.owner == null ? '#fff3d0' : col, 0.35, 0.75);
        this.wave(cx, cy, U * 0.4, U * 1.7, p.owner == null ? '#ffffff' : col);
        this.sparks(cx, cy, 6, '#ffffff');
        const lk = this.story.lock;
        if (lk && lk.openT == null && p.cells.some(([c, r]) => lk.keys.has(r * COLS + c))) {
          lk.openT = 0; lk.vy = -260;
          this.flash(lk.x, lk.y, U * 4, GOLD, 0.7, 0.9); this.wave(lk.x, lk.y, U * 0.5, U * 4.5, GOLD, 0.7, 10); this.wave(lk.x, lk.y, U * 0.3, U * 3, '#ffffff', 0.5, 5);
          this.sparks(lk.x, lk.y, 26, GOLD, 560);
          for (let i = 0; i < 12; i++) this.star(lk.x + (Math.random() - 0.5) * U * 3, lk.y + (Math.random() - 0.5) * U * 3);
        }
        break;
      }
      case 'brickHit': this.puff(p.x, p.y, 3, '#cfd3d8', 50, 11, 0.4); this.chunks(p.x, p.y, 3, p.owner == null ? this.theme.brickDark : this.colorOf(p.owner), 0.6); break;
      case 'bounce': {
        const r = game.racers[p.i]; if (!r) break;
        const h = r.size / 2 + 4, col = this.colorOf(p.i);
        const wall = (x, y) => { const k = game.cell(Math.floor(y / TILE), Math.floor(x / TILE)); return !k || k.k === 'wall'; };
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          if (!wall(p.x + dx * h, p.y + dy * h)) continue;
          const x = p.x + dx * r.size / 2, y = p.y + dy * r.size / 2;
          this.flash(x, y, r.size * 0.75, col, 0.22, 0.75);
          for (let i = 0; i < 4; i++) { const t = Math.atan2(-dy, -dx) + (Math.random() - 0.5) * 2.4, s = 120 + Math.random() * 180; this.add({ k: 'spark', x, y, vx: Math.cos(t) * s, vy: Math.sin(t) * s, life: 0.16 + Math.random() * 0.14, color: col }); }
          const m = this.marksG; m.fillStyle = col; m.globalAlpha = 0.6; // tinta que fica no pé da parede
          const v = dx === 0; m.beginPath(); m.ellipse(x - dx * 3, y - dy * 3 + (dy < 0 ? HB : 0), v ? 13 : 4, v ? 4 : 13, 0, 0, 7); m.fill();
        }
        break;
      }
      case 'clack': this.sparks(p.x, p.y, 7, '#ffffff', 300); this.flash(p.x, p.y, U * 0.7, '#ffffff', 0.18, 0.8); break;
      case 'pickupSpawn': this.wave(p.x, p.y, U * 0.25, U * 1.7, '#3ad6ec', 0.45, 7); this.flash(p.x, p.y, U * 1.6, '#3ad6ec', 0.35, 0.7); this.sparks(p.x, p.y, 12, '#3ad6ec', 340); break;
      case 'massHit': this.ripple.push({ x: p.x, y: p.y, t: this.time, a: Math.min(1, 0.45 + p.v * 0.12) }); if (this.ripple.length > 14) this.ripple.shift(); this.sparks(p.x, p.y, 5, '#ffb14a', 260); break;
      case 'stab': this.chunks(p.x, p.y, 12, this.colorOf(p.victim), 1.1); this.sparks(p.x, p.y, 16, '#ff3b30', 480); this.flash(p.x, p.y, U * 2.4, '#ff2a1f', 0.4, 0.85); this.wave(p.x, p.y, U * 0.3, U * 2, '#ff2a1f', 0.45, 8); break;
      case 'eliminate': if (p.crushed) { this.chunks(p.x, p.y, 18, this.colorOf(p.i), 1.1); this.puff(p.x, p.y, 8, '#9aa1a9', 90, 24); this.wave(p.x, p.y, U * 0.3, U * 1.8, this.colorOf(p.i)); } break;
      case 'portal': for (const [x, y] of [[p.x, p.y], [p.x2, p.y2]]) { this.wave(x, y, U * 0.3, U * 1.5, '#d44bff', 0.5, 8); this.sparks(x, y, 14, '#d44bff', 380); this.flash(x, y, U * 1.6, '#c22bff', 0.4); } break;
      case 'pickup': { const c = p.kind === 'grow' ? '#9d7bf5' : p.kind === 'hammer' ? GOLD : '#3ad6ec'; this.wave(p.x, p.y, U * 0.3, U * 2, c, 0.5, 8); this.flash(p.x, p.y, U * 2, c, 0.45); this.sparks(p.x, p.y, 16, c, 420); for (let i = 0; i < 6; i++) this.star(p.x + (Math.random() - 0.5) * U * 1.6, p.y + (Math.random() - 0.5) * U * 1.6, '#ffffff'); break; }
      case 'lead': this.wave(p.x, p.y, U * 0.35, U * 2, GOLD, 0.5, 9); this.wave(p.x, p.y, U * 0.35, U * 3, this.colorOf(p.i), 0.6, 6); this.flash(p.x, p.y, U * 2.2, this.colorOf(p.i), 0.45, 0.8); this.sparks(p.x, p.y, 14, GOLD, 420); for (let i = 0; i < 9; i++) this.star(p.x + (Math.random() - 0.5) * U, p.y - U * 0.4 + (Math.random() - 0.5) * U * 0.6); break;
      case 'finish': {
        if (this.story.win) break;
        this.story.win = { i: p.i, x: p.x, y: p.y, t: 0 };
        const col = this.colorOf(p.i);
        this.flash(p.x, p.y, U * 6, GOLD, 0.8, 0.9); this.wave(p.x, p.y, U * 0.4, U * 7, col, 0.7, 9); this.wave(p.x, p.y, U * 0.4, U * 5, '#ffffff', 0.55, 4);
        for (let i = 0; i < 90; i++) { const a = Math.random() * 6.283, s = 150 + Math.random() * 620; this.add({ k: 'conf', x: p.x, y: p.y, z: 10, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 200 + Math.random() * 420, life: 1.2 + Math.random(), size: 8 + Math.random() * 8, color: [col, GOLD, '#ffffff', shade(col, 0.4)][i % 4], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 20 }); }
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------ quadro
  draw(dt) {
    const g = this.g, game = this.game;
    this.time += dt;
    this.paint(); this.stepLed(dt);
    if (this._themeKey !== this.opts.theme) { this.applyTheme(); this.brickCache.clear(); this.buildStatic(); }
    const F = this.shot, L = F && F.z > 1.01 && this.lay[1] ? this.lay[1] : this.lay[0], V = this.view, C = this.screenC;
    g.drawImage(this.backdrop, 0, 0);
    this.drawLedBack(); this.drawAmbient();
    g.save();
    if (F && (F.z !== 1 || F.sx || F.sy)) { // câmera do diretor: zoom em volta do foco + vibração de impacto
      const e = F.w * 0.004 * Math.sin(this.time * 9); // leve inclinação viva na câmera lenta
      g.translate(C.x + F.sx, C.y + F.sy); g.rotate(e); g.scale(F.z, F.z); g.translate(-(C.x + (F.x - V.x) * V.z), -(C.y + (F.y - V.y) * V.z));
    }
    g.drawImage(L.floor, 0, 0, W, H);
    g.save(); this.world(g);
    g.globalAlpha = 0.8; g.drawImage(this.marks, -20, -20); g.globalAlpha = 1;
    g.beginPath(); g.rect(...this.inner); g.clip(); // sombras e faces nunca vazam para fora da maquete
    this.drawFinish(dt);
    this.drawPads(); this.drawPortals();
    this.drawGround();
    this.drawTrails();
    // faces (o que fica abaixo do topo)
    this.massPath(dt);
    this.drawMass(0); this.drawBrickFaces(); this.drawPistonParts(0, dt); this.drawRacerFaces();
    g.restore();
    g.drawImage(L.wall, 0, 0, W, H);
    // topos
    g.save(); this.world(g);
    this.drawLed();
    this.drawMass(1); this.drawBrickTops(); this.drawDoors(); this.drawPistonParts(1);
    this.drawPickups(); this.drawBumpers(); this.drawSpinners();
    this.drawParts(dt, false);
    for (const r of game.racers) if (r.state !== 'alive') this.drawTop(r);
    for (const r of game.racers) if (r.state === 'alive') this.drawTop(r);
    this.drawParts(dt, true);
    if (this.story.win) { this.drawRays(game.racers[this.story.win.i]); this.drawTop(game.racers[this.story.win.i]); } // o vencedor fica por cima do confete
    this.drawStory(dt);
    g.restore();
    g.restore(); // fim da câmera
    { // cor de cinema: uma cópia minúscula (= borrada) por cima em 'soft-light' dá contraste e saturação
      const m = this.small.getContext('2d'); m.imageSmoothingQuality = 'medium'; m.drawImage(this.canvas, 0, 0, 135, 240);
      g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.38; g.drawImage(this.small, 0, 0, W, H); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    g.drawImage(this.vignette, 0, 0);
    if (F && F.w > 0.02) { // holofote: na câmera lenta o resto da tela escurece
      const k = g.createRadialGradient(C.x, C.y, 210, C.x, C.y, 980);
      k.addColorStop(0, 'rgba(6,8,11,0)'); k.addColorStop(0.45, 'rgba(6,8,11,.34)'); k.addColorStop(1, 'rgba(6,8,11,.82)');
      g.globalAlpha = F.w; g.fillStyle = k; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
    }
    this.drawTitle();
    if (this.resultsT != null) { this.resultsT += dt; if (game.phase === 'results' || game.phase === 'done') this.drawResults(); }
  }

  drawAmbient() { // poeira iluminada flutuando no fundo (só fora da maquete)
    const g = this.g, t = this.time, s = this.glow('#ffffff');
    for (let i = 0; i < 34; i++) {
      const a = i * 2.399, r = 5 + (i * 7) % 17, x = ((i * 197 + Math.sin(t * 0.35 + a) * 34) % W + W) % W, y = (((i * 331 - t * (9 + (i % 5) * 5)) % H) + H) % H;
      g.globalAlpha = 0.08 + 0.09 * (0.5 + 0.5 * Math.sin(t * 1.1 + a)); g.drawImage(s, x - r, y - r, 2 * r, 2 * r);
    }
    g.globalAlpha = 1;
  }

  drawFinish(dt) {
    const g = this.g, game = this.game, S = this.story, F = this.finishC;
    if (!F) return;
    const cx = (F.x0 + F.x1) / 2, cy = (F.y0 + F.y1) / 2, w = F.x1 - F.x0, h = F.y1 - F.y0;
    if (S.win) {
      S.win.t += dt; const R = S.win.t * 1000; g.fillStyle = this.colorOf(S.win.i);
      for (const k of game.finishTiles) if (Math.hypot((k.c + 0.5) * TILE - S.win.x, (k.r + 0.5) * TILE - S.win.y) < R) { g.globalAlpha = (k.r + k.c) % 2 ? 0.9 : 0.6; g.fillRect(k.c * TILE, k.r * TILE, TILE, TILE); }
      g.globalAlpha = 1; return;
    }
    let best = Infinity;
    for (const r of game.racers) if (r.state === 'alive') best = Math.min(best, game.distOf(r));
    const near = clamp((26 - best) / 18, 0, 1);
    g.save(); g.beginPath(); for (const k of game.finishTiles) g.rect(k.c * TILE, k.r * TILE, TILE, TILE); g.clip();
    const sw = ((this.time * (0.35 + near * 0.6)) % 1) * (w + h + 160) - 80; // brilho que passa na diagonal
    g.globalAlpha = 0.3 + near * 0.4; g.fillStyle = near > 0 ? '#ffe27a' : '#ffffff';
    g.beginPath(); g.moveTo(F.x0 + sw, F.y0); g.lineTo(F.x0 + sw + 34, F.y0); g.lineTo(F.x0 + sw + 34 - h, F.y1); g.lineTo(F.x0 + sw - h, F.y1); g.fill();
    g.restore();
    const pul = 0.5 + 0.5 * Math.sin(this.time * (3 + near * 9));
    this.drawGlow(GOLD, cx, cy, Math.max(w, h) * (0.85 + near * 0.3), 0.14 + near * (0.3 + 0.3 * pul));
    g.globalAlpha = 0.55 + 0.4 * pul; g.strokeStyle = GOLD; g.lineWidth = 4; g.strokeRect(F.x0 + 2, F.y0 + 2, w - 4, h - 4); g.globalAlpha = 1;
  }

  // luz colorida e sombra de tudo que se move
  drawGround() {
    const g = this.g;
    for (const r of this.game.racers) {
      if (r.state === 'dead') continue;
      const s = r.size;
      this.drawGlow(this.colorOf(r.i), r.x, r.y + 6, s * 1.55, 0.42);
      if (r.knife) this.drawGlow('#ff2a1f', r.x, r.y, s * 2, 0.45 + 0.25 * Math.sin(this.time * 9));
      const k = s / 92 * 160; g.globalAlpha = 0.6; g.drawImage(this.sprShadow, r.x - k / 2 + 8, r.y - k / 2 + HB + 6, k, k); g.globalAlpha = 1;
    }
  }

  drawTrails() {
    const g = this.g;
    for (const r of this.game.racers) {
      let tr = this.trails.get(r.i);
      if (!tr || tr.reset !== r.trailReset) { tr = []; tr.reset = r.trailReset; this.trails.set(r.i, tr); }
      if (r.state === 'alive') { tr.unshift([r.x, r.y, this.time]); while (tr.length > 2 && this.time - tr[tr.length - 1][2] > 0.55) tr.pop(); } else tr.length = Math.max(0, tr.length - 3);
      if (tr.length < 4) continue;
      const col = this.colorOf(r.i);
      for (const [w0, a, c] of [[0.47, 0.85, col], [0.2, 0.6, shade(col, 0.55)]]) { // corpo + miolo claro
        const L = [], R = [], n = tr.length - 1;
        for (let k = 0; k <= n; k++) {
          const q = tr[Math.min(n, k + 1)], p = tr[Math.max(0, k - 1)];
          let dx = p[0] - q[0], dy = p[1] - q[1]; const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
          const w = r.size * w0 * (1 - k / n) ** 0.8; L.push([tr[k][0] - dy * w, tr[k][1] + dx * w]); R.push([tr[k][0] + dy * w, tr[k][1] - dx * w]);
        }
        // três fatias cada vez mais transparentes: some aos poucos mesmo quando o rastro dobra
        const cut = [0, Math.floor(n * 0.4), Math.floor(n * 0.7), n];
        g.fillStyle = c;
        for (let f = 0; f < 3; f++) {
          g.globalAlpha = a * [0.85, 0.55, 0.28][f]; g.beginPath();
          for (let k = cut[f]; k <= cut[f + 1]; k++) (k === cut[f] ? g.moveTo(...L[k]) : g.lineTo(...L[k]));
          for (let k = cut[f + 1]; k >= cut[f]; k--) g.lineTo(...R[k]);
          g.fill();
        }
      }
    }
    g.globalAlpha = 1;
  }

  // ------------------------------------------------------------ massa
  massPath(dt) {
    const F = this.game.flood, L = F.mode === 'path' ? F.disp : F.level, DD = F.ddir, P = new Path2D(), E = new Path2D();
    this.mass = null;
    let any = false;
    for (let i = 0; i < L.length; i++) {
      const lv = Math.min(1, L[i]); if (lv <= 0) continue;
      any = true;
      const x = (i % COLS) * TILE, y = ((i / COLS) | 0) * TILE, k = lv * TILE, d = F.mode === 'path' ? DD[i] : 1;
      if (lv >= 1) { P.rect(x - 0.4, y - 0.4, TILE + 0.8, TILE + 0.8); continue; }
      if (d === 0) P.rect(x - 0.4, y, TILE + 0.8, k); else if (d === 1) P.rect(x - 0.4, y + TILE - k, TILE + 0.8, k); else if (d === 2) P.rect(x, y - 0.4, k, TILE + 0.8); else P.rect(x + TILE - k, y - 0.4, k, TILE + 0.8);
      if (lv <= 0.02) continue;
      const b = 12; // chapa de perigo na frente (como a lâmina de um trator)
      if (d === 0) E.rect(x, y + k - b, TILE, b); else if (d === 1) E.rect(x, y + TILE - k, TILE, b); else if (d === 2) E.rect(x + k - b, y, b, TILE); else E.rect(x + TILE - k, y, b, TILE);
      if ((F.vel ? F.vel[i] > 0.05 : true) && Math.random() < 4.2 * dt) { // poeira por TEMPO de corrida (na câmera lenta não empilha)
        const fx = d === 2 ? x + k : d === 3 ? x + TILE - k : x + Math.random() * TILE, fy = d === 0 ? y + k : d === 1 ? y + TILE - k : y + Math.random() * TILE;
        const vx = d === 2 ? 70 : d === 3 ? -70 : (Math.random() - 0.5) * 40, vy = d === 0 ? 70 : d === 1 ? -70 : (Math.random() - 0.5) * 40;
        this.add({ k: 'puff', x: fx, y: fy, vx, vy, life: 0.6, size: 15 + Math.random() * 12, color: '#7d858e', a: 0.42 });
        if (Math.random() < 0.4) this.add({ k: 'chunk', x: fx, y: fy, z: 8, vx: vx * 1.6, vy: vy * 1.6, vz: 90 + Math.random() * 90, life: 0.7, size: 4 + Math.random() * 5, color: shade(this.theme.water, 0.2), side: shade(this.theme.water, -0.4), rot: 1, vr: 9 });
      }
    }
    if (any) this.mass = { P, E };
  }
  drawMass(top) {
    if (!this.mass) return;
    const g = this.g, { P, E } = this.mass;
    if (!top) {
      g.save(); g.translate(8, HB + 9); g.fillStyle = 'rgba(0,0,0,.2)'; g.fill(P); g.translate(-3, -4); g.fill(P); g.restore();
      g.save(); g.translate(0, HB); g.fillStyle = shade(this.theme.water, -0.62); g.fill(P); g.translate(0, -HB / 2); g.fillStyle = shade(this.theme.water, -0.42); g.fill(P); g.restore();
      return;
    }
    g.fillStyle = this.massPat; g.fill(P);
    this.ripple = this.ripple.filter((w) => this.time - w.t < 0.9);
    if (this.ripple.length) { // a pancada atravessa o concreto: anel claro + anel escuro logo atrás
      g.save(); g.clip(P);
      for (const w of this.ripple) {
        const k = (this.time - w.t) / 0.9, R = U * (0.4 + 4.2 * Math.sqrt(k)), f = w.a * (1 - k);
        for (const [dr, cor, a, lw] of [[0, '#c9d6e4', 0.42, 7], [-9, '#0c0e11', 0.5, 9], [-26, '#c9d6e4', 0.2, 5]]) { if (R + dr < 4) continue; g.globalAlpha = f * a; g.strokeStyle = cor; g.lineWidth = lw * (1 - k * 0.5); g.beginPath(); g.arc(w.x, w.y, R + dr, 0, 7); g.stroke(); }
      }
      g.restore();
    }
    g.fillStyle = this.hazPat ||= this.makeHazard(); g.fill(E);
    g.strokeStyle = INK; g.lineWidth = 0.8; g.stroke(E);
  }

  makeHazard() {
    const c = canvas(28, 28), h = c.getContext('2d'); h.fillStyle = '#16181c'; h.fillRect(0, 0, 28, 28); h.fillStyle = '#ff9d1e';
    for (const o of [-28, 0, 28]) { h.beginPath(); h.moveTo(o, 28); h.lineTo(o + 14, 28); h.lineTo(o + 42, 0); h.lineTo(o + 28, 0); h.fill(); }
    return this.g.createPattern(c, 'repeat');
  }

  // ------------------------------------------------------------ tijolos
  brickCol(cl) { return cl.owner == null ? this.theme.brickDark : this.colorOf(cl.owner); }
  drawBrickFaces() {
    const g = this.g;
    const vivos = this.game.clusters.filter((cl) => cl.hp > 0);
    g.fillStyle = 'rgba(0,0,0,.2)';
    for (const cl of vivos) for (const k of cl.cells) g.fillRect(k.c * TILE + 7, k.r * TILE + HB + 7, TILE, TILE);
    for (const cl of vivos) { const c = this.brickCol(cl); g.fillStyle = shade(c, -0.6); for (const k of cl.cells) g.fillRect(k.c * TILE, k.r * TILE + HB, TILE, TILE); g.fillStyle = shade(c, -0.42); for (const k of cl.cells) g.fillRect(k.c * TILE, k.r * TILE + HB / 2, TILE, TILE); }
  }
  brickSprite(cl) {
    const rs = cl.cells.map((k) => k.r), cs = cl.cells.map((k) => k.c), r0 = Math.min(...rs), c0 = Math.min(...cs), r1 = Math.max(...rs), c1 = Math.max(...cs);
    const col = this.brickCol(cl), z = this.view.z * 2.2, w = (c1 - c0 + 1) * TILE, h = (r1 - r0 + 1) * TILE;
    const key = `${col}|${cl.owner == null}|${cl.cells.map((k) => (k.r - r0) + '.' + (k.c - c0)).join()}`;
    let sp = this.brickCache.get(key);
    if (!sp) {
      const c = canvas(w * z, h * z), g = c.getContext('2d'); g.scale(z, z);
      const cell = new Path2D(); for (const k of cl.cells) cell.rect((k.c - c0) * TILE, (k.r - r0) * TILE, TILE, TILE);
      g.save(); g.clip(cell);
      const dark = colorDist(col, '#000000') < 90, neutro = cl.owner == null;
      g.fillStyle = shade(col, dark || neutro ? -0.35 : -0.46); g.fillRect(0, 0, w, h); // argamassa
      const rh = TILE / 1.5, bwid = TILE; let row = 0; // fiadas de tijolinhos com chanfro
      for (let y = 0; y < h - 1; y += rh, row++) for (let x = row % 2 ? -bwid / 2 : 0; x < w; x += bwid) {
        const x0 = x + 1.3, y0 = y + 1.3, a = bwid - 2.6, b = rh - 2.6, q = g.createLinearGradient(0, y0, 0, y0 + b), v = (((row * 7 + Math.round(x / 7) * 3) % 5) - 2) * 0.025;
        const base = neutro ? shade(col, 0.16 + v) : dark ? shade(col, 0.2 + v) : shade(col, v);
        q.addColorStop(0, neutro || dark ? shade(col, 0.34) : shade(col, 0.27)); q.addColorStop(0.3, base); q.addColorStop(1, shade(col, neutro || dark ? 0 : -0.2));
        g.fillStyle = q; g.beginPath(); g.roundRect(x0, y0, a, b, 2.6); g.fill();
      }
      g.restore();
      sp = c; this.brickCache.set(key, sp);
    }
    return { sp, x: c0 * TILE, y: r0 * TILE, w, h };
  }
  drawBrickTops() {
    const g = this.g, game = this.game;
    for (const cl of game.clusters) {
      if (cl.hp <= 0) continue;
      const b = (cl._sp ||= this.brickSprite(cl)), sh = (cl.shake || 0) * 3;
      const ox = (Math.random() - 0.5) * sh, oy = (Math.random() - 0.5) * sh;
      g.drawImage(b.sp, b.x + ox, b.y + oy, b.w, b.h);
      const same = (r, c) => { const k = game.cell(r, c); return k?.k === 'brick' && k.cluster === cl; };
      g.beginPath();
      for (const k of cl.cells) { const x = k.c * TILE + ox, y = k.r * TILE + oy; if (!same(k.r - 1, k.c)) { g.moveTo(x, y); g.lineTo(x + TILE, y); } if (!same(k.r + 1, k.c)) { g.moveTo(x, y + TILE); g.lineTo(x + TILE, y + TILE); } if (!same(k.r, k.c - 1)) { g.moveTo(x, y); g.lineTo(x, y + TILE); } if (!same(k.r, k.c + 1)) { g.moveTo(x + TILE, y); g.lineTo(x + TILE, y + TILE); } }
      g.strokeStyle = INK; g.lineWidth = 2.6; g.lineCap = 'square'; g.stroke();
      if (cl.hp < cl.maxHp) { // rachado
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2; g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineWidth = 2.4;
        g.beginPath(); g.moveTo(cx - b.w * 0.4, cy - b.h * 0.3); g.lineTo(cx - 4, cy - 3); g.lineTo(cx + 5, cy + 6); g.lineTo(cx + b.w * 0.35, cy + b.h * 0.4); g.moveTo(cx - 4, cy - 3); g.lineTo(cx + b.w * 0.25, cy - b.h * 0.38); g.moveTo(cx + 5, cy + 6); g.lineTo(cx - b.w * 0.25, cy + b.h * 0.4); g.stroke();
      }
    }
    const lk = this.story.lock; // a parede de saída "respira" em dourado: é o alvo
    if (lk && lk.openT == null) {
      g.strokeStyle = GOLD; g.lineWidth = 3.5; g.globalAlpha = 0.45 + 0.45 * Math.sin(this.time * 4); g.beginPath();
      for (const key of lk.keys) { const r = (key / COLS) | 0, c = key % COLS, x = c * TILE, y = r * TILE, inn = (rr, cc) => lk.keys.has(rr * COLS + cc); if (!inn(r - 1, c)) { g.moveTo(x, y); g.lineTo(x + TILE, y); } if (!inn(r + 1, c)) { g.moveTo(x, y + TILE); g.lineTo(x + TILE, y + TILE); } if (!inn(r, c - 1)) { g.moveTo(x, y); g.lineTo(x, y + TILE); } if (!inn(r, c + 1)) { g.moveTo(x + TILE, y); g.lineTo(x + TILE, y + TILE); } }
      g.stroke(); g.globalAlpha = 1;
    }
  }

  // ------------------------------------------------------------ pistões de aço
  drawPistonParts(top, dt) {
    const g = this.g;
    for (const p of this.game.pistons || []) {
      if (!p.rect || p.h < 0.5) continue;
      const [x0, y0, x1, y1] = p.rect, w = x1 - x0, h = y1 - y0, dir = p.dir || 'up', hor = dir === 'left' || dir === 'right';
      if (!top) {
        g.fillStyle = 'rgba(0,0,0,.26)'; g.fillRect(x0 + 8, y0 + HB + 7, w, h);
        g.fillStyle = '#0d0f12'; g.fillRect(x0, y0 + HB, w, h); g.fillStyle = '#1b1f24'; g.fillRect(x0, y0 + HB / 2, w, h);
        const pv = this.pistonPrev.get(p) || { h: p.h, up: false }, up = Math.abs(p.h - pv.h) < 0.01 ? pv.up : p.h > pv.h; // (na câmera lenta há quadros sem passo de física: não é fim de curso)
        // bateu no fim do curso: poeira
        if (pv.up && !up && p.h > TILE) this.puff(dir === 'left' ? x0 : dir === 'right' ? x1 : (x0 + x1) / 2, dir === 'up' ? y0 : dir === 'down' ? y1 : (y0 + y1) / 2, 4, '#aeb4bb', 90, 13, 0.22);
        this.pistonPrev.set(p, { h: p.h, up });
        continue;
      }
      const k = hor ? g.createLinearGradient(0, y0, 0, y1) : g.createLinearGradient(x0, 0, x1, 0); // cilindro polido
      k.addColorStop(0, '#3a4048'); k.addColorStop(0.22, '#8d97a3'); k.addColorStop(0.42, '#565e68'); k.addColorStop(1, '#23272d');
      g.fillStyle = k; g.fillRect(x0, y0, w, h);
      const cap = Math.min(20, hor ? w : h); // cabeça com faixa de perigo
      const [cx, cy, cw, ch] = dir === 'up' ? [x0, y0, w, cap] : dir === 'down' ? [x0, y1 - cap, w, cap] : dir === 'left' ? [x0, y0, cap, h] : [x1 - cap, y0, cap, h];
      g.save(); g.beginPath(); g.rect(cx, cy, cw, ch); g.clip(); g.fillStyle = '#17191d'; g.fillRect(cx, cy, cw, ch);
      g.strokeStyle = '#ff9d1e'; g.lineWidth = 7; g.beginPath(); for (let t = -ch; t < cw + ch; t += 19) { g.moveTo(cx + t, cy + ch + 2); g.lineTo(cx + t + ch + 4, cy - 2); } g.stroke(); g.restore();
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0 + 2, y1 - 2); g.lineTo(x0 + 2, y0 + 2); g.lineTo(x1 - 2, y0 + 2); g.stroke();
      g.strokeStyle = INK; g.lineWidth = 2.6; g.strokeRect(x0, y0, w, h);
    }
  }

  // ------------------------------------------------------------ itens
  drawPickups() {
    const g = this.g, t = this.time;
    for (const p of this.game.pickups) {
      if (p.fly) { // faca arremessada: arco no ar, girando, com a sombra no chão e um alvo onde vai cair
        const f = p.fly, k = clamp((this.game.t - f.t0) / f.dur, 0, 1), x = f.x0 + (p.x - f.x0) * k, y = f.y0 + (p.y - f.y0) * k, z = Math.sin(Math.PI * k) * 120;
        g.strokeStyle = '#19c8e6'; g.lineWidth = 4; g.globalAlpha = 0.35 + 0.5 * k; g.beginPath(); g.arc(p.x, p.y, U * (1.5 - 0.95 * k), 0, 7); g.stroke();
        g.globalAlpha = 0.4; g.drawImage(this.sprShadow, x - 30, y - 14, 60, 48); g.globalAlpha = 1;
        this.drawGlow('#19c8e6', x, y - z, U * 1.2, 0.7);
        for (let i = 3; i >= 0; i--) { const q = Math.max(0, k - i * 0.035); g.globalAlpha = i ? 0.28 - i * 0.06 : 1; drawKnife(g, f.x0 + (p.x - f.x0) * q, f.y0 + (p.y - f.y0) * q - Math.sin(Math.PI * q) * 120, 60 * (1 + 0.35 * Math.sin(Math.PI * q)), Math.PI / 4 + q * 14, 8.5, true); }
        g.globalAlpha = 1;
      }
      if (!p.active) continue;
      const lift = 7 + Math.sin(t * 3.2 + p.x) * 4, col = p.kind === 'grow' ? '#9d7bf5' : p.kind === 'hammer' ? GOLD : p.kind === 'knife' ? '#19c8e6' : '#8e44ff';
      this.drawGlow(col, p.x, p.y + 4, U * (0.95 + 0.12 * Math.sin(t * 4)), 0.6);
      g.save(); g.translate(p.x, p.y); g.rotate(t * 0.7); g.fillStyle = rgba(col, 0.16); // raios girando
      for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); g.beginPath(); g.moveTo(0, 0); g.lineTo(-7, -U * 0.8); g.lineTo(7, -U * 0.8); g.fill(); } g.restore();
      g.globalAlpha = 0.4; g.drawImage(this.sprShadow, p.x - 30, p.y - 14, 60, 48); g.globalAlpha = 1;
      const y = p.y - lift, bob = Math.sin(t * 2.4 + p.x) * 0.16;
      if (p.kind === 'knife') { drawKnife(g, p.x, y, 60, Math.PI / 4 + bob, 8.5, true); }
      else if (p.kind === 'hammer') drawHammer(g, p.x, y, 62, -Math.PI / 4 + bob);
      else {
        const h = U * 0.38, k = g.createLinearGradient(p.x - h, y - h, p.x + h, y + h); k.addColorStop(0, shade(col, 0.45)); k.addColorStop(1, shade(col, -0.2));
        g.fillStyle = shade(col, -0.5); g.beginPath(); g.roundRect(p.x - h, y - h + 9, 2 * h, 2 * h, 6); g.fill();
        g.fillStyle = k; g.beginPath(); g.roundRect(p.x - h, y - h, 2 * h, 2 * h, 6); g.fill(); g.strokeStyle = INK; g.lineWidth = 2.6; g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.lineCap = 'round'; const q = h * 0.42, o = 2 * Math.sin(t * 6); // setas para fora: "cresce"
        g.beginPath(); for (const [sx, sy] of [[-1, -1], [1, 1]]) { const X = p.x + sx * (q + o), Y = y + sy * (q + o); g.moveTo(p.x, y); g.lineTo(X, Y); g.moveTo(X - sx * 8, Y); g.lineTo(X, Y); g.lineTo(X, Y - sy * 8); } g.stroke();
      }
    }
  }

  drawPortals() {
    const g = this.g, t = this.time;
    for (const p of this.game.portals) {
      const R = U * 0.46, s = p.primary ? 1 : -1;
      this.drawGlow('#c22bff', p.x, p.y, U * (1.05 + 0.1 * Math.sin(t * 5)), 0.65);
      const k = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R); k.addColorStop(0, p.primary ? '#0b0014' : '#ffffff'); k.addColorStop(0.45, p.primary ? '#5a0f8f' : '#e29bff'); k.addColorStop(1, '#c22bff');
      g.fillStyle = k; g.beginPath(); g.arc(p.x, p.y, R, 0, 7); g.fill();
      g.lineCap = 'round';
      for (let a = 0; a < 5; a++) { g.strokeStyle = `rgba(255,255,255,${0.75 - a * 0.1})`; g.lineWidth = 3; g.beginPath(); for (let i = 0; i <= 10; i++) { const q = i / 10, th = s * (t * 4 + q * 2.6) + a * 1.2566, r = R * (0.12 + 0.8 * q); g[i ? 'lineTo' : 'moveTo'](p.x + Math.cos(th) * r, p.y + Math.sin(th) * r); } g.stroke(); }
      g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.arc(p.x, p.y, R, 0, 7); g.stroke();
    }
  }

  // ------------------------------------------------------------ quadrados
  pose(r) { // achata na batida
    const q = r.squash > 0.05 ? r.squash * 0.15 : 0, hor = Math.abs(r.vx) > Math.abs(r.vy);
    return [hor ? 1 - q : 1 + q, hor ? 1 + q : 1 - q];
  }
  drawRacerFaces() {
    const g = this.g;
    for (const r of this.game.racers) {
      if (r.state === 'dead') continue;
      const [sx, sy] = this.pose(r), w = r.size * sx, h = r.size * sy, x = r.x - w / 2, y = r.y - h / 2, col = this.colorOf(r.i), R = r.size * 0.13;
      const k = g.createLinearGradient(0, y + h - R, 0, y + h + HB); k.addColorStop(0, shade(col, -0.3)); k.addColorStop(1, shade(col, -0.62));
      g.fillStyle = k; g.beginPath(); g.roundRect(x, y + HB, w, h, R); g.rect(x, y + h / 2, w, HB + h * 0.2); g.fill();
      g.strokeStyle = INK; g.lineWidth = 2.6; g.beginPath(); g.moveTo(x + 1, y + h / 2); g.lineTo(x + 1, y + h + HB - R); g.quadraticCurveTo(x + 1, y + h + HB, x + R, y + h + HB); g.lineTo(x + w - R, y + h + HB); g.quadraticCurveTo(x + w - 1, y + h + HB, x + w - 1, y + h + HB - R); g.lineTo(x + w - 1, y + h / 2); g.stroke();
    }
  }
  drawTop(r) {
    const g = this.g, s = r.size;
    if (r.state === 'dead') { // apaga encolhendo, com o X
      const k = (this.game.raceTime - r.deathT) / 0.7; if (k > 1) return;
      g.save(); g.translate(r.x, r.y); g.globalAlpha = 1 - k * k; const q = 1 - k * 0.35; g.scale(q, q); g.drawImage(this.tops[r.i], -s / 2, -s / 2, s, s);
      g.lineCap = 'round'; for (const [c, lw] of [[INK, 11], ['#ff3b30', 6]]) { g.strokeStyle = c; g.lineWidth = lw; const h = s * 0.34; g.beginPath(); g.moveTo(-h, -h); g.lineTo(h, h); g.moveTo(h, -h); g.lineTo(-h, h); g.stroke(); }
      g.restore(); return;
    }
    const [sx, sy] = this.pose(r);
    const W0 = this.story.win, pop = W0 && W0.i === r.i ? 1 + 0.5 * Math.min(1, W0.t / 0.16) - 0.12 * Math.sin(Math.min(1, W0.t / 0.4) * Math.PI) : 1; // vencedor salta
    g.save(); g.translate(r.x, r.y); g.scale(pop, pop); g.save(); g.scale(sx, sy); g.drawImage(this.tops[r.i], -s / 2, -s / 2, s, s);
    if (r.squash > 0.5) { g.globalAlpha = (r.squash - 0.5) * 0.7; g.fillStyle = '#fff'; g.beginPath(); g.roundRect(-s / 2, -s / 2, s, s, s * 0.13); g.fill(); g.globalAlpha = 1; }
    if (r.knife) { g.strokeStyle = '#ff2a1f'; g.globalAlpha = 0.6 + 0.4 * Math.sin(this.time * 9); g.lineWidth = 4; g.beginPath(); g.roundRect(-s / 2 - 4, -s / 2 - 4, s + 8, s + 8, s * 0.17); g.stroke(); }
    g.restore();
    if (r.knife) drawKnife(g, s / 2 + 8, -4, 44, Math.PI / 4 + Math.sin(this.time * 10) * 0.25, 0, true);
    if (r.hammer) drawHammer(g, s / 2 + 8, -s / 2 - 2, 44, -Math.PI / 4 + Math.sin(this.time * 10) * 0.25);
    g.restore();
  }

  // ------------------------------------------------------------ partículas
  drawParts(dt, over) { // over=false: poeira e luz (atrás dos quadrados); over=true: o resto
    const g = this.g;
    if (over && this.game.phase === 'race') { // brilho de quem tem a chave e do líder
      const lk = this.story.lock, tick = Math.floor(this.time / 0.22) !== Math.floor((this.time - dt) / 0.22);
      const o = lk && lk.openT == null ? this.game.racers[lk.owner] : null;
      const ld = this.game.intensity >= 3 && !this.story.win ? this.game.racers[this.game.story.lead] : null; // reta final: o líder solta estrelas
      if (tick && ld && ld.state === 'alive') this.star(ld.x + (Math.random() - 0.5) * ld.size * 1.4, ld.y + (Math.random() - 0.5) * ld.size * 1.4);
      if (tick && o && o.state === 'alive') this.star(o.x + (Math.random() - 0.2) * o.size, o.y - o.size * (0.3 + Math.random() * 0.5));
    }
    for (const p of this.particles) {
      const back = p.k === 'puff' || p.k === 'flash';
      if (back === over) continue;
      p.life -= dt; if (p.life <= 0) continue;
      const k = p.life / p.max;
      if (p.k === 'puff') { p.vx *= 0.94; p.vy *= 0.94; p.x += p.vx * dt; p.y += p.vy * dt; const r = p.size * (1.7 - k * 0.9); this.drawGlow(p.color, p.x, p.y, r, p.a * k * 1.6 > 1 ? 1 : p.a * k * 1.6); }
      else if (p.k === 'flash') { g.globalCompositeOperation = p.color === GOLD || p.color === '#ffffff' ? 'screen' : 'source-over'; this.drawGlow(p.color, p.x, p.y, p.r * (1.15 - k * 0.3), p.a * k); g.globalCompositeOperation = 'source-over'; } // dourado soma luz (sem sujar o escuro)
      else if (p.k === 'wave') { const q = 1 - k, e = 1 - (1 - q) ** 3, r = p.r0 + (p.r1 - p.r0) * e; g.globalAlpha = k * 0.85; g.strokeStyle = p.color; g.lineWidth = Math.max(0.5, p.lw * k); g.beginPath(); g.roundRect(p.x - r, p.y - r, 2 * r, 2 * r, r * 0.3); g.stroke(); }
      else if (p.k === 'spark') { p.vx *= 0.93; p.vy *= 0.93; p.x += p.vx * dt; p.y += p.vy * dt; g.globalAlpha = Math.min(1, k * 1.6); g.lineCap = 'round'; g.strokeStyle = p.color; g.lineWidth = 3.4; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); g.stroke(); }
      else if (p.k === 'star') { const s = p.size * Math.sin(k * Math.PI); g.globalAlpha = 1; g.save(); g.translate(p.x, p.y - (1 - k) * 12); g.rotate(p.rot); g.fillStyle = p.color; g.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? s * 0.28 : s, a = i * Math.PI / 4; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.fill(); g.restore(); }
      else if (p.k === 'drop') { p.vy += 700 * dt; p.x += p.vx * dt; p.y += p.vy * dt; g.globalAlpha = Math.min(1, k * 2); g.fillStyle = '#4fb8ff'; g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x, p.y, 4.5, 0, 7); g.fill(); g.stroke(); }
      else { // estilhaço/confete: voa, cai, quica e fica no chão
        p.vz -= 900 * dt; p.z += p.vz * dt; if (p.z < 0) { p.z = 0; if (p.vz < -60) p.vz *= -0.38; else p.vz = 0; p.vx *= 0.55; p.vy *= 0.55; p.vr *= 0.5; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        const s = p.size, a = Math.min(1, k * 3);
        if (p.k === 'chunk') g.globalAlpha = a * 0.3; else g.globalAlpha = 0; g.fillStyle = '#000'; if (p.k === 'chunk') g.fillRect(p.x - s / 2 + 3 + p.z * 0.15, p.y - s / 2 + HB * 0.6, s, s * 0.8);
        g.globalAlpha = a; g.save(); g.translate(p.x, p.y - p.z); g.rotate(p.rot);
        if (p.k === 'conf') { g.scale(1, Math.abs(Math.cos(p.rot * 1.7)) * 0.9 + 0.1); g.fillStyle = p.color; g.fillRect(-s / 2, -s / 3, s, s * 0.66); }
        else { g.fillStyle = p.side; g.fillRect(-s / 2, -s / 2 + 2.5, s, s); g.fillStyle = p.color; g.fillRect(-s / 2, -s / 2, s, s); }
        g.restore();
      }
    }
    g.globalAlpha = 1;
    if (over) this.particles = this.particles.filter((p) => p.life > 0);
  }
}
