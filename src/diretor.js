// "Diretor": assiste à corrida inteira antes (ela é determinística) e planeja, quadro a quadro, a velocidade do tempo e a câmera.
// Por saber o futuro, a câmera começa a chegar ANTES do momento-chave. Não mexe na física: só muda a que instante da corrida
// cada quadro do vídeo corresponde. Devolve também a conversão tempo da corrida -> tempo do vídeo (usada pelo som).
import { SIM_HZ, TILE, COLS, ROWS } from './game.js';

const DT = 1 / SIM_HZ;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
// peso 0..1 de um plano no instante t: sobe em 'in' s, segura, desce em 'out' s
const peso = (s, t) => (t < s.a ? smooth((t - (s.a - s.in)) / s.in) : t > s.b ? 1 - smooth((t - s.b) / s.out) : 1);

export function planeja(game, { fps = 60, camera = true, solta = false } = {}) {
  // ---- 1ª passada: grava a corrida
  const pos = [];
  while (!game.done && game.t < 240) { game.step(DT); pos.push(game.racers.map((r) => [r.x, r.y])); }
  const fim = game.t, ev = game.events, stats = game.stats();
  const at = (i, t) => (pos[clamp(Math.round(t / DT) - 1, 0, pos.length - 1)] || pos[0])[i];

  let r0 = ROWS, r1 = 0, c0 = COLS, c1 = 0;
  const lvl = game.grid;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (lvl[r][c].k !== 'wall') { r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
  const X0 = c0 * TILE, X1 = (c1 + 1) * TILE, Y0 = r0 * TILE, Y1 = (r1 + 1) * TILE, CX = (X0 + X1) / 2, CY = (Y0 + Y1) / 2;

  // ---- planos (tempos da corrida): z = zoom, v = velocidade, foco = função do tempo, p = prioridade
  const planos = [], tremor = [];
  if (camera) {
    const win = ev.find((e) => e.name === 'finish');
    const fT = win ? win.t : Infinity, esc0 = ev.find((e) => e.name === 'escape');
    // abertura: fechado nos quadrados, abre até mostrar o mapa inteiro (antes de 1,2s = capa do post)
    const vz = Math.min(921 / (X1 - X0), 1340 / (Y1 - Y0)), xs = pos[0].map((p) => p[0]), ys = pos[0].map((p) => p[1]); // px de tela por px do mapa
    const zAb = clamp(Math.min(400 / ((Math.max(...xs) - Math.min(...xs)) / 2 + 45), 520 / ((Math.max(...ys) - Math.min(...ys)) / 2 + 45)) / vz, 1.05, 1.8); // cabem os 4
    planos.push({ nome: 'abertura', a: 0, b: 0.12, in: 0.01, out: 0.75, z: zAb, v: 1, p: 1, livre: true, foco: () => [(Math.max(...xs) + Math.min(...xs)) / 2 + (solta ? 25 : 0), (Math.max(...ys) + Math.min(...ys)) / 2 + (solta ? Math.sign(CY - Math.min(...ys)) * 190 : 0)] }); // no estádio, puxa para dentro do mapa
    // saída aberta: o tijolo de cor quebrado que está mais perto de quem escapou, na hora em que ele passou
    const esc = ev.find((e) => e.name === 'escape' && e.p.prisao);
    const longe = (e) => Math.min(...e.p.cells.map(([c, r]) => Math.hypot((c + 0.5) * TILE - esc.p.x, (r + 0.5) * TILE - esc.p.y)));
    const porta = esc && ev.filter((e) => e.name === 'brickBreak' && e.p.owner != null && e.t <= esc.t).sort((m, n) => longe(m) - longe(n))[0];
    if (porta && porta.t > 1.6) { planos.push({ nome: 'saida', a: porta.t - 0.12, b: porta.t + 0.2, in: 0.4, out: 0.55, z: 1.75, v: 0.3, p: 3, foco: () => [porta.p.x, porta.p.y] }); tremor.push([porta.t, 9]); }
    // facadas e esmagados
    let ult = -9, n = 0;
    for (const e of ev) {
      const faca = e.name === 'stab', esm = e.name === 'eliminate' && e.p.crushed;
      if (!faca && !esm) continue;
      tremor.push([e.t, 10]);
      if (e.t - ult < 1.5 || n >= 4 || fT - e.t < 0.9) continue;
      ult = e.t; n++;
      planos.push({ nome: faca ? 'facada' : 'esmagado', a: e.t - 0.1, b: e.t + 0.14, in: 0.32, out: 0.45, z: faca ? 2.05 : 1.7, v: 0.22, p: 4, foco: () => [e.p.x, e.p.y] });
    }
    // ultrapassagens do final: aproxima do novo líder (no máximo uma a cada 2,2s)
    if (win && esc0) {
      const tarde = esc0.t + (fT - esc0.t) * 0.6; let u = -9;
      for (const e of ev) if (e.name === 'lead' && e.t > tarde && e.t - u > 2.2 && fT - e.t > 1.2) { u = e.t; planos.push({ nome: 'virada', a: e.t - 0.05, b: e.t + 0.3, in: 0.35, out: 0.5, z: 1.42, v: 0.5, p: 1, foco: (t) => at(e.p.i, t) }); }
    }
    // pegou item: aproxima seguindo quem pegou
    for (const e of ev) if (e.name === 'pickup') planos.push({ nome: 'item', a: e.t - 0.05, b: e.t + 0.25, in: 0.35, out: 0.5, z: 1.55, v: 0.5, p: 2, foco: (t) => at(e.p.i, t) });
    if (win) {
      // reta final: aproxima de leve, entre o líder e a chegada
      planos.push({ nome: 'reta', a: Math.max(0, fT - 3.2), b: fim, in: 1.4, out: 1, z: 1.22, v: 1, p: 0, foco: (t) => { const q = at(win.p.i, t); return [(q[0] + win.p.x) / 2, (q[1] + win.p.y) / 2]; } });
      // foto da chegada
      planos.push({ nome: 'chegada', a: fT - 0.42, b: fT + 0.1, in: 0.5, out: 0.9, z: solta ? 2.35 : 2.1, v: 0.26, p: 5, foco: (t) => at(win.p.i, Math.min(t, fT)) });
      tremor.push([fT, 12]);
    }
  }
  // planos próximos: em vez de abrir e fechar o zoom várias vezes (cansa e cintila), a câmera segue perto e desliza de um para o outro
  if (solta) {
    for (const p of planos) if (['saida', 'item', 'virada', 'facada', 'esmagado'].includes(p.nome)) { p.in *= 1.5; p.out *= 2; p.z = 1 + (p.z - 1) * (p.nome === 'item' ? 0.5 : p.nome === 'saida' ? 0.8 : 1); } // câmera sem pressa: correr sobre as faixas do gramado cintilava (tools/hipno/flash.py)
    const L = planos.filter((s) => s.nome !== 'abertura' && s.nome !== 'reta').sort((m, n) => m.a - n.a);
    for (let i = 1; i < L.length; i++) {
      const m = L[i - 1], n = L[i], vao = n.a - m.b; if (vao <= 0.2 || vao > 3.2) continue;
      planos.push({ nome: 'ponte', a: m.b, b: n.a, in: 0.3, out: 0.3, z: Math.min(m.z, n.z, 1.4), v: 1, p: 0.5, foco: (t) => { const k = smooth((t - m.b) / vao), f = m.foco(t), g = n.foco(t); return [f[0] + (g[0] - f[0]) * k, f[1] + (g[1] - f[1]) * k]; } });
    }
  }
  const vel = (t) => planos.reduce((m, s) => Math.min(m, 1 + (s.v - 1) * peso(s, t)), 1);

  // ---- 2ª passada: um registro por quadro do vídeo
  const q = [], mapa = [[0, 0]];
  let t = 0, z = null, x, y;
  while (t < fim - 1e-6 && q.length < fps * 260) {
    const v = vel(t); t = Math.min(fim, t + v / fps);
    // alvo da câmera: média dos planos ativos, dominada pelo de maior prioridade
    let zz = 1, X = CX, Y = CY, w = 0;
    for (const s of [...planos].sort((a, b) => a.p - b.p)) {
      const k = peso(s, t); if (k <= 0) continue;
      const f = s.foco(t); X += (f[0] - X) * k; Y += (f[1] - Y) * k; zz += (s.z - zz) * k; if (s.v < 0.45) w = Math.max(w, s.nome === 'chegada' ? k * (1 - smooth((t - s.b + 0.1) / 0.12)) : k); // o holofote abre na festa
    }
    // não mostra vazio demais fora do mapa
    const hw = (X1 - X0) / 2 / zz, hh = (Y1 - Y0) / 2 / zz, F = 0.72;
    const solto = solta || planos.some((s) => s.livre && peso(s, t) > 0); // 'solta': no estádio há torcida fora do mapa, pode centralizar
    if (!solto) X = clamp(X, Math.min(CX, X0 + hw * F), Math.max(CX, X1 - hw * F));
    if (!solto) Y = clamp(Y, Math.min(CY, Y0 + hh * F), Math.max(CY, Y1 - hh * F));
    if (z == null) { z = zz; x = X; y = Y; }
    const k = 1 - Math.exp(-(solta ? 5 : 11) / fps); z += (zz - z) * k; x += (X - x) * k; y += (Y - y) * k;
    if (Math.abs(z - 1) < 0.002) { z = 1; x = CX; y = CY; }
    // impacto na tela: vibração curtinha, no tempo do vídeo
    let sx = 0, sy = 0;
    for (const [tt, A] of tremor) { const d = (t - tt) / Math.max(v, 0.3); if (d >= 0 && d < 0.45) { const a = A * Math.exp(-d * 9); sx += a * Math.sin(d * 85); sy += a * Math.cos(d * 71); } }
    q.push({ t, v, z, x, y, w, sx, sy });
    mapa.push([t, q.length / fps]);
  }
  // tempo da corrida -> tempo do vídeo
  const toOut = (g) => {
    let a = 0, b = mapa.length - 1;
    if (g >= mapa[b][0]) return mapa[b][1];
    while (b - a > 1) { const m = (a + b) >> 1; if (mapa[m][0] <= g) a = m; else b = m; }
    const [t0, o0] = mapa[a], [t1, o1] = mapa[b];
    return o0 + (o1 - o0) * ((g - t0) / Math.max(1e-9, t1 - t0));
  };
  const events = ev.map((e) => ({ ...e, t: toOut(e.t) }));
  for (const s of planos) if (s.v < 0.45) events.push({ t: toOut(s.a - s.in * 0.7), name: 'slowmo', p: { dur: toOut(s.b + s.out * 0.5) - toOut(s.a - s.in * 0.7), final: s.nome === 'chegada' } });
  events.sort((a, b) => a.t - b.t);
  return { frames: q, events, stats, duration: q.length / fps, planos: planos.filter((s) => s.nome !== 'ponte').map((s) => ({ nome: s.nome, em: +toOut(s.a).toFixed(1) })).sort((a, b) => a.em - b.em) };
}
