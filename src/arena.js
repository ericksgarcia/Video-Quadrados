// Visual "ESTÁDIO" (3D de verdade, WebGL/three.js): a corrida acontece no gramado de um estádio à noite. Usa a mesma simulação,
// o mesmo diretor (zoom/câmera lenta) e o mesmo som; aqui só se desenha. Unidade do mundo: 1 = U (56 px do jogo), y para cima.
//
// Regras do render em paralelo (as mesmas do render3d.js): todo acaso vem de makeRng ou do Math.random semeado por quadro, efeito
// nenhum dura mais que ~2,8 s de corrida, e o que é permanente (tinta no gramado) é pintado também nos quadros pulados (skip).
import * as T from '../vendor/three.min.js';
import { TILE, COLS, ROWS, U } from './game.js';
import { makeRng } from './rng.js';
import { Renderer, W, H, SAFE, shade, colorDist, clamp } from './render.js';

const HW = 0.6;                       // altura das paredes
const HB = 0.66;                      // altura dos tijolos
const HM = 0.74;                      // altura da massa
const GOLD = '#ffc53a';
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const lerp = (a, b, k) => a + (b - a) * k;
const amort = (dt, v) => 1 - Math.exp(-dt * v);
// cor "acesa": a mesma do clube, clara o bastante para brilhar no escuro (o azul-marinho e o preto não brilham)
function vivid(hex, min = 0.5) { const c = new T.Color(hex), h = {}; c.getHSL(h, T.SRGBColorSpace); return c.setHSL(h.h, h.s < 0.12 ? 0 : Math.min(1, h.s * 1.1), h.s < 0.12 && h.l < 0.3 ? 0.82 : Math.max(min, h.l), T.SRGBColorSpace); }
const tex = (c, srgb = true) => { const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; };

export class RendererArena extends Renderer {
  attach(game) {
    this.opts.efeitos = true;
    super.attach(game); // escolhe as cores, chama buildStatic() e setupStory()
  }

  // ============================================================ montagem do cenário (uma vez)
  buildStatic() {
    const game = this.game, rnd = (this.rnd = makeRng(4711));
    let r0 = ROWS, r1 = 0, c0 = COLS, c1 = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (game.grid[r][c].k !== 'wall') { r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
    this.reg = { r0: r0 - 1, r1: r1 + 1, c0: c0 - 1, c1: c1 + 1 };
    this.ox = ((c0 + c1 + 1) / 2) * TILE; this.oy = ((r0 + r1 + 1) / 2) * TILE;
    this.hx = ((c1 - c0 + 1) * TILE) / U / 2 + 0.5; this.hz = ((r1 - r0 + 1) * TILE) / U / 2 + 0.5; // meia largura/altura com a borda
    this.X = (px) => (px - this.ox) / U; this.Z = (py) => (py - this.oy) / U;

    if (!this.gl) {
      this.glc = mk(W, H);
      this.gl = new T.WebGLRenderer({ canvas: this.glc, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      this.gl.setPixelRatio(1); this.gl.setSize(W, H, false);
      this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = T.PCFShadowMap;
    }
    this.scene = new T.Scene(); this.scene.background = new T.Color('#05070d');
    this.cam3 = new T.PerspectiveCamera(24, W / H, 1, 160);
    this.env = this.makeEnv();
    this.viv = game.racers.map((r) => vivid(this.colorOf(r.i)));
    this.led = new T.Color('#5f93ff'); this.fans = game.racers.map(() => 0.25);
    this.st = game.racers.map(() => ({ rx: 0, rz: 0, ry: 0, vx: 0, vz: 0, vy: 0, h: 0, vh: 0, lx: null, ly: null }));
    this.glowTex = this.makeGlowTex();

    this.lights();
    this.floor(rnd); this.walls(); this.finish(); this.bricks(); this.massa(); this.pistoes(); this.stadium(rnd);
    this.cubes(); this.itens(); this.fxInit(); this.fitCamera(); this.postInit();
  }

  makeEnv() { // o que os metais e as pinturas refletem: refletores do estádio e o céu escuro
    const s = new T.Scene(); s.background = new T.Color('#10151f');
    const box = (x, y, z, w, h, d, c, k) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) })); m.position.set(x, y, z); s.add(m); };
    box(-7, 8, -6, 5, 1.5, 1, '#ffffff', 16); box(7, 8, -6, 5, 1.5, 1, '#dbe8ff', 14); box(-8, 7, 7, 4, 1.2, 1, '#ffe9c8', 9); box(8, 6, 7, 4, 1.2, 1, '#ffffff', 7); box(0, 11, 0, 7, 0.4, 3, '#ffffff', 5);
    box(0, -4, 0, 30, 1, 30, '#1f6a2d', 0.8);
    const p = new T.PMREMGenerator(this.gl), rt = p.fromScene(s, 0.03); p.dispose(); return rt.texture;
  }
  makeGlowTex() {
    const c = mk(128, 128), g = c.getContext('2d'), k = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [p, a] of [[0, 1], [0.2, 0.62], [0.45, 0.24], [0.75, 0.05], [1, 0]]) k.addColorStop(p, `rgba(255,255,255,${a})`);
    g.fillStyle = k; g.fillRect(0, 0, 128, 128); return tex(c);
  }

  lights() {
    const L = new T.DirectionalLight('#fff1dc', 2.7), m = Math.max(this.hx, this.hz) + 2;
    L.position.set(-9, 22, -7); L.castShadow = true; L.shadow.mapSize.set(2048, 2048);
    Object.assign(L.shadow.camera, { left: -m, right: m, top: m, bottom: -m, near: 1, far: 50 }); L.shadow.bias = -0.0006; L.shadow.normalBias = 0.02; L.shadow.radius = 2.2;
    this.scene.add(L, new T.HemisphereLight('#a9c4ff', '#28402c', 0.95));
  }

  // ------------------------------------------------------------ gramado: listras do cortador, fios de grama, sombra no pé das paredes
  floor(rnd) {
    const P = 112, w = 2 * this.hx, h = 2 * this.hz, c = mk(w * P, h * P), g = c.getContext('2d'), CW = c.width, CH = c.height;
    g.fillStyle = '#2c7434'; g.fillRect(0, 0, CW, CH);
    for (let i = 0, y = 0; y < CH; i++, y += P * 1.5) { g.fillStyle = i % 2 ? '#378238' : '#28672f'; g.fillRect(0, y, CW, P * 1.5 + 1); } // listras
    for (let i = 0; i < 40; i++) { const x = rnd() * CW, y = rnd() * CH, r = 90 + rnd() * 220, k = g.createRadialGradient(x, y, 0, x, y, r); k.addColorStop(0, rnd() < 0.5 ? 'rgba(190,230,110,.08)' : 'rgba(0,30,10,.13)'); k.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = k; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    g.lineCap = 'round';
    const blades = [['rgba(170,225,110,.20)', 1.5], ['rgba(8,46,16,.26)', 1.7], ['rgba(110,190,80,.22)', 1.4]];
    for (const [col, lw] of blades) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); for (let i = 0; i < 26000; i++) { const x = rnd() * CW, y = rnd() * CH, l = 5 + rnd() * 8; g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 5, y - l); } g.stroke(); }
    // linha branca de cal acompanhando as paredes + oclusão (escurece perto delas)
    const m = mk(CW, CH), q = m.getContext('2d'); q.fillStyle = '#000'; const B = P * TILE / U;
    this.eachCell((r, cc, k) => { if (k.k === 'wall') q.fillRect((cc - this.reg.c0) * B, (r - this.reg.r0) * B, B + 0.5, B + 0.5); });
    for (const [bl, a, dx, dy] of [[34, 0.5, 5, 8], [12, 0.45, 2, 3]]) { g.save(); g.filter = `blur(${bl}px)`; g.globalAlpha = a; g.drawImage(m, dx, dy); g.restore(); }
    const ln = mk(CW, CH), lg = ln.getContext('2d'); lg.strokeStyle = '#f4f8ee'; lg.lineWidth = 6; lg.lineJoin = 'round';
    this.loops ||= this.contours();
    for (const lp of this.loops) { const I = this.inset(lp, -0.13); lg.beginPath(); I.forEach(([x, z], i) => lg[i ? 'lineTo' : 'moveTo']((x + this.hx) * P, (z + this.hz) * P)); lg.closePath(); lg.stroke(); }
    lg.globalCompositeOperation = 'destination-out'; lg.fillStyle = 'rgba(0,0,0,.5)'; for (let i = 0; i < 60000; i++) lg.fillRect(rnd() * CW, rnd() * CH, 2, 3); // cal falhada na grama
    g.globalAlpha = 0.34; g.drawImage(ln, 0, 0); g.globalAlpha = 1;

    // tinta dos clubes no gramado (permanente), numa textura menor misturada no material
    const p2 = 40; this.pt = { P: p2, c: mk(w * p2, h * p2) }; this.pt.g = this.pt.c.getContext('2d'); this.pt.g.lineCap = 'round'; this.pt.t = tex(this.pt.c); this.pt.t.generateMipmaps = false; this.pt.t.minFilter = T.LinearFilter;
    const mat = new T.MeshLambertMaterial({ map: tex(c) });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uPaint = { value: this.pt.t };
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uPaint;')
        .replace('#include <map_fragment>', '#include <map_fragment>\nvec4 pt = texture2D(uPaint, vMapUv); float lumG = dot(diffuseColor.rgb, vec3(.3,.6,.1)); diffuseColor.rgb = mix(diffuseColor.rgb, (pt.rgb / max(pt.a, .001)) * (0.35 + lumG * 3.6), pt.a * .85);');
    };
    const f = new T.Mesh(new T.PlaneGeometry(w, h), mat); f.rotation.x = -Math.PI / 2; f.receiveShadow = true; this.scene.add(f);
  }
  eachCell(fn) { const R = this.reg; for (let r = R.r0; r <= R.r1; r++) for (let c = R.c0; c <= R.c1; c++) fn(r, c, this.game.cell(r, c) || { k: 'wall' }); }

  // contornos das paredes (parede sempre à esquerda do sentido de caminhada), em unidades do mundo
  contours() {
    const R = this.reg, wall = (r, c) => r >= R.r0 && r <= R.r1 && c >= R.c0 && c <= R.c1 && (this.game.cell(r, c)?.k ?? 'wall') === 'wall';
    const next = new Map(), add = (x0, y0, x1, y1) => { const k = x0 + ',' + y0; if (!next.has(k)) next.set(k, []); next.get(k).push([x1, y1]); };
    for (let r = R.r0; r <= R.r1; r++) for (let c = R.c0; c <= R.c1; c++) if (wall(r, c)) {
      if (!wall(r - 1, c)) add(c + 1, r, c, r); if (!wall(r + 1, c)) add(c, r + 1, c + 1, r + 1);
      if (!wall(r, c - 1)) add(c, r, c, r + 1); if (!wall(r, c + 1)) add(c + 1, r + 1, c + 1, r);
    }
    const loops = [];
    for (const [k0, outs] of next) while (outs.length) {
      const [sx, sy] = k0.split(',').map(Number); let p = [sx, sy], n = outs.pop(); const L = [p];
      while (n[0] !== sx || n[1] !== sy) { L.push(n); const o = next.get(n[0] + ',' + n[1]), dx = n[0] - p[0], dy = n[1] - p[1]; let bi = 0; if (o.length > 1) bi = o.findIndex(([x, y]) => (x - n[0]) * dy - (y - n[1]) * dx > 0); p = n; n = o.splice(Math.max(0, bi), 1)[0]; }
      const S = L.filter((q, i) => { const a = L[(i + L.length - 1) % L.length], b = L[(i + 1) % L.length]; return (q[0] - a[0]) * (b[1] - q[1]) !== (q[1] - a[1]) * (b[0] - q[0]); });
      loops.push(S.map(([c, r]) => [this.X(c * TILE), this.Z(r * TILE)]));
    }
    return loops;
  }
  inset(L, o) { // desloca o contorno para dentro da parede (o > 0) ou para o gramado (o < 0)
    const n = L.length;
    return L.map((p, i) => { const a = L[(i + n - 1) % n], b = L[(i + 1) % n], d0 = [Math.sign(p[0] - a[0]), Math.sign(p[1] - a[1])], d1 = [Math.sign(b[0] - p[0]), Math.sign(b[1] - p[1])]; return [p[0] + (d0[1] + d1[1]) * o, p[1] - (d0[0] + d1[0]) * o]; });
  }
  walls() {
    const L = this.loops, area = (l) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
    const inside = (p, l) => { let k = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > p[1] !== l[j][1] > p[1] && p[0] < ((l[j][0] - l[i][0]) * (p[1] - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) k = !k; return k; };
    const path = (l, P) => { const n = l.length, R = 0.1; for (let i = 0; i < n; i++) { const p = l[i], a = l[(i + n - 1) % n], b = l[(i + 1) % n], u = (q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); return [p[0] + ((q[0] - p[0]) / d) * R, p[1] + ((q[1] - p[1]) / d) * R]; }, s = u(a), e = u(b); P[i ? 'lineTo' : 'moveTo'](s[0], -s[1]); P.quadraticCurveTo(p[0], -p[1], e[0], -e[1]); } P.closePath(); return P; };
    const sgn = Math.sign(area(L.reduce((a, b) => (Math.abs(area(a)) > Math.abs(area(b)) ? a : b))));
    const outs = L.filter((l) => Math.sign(area(l)) === sgn).map((l) => ({ l, s: path(l, new T.Shape()) }));
    for (const h of L.filter((l) => Math.sign(area(l)) !== sgn)) { const o = outs.filter((q) => inside([h[0][0] + 0.01, h[0][1] + 0.01], q.l) || inside(h[0], q.l)).sort((a, b) => Math.abs(area(a.l)) - Math.abs(area(b.l)))[0]; if (o) o.s.holes.push(path(h, new T.Path())); }
    const b = 0.07, geo = new T.ExtrudeGeometry(outs.map((o) => o.s), { depth: HW - b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 3 });
    geo.rotateX(-Math.PI / 2);
    const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color: '#1c2438', roughness: 0.38, metalness: 0.35, envMap: this.env, envMapIntensity: 0.5 })); m.castShadow = m.receiveShadow = true; this.scene.add(m);
    // fita de LED por cima das paredes (cor do líder)
    const pos = [], idx = [];
    for (const l of L) { const A = this.inset(l, 0.15), B = this.inset(l, 0.225), n = l.length, o = pos.length / 3; for (let i = 0; i < n; i++) pos.push(A[i][0], HW + 0.012, A[i][1], B[i][0], HW + 0.012, B[i][1]); for (let i = 0; i < n; i++) { const a = o + 2 * i, q = o + 2 * ((i + 1) % n); idx.push(a, q, a + 1, a + 1, q, q + 1); } }
    const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); lg.setIndex(idx);
    this.ledMat = new T.MeshBasicMaterial({ side: T.DoubleSide }); this.scene.add(new T.Mesh(lg, this.ledMat));
  }

  // ------------------------------------------------------------ chegada: xadrez, feixe de luz e a TAÇA
  finish() {
    const ft = this.game.finishTiles; this.fin = null; if (!ft.length) return;
    const cs = ft.map((k) => k.c), rs = ft.map((k) => k.r), x0 = this.X(Math.min(...cs) * TILE), x1 = this.X((Math.max(...cs) + 1) * TILE), z0 = this.Z(Math.min(...rs) * TILE), z1 = this.Z((Math.max(...rs) + 1) * TILE);
    const pg = new T.PlaneGeometry(TILE / U, TILE / U); pg.rotateX(-Math.PI / 2);
    const im = new T.InstancedMesh(pg, new T.MeshStandardMaterial({ roughness: 0.25, metalness: 0.1, envMap: this.env, envMapIntensity: 0.6 }), ft.length), M = new T.Matrix4(); im.receiveShadow = true;
    ft.forEach((k, i) => { im.setMatrixAt(i, M.makeTranslation(this.X((k.c + 0.5) * TILE), 0.02, this.Z((k.r + 0.5) * TILE))); im.setColorAt(i, new T.Color((k.r + k.c) % 2 ? '#aab0bc' : '#14161b')); });
    this.scene.add(im); this.finTiles = im;
    const prof = [[0, 0], [0.34, 0], [0.34, 0.1], [0.27, 0.14], [0.25, 0.22], [0.1, 0.3], [0.075, 0.42], [0.12, 0.5], [0.27, 0.6], [0.37, 0.78], [0.4, 1.0], [0.42, 1.12], [0.39, 1.12], [0.35, 0.95], [0.2, 0.7], [0, 0.64]];
    const gold = (this.goldMat = new T.MeshStandardMaterial({ color: '#ffbf2e', roughness: 0.2, metalness: 1, envMap: this.env, envMapIntensity: 1.5, emissive: '#8a5200', emissiveIntensity: 0.8 }));
    const tr = new T.Group(), body = new T.Mesh(new T.LatheGeometry(prof.map(([x, y]) => new T.Vector2(x, y)), 28), gold); tr.add(body);
    for (const s of [-1, 1]) { const h = new T.Mesh(new T.TorusGeometry(0.2, 0.04, 8, 18, Math.PI * 1.15), gold); h.position.set(s * 0.4, 0.86, 0); h.rotation.z = s > 0 ? -Math.PI * 0.55 : Math.PI * 0.4; tr.add(h); }
    const base = new T.Mesh(new T.CylinderGeometry(0.38, 0.42, 0.18, 24), new T.MeshStandardMaterial({ color: '#15171c', roughness: 0.3, metalness: 0.4, envMap: this.env })); base.position.y = -0.09; tr.add(base);
    tr.traverse((o) => { o.castShadow = true; });
    const S = clamp(Math.max(x1 - x0, z1 - z0) * 0.6, 0.85, 1.4); tr.scale.setScalar(S); this.scene.add(tr);
    this.fin = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: z1 - z0, tr, S };
    this.fin.beam = this.beam(this.fin.x, this.fin.z, 0.62 * Math.min(x1 - x0, z1 - z0), 4.5, GOLD); this.fin.glow = this.sprite(GOLD);
  }
  beam(x, z, r, h, color) { // coluna de luz: cilindro aberto que some para cima
    const g = new T.CylinderGeometry(r * 1.15, r, h, 28, 1, true), a = g.attributes.position, col = []; for (let i = 0; i < a.count; i++) { const k = 1 - (a.getY(i) / h + 0.5); col.push(k, k, k); }
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity: 0.25, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); m.position.set(x, h / 2, z); this.scene.add(m); return m;
  }
  sprite(color, flat = true) { // mancha de luz: deitada no gramado (flat) ou de frente para a câmera
    const mat = { map: this.glowTex, color, transparent: true, blending: T.AdditiveBlending, depthWrite: false };
    if (!flat) { const s = new T.Sprite(new T.SpriteMaterial(mat)); this.scene.add(s); return s; }
    this.flatG ||= new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); const m = new T.Mesh(this.flatG, new T.MeshBasicMaterial(mat)); m.position.y = 0.04; this.scene.add(m); return m;
  }

  // ------------------------------------------------------------ tijolos: blocos na cor do dono com o escudo dele no topo
  crestImg(i) { return this.game.racers[i].team.crest?.img; }
  brickTex(owner) {
    const S = 192, c = mk(S, S), g = c.getContext('2d'), rnd = makeRng(99 + (owner ?? 77));
    if (owner == null) { // pedra
      g.fillStyle = '#a9adb3'; g.fillRect(0, 0, S, S);
      for (let i = 0; i < 1500; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.14)'; const q = 1 + rnd() * 4; g.fillRect(rnd() * S, rnd() * S, q, q); }
      g.strokeStyle = 'rgba(20,22,26,.8)'; g.lineWidth = 4; for (let k = 0; k < 4; k++) { let x = S / 2, y = S / 2, a = k * 1.6 + rnd(); g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 5; j++) { a += (rnd() - 0.5) * 1.1; x += Math.cos(a) * 24; y += Math.sin(a) * 24; g.lineTo(x, y); } g.stroke(); }
    } else {
      const col = this.colorOf(owner), esc = colorDist(col, '#000000') < 90, k = g.createLinearGradient(0, 0, S, S); k.addColorStop(0, shade(col, esc ? 0.3 : 0.2)); k.addColorStop(1, shade(col, esc ? 0.08 : -0.12)); g.fillStyle = k; g.fillRect(0, 0, S, S);
      g.strokeStyle = shade(col, 0.55); g.lineWidth = 7; g.beginPath(); g.roundRect(17, 17, S - 34, S - 34, 18); g.stroke();
      const im = this.crestImg(owner);
      if (im) { g.fillStyle = '#dfe3ea'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.32, 0, 7); g.fill(); const q = (S * 0.5) / Math.max(im.width, im.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, (S - im.width * q) / 2, (S - im.height * q) / 2, im.width * q, im.height * q); }
    }
    return tex(c);
  }
  bricks() {
    const groups = new Map(); this.bk = [];
    for (const cl of this.game.clusters) {
      if (cl.hp <= 0) continue;
      const cs = cl.cells.map((k) => k.c), rs = cl.cells.map((k) => k.r), w = Math.max(...cs) - Math.min(...cs) + 1, h = Math.max(...rs) - Math.min(...rs) + 1;
      const blocos = w === h && w * h === cl.cells.length ? [[(Math.min(...cs) + w / 2) * TILE, (Math.min(...rs) + h / 2) * TILE, w * TILE]] : cl.cells.map((k) => [(k.c + 0.5) * TILE, (k.r + 0.5) * TILE, TILE]);
      const o = cl.owner ?? -1; if (!groups.has(o)) groups.set(o, []); for (const [x, y, s] of blocos) groups.get(o).push({ cl, x: this.X(x), z: this.Z(y), s: s / U });
    }
    for (const [o, list] of groups) {
      const g = new T.InstancedMesh(new T.RoundedBoxGeometry(1, 1, 1, 2, 0.075), new T.MeshStandardMaterial({ map: this.brickTex(o < 0 ? null : o), roughness: o < 0 ? 0.85 : 0.28, metalness: 0.05, envMap: this.env, envMapIntensity: o < 0 ? 0.25 : 0.45, emissive: o < 0 ? '#000000' : this.colorOf(o), emissiveIntensity: 0.08 }), list.length);
      g.castShadow = g.receiveShadow = true; g.frustumCulled = false; this.scene.add(g); this.bk.push({ o, list, g });
    }
  }

  // ------------------------------------------------------------ a massa: triturador de aço com frente de perigo e dentes
  massa() {
    const n = ROWS * COLS, box = new T.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    const mat = new T.MeshStandardMaterial({ color: '#262b34', roughness: 0.42, metalness: 0.7, envMap: this.env, envMapIntensity: 0.35 });
    mat.onBeforeCompile = (s) => { // chapas de aço com frestas acesas, alinhadas ao mundo (não andam com a massa)
      s.uniforms.uT = (this.massT = { value: 0 });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying float vH;').replace('#include <color_vertex>', 'vH = instanceColor.r;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying float vH; uniform float uT;').replace('#include <color_fragment>', '')
        .replace('#include <emissivemap_fragment>', `vec2 q = abs(fract(vW.xz + .5) - .5); float d = min(q.x, q.y); float se = 1. - smoothstep(.02, .045, d);
          float pul = .55 + .45 * sin(uT * 3. + vW.x * .9 + vW.z * 1.3); float topo = step(.7, vW.y + .02); totalEmissiveRadiance += vec3(1.9, .42, .04) * topo * (se * (.1 * pul + 1.5 * vH) + vH * vH * .28);
          vec2 b = abs(fract(vW.xz * 1. ) - .5); float bolt = 1. - smoothstep(.035, .05, length(b - vec2(.33))); diffuseColor.rgb *= mix(1., 1.9, bolt); diffuseColor.rgb *= .85 + .3 * step(.5, fract((floor(vW.x + .5) + floor(vW.z + .5)) * .5));`);
    };
    this.mb = new T.InstancedMesh(box, mat, n); this.mb.setColorAt(0, new T.Color(1, 1, 1)); this.heat = new Float32Array(n); this.mb.castShadow = this.mb.receiveShadow = true; this.mb.frustumCulled = false; this.scene.add(this.mb);
    const c = mk(64, 64), g = c.getContext('2d'); g.fillStyle = '#17181c'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#ffa012'; for (const o of [-64, 0, 64]) { g.beginPath(); g.moveTo(o, 64); g.lineTo(o + 32, 64); g.lineTo(o + 96, 0); g.lineTo(o + 64, 0); g.fill(); }
    this.haz = tex(c); this.haz.wrapS = this.haz.wrapT = T.RepeatWrapping;
    this.mf = new T.InstancedMesh(box, new T.MeshStandardMaterial({ map: this.haz, emissiveMap: this.haz, emissive: '#ff9a20', emissiveIntensity: 0.75, roughness: 0.5 }), 200); this.mf.castShadow = true; this.mf.frustumCulled = false; this.scene.add(this.mf);
    const cone = new T.ConeGeometry(0.13, 0.36, 8); cone.rotateX(Math.PI / 2); // aponta para +z
    this.mt = new T.InstancedMesh(cone, new T.MeshStandardMaterial({ color: '#dfe5ec', roughness: 0.2, metalness: 1, envMap: this.env, envMapIntensity: 1.3 }), 400); this.mt.castShadow = true; this.mt.frustumCulled = false; this.scene.add(this.mt);
  }
  drawMassa(dt) {
    const F = this.game.flood, L = F.mode === 'path' ? F.disp : F.level, D = F.ddir, M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), Y = new T.Vector3(0, 1, 0), t = TILE / U;
    let n = 0, f = 0, k = 0; this.massT && (this.massT.value = this.time);
    for (let i = 0; i < L.length; i++) {
      const lv = Math.min(1, L[i]); if (lv <= 0.01) continue;
      const x = this.X((i % COLS) * TILE), z = this.Z(((i / COLS) | 0) * TILE), d = F.mode === 'path' ? D[i] : 1; let cx = x + t / 2, cz = z + t / 2, w = t, h = t;
      if (lv < 1) { const e = lv * t; if (d === 0) { h = e; cz = z + e / 2; } else if (d === 1) { h = e; cz = z + t - e / 2; } else if (d === 2) { w = e; cx = x + e / 2; } else { w = e; cx = x + t - e / 2; } }
      const H0 = this.heat[i] = lv < 1 ? 1 : (this.heat[i] || 0) * Math.exp(-dt * 1.5); this.mb.setColorAt(n, this._hc ||= new T.Color()); this.mb.instanceColor.setX(n, H0);
      this.mb.setMatrixAt(n++, M.compose(P.set(cx, 0, cz), Q.identity(), S.set(w + 0.002, HM, h + 0.002)));
      if (lv >= 1 || f >= 190) continue;
      const fx = d === 2 ? x + lv * t : d === 3 ? x + t - lv * t : cx, fz = d === 0 ? z + lv * t : d === 1 ? z + t - lv * t : cz, b = 0.13;
      const sx = d === 2 ? 1 : d === 3 ? -1 : 0, sz = d === 0 ? 1 : d === 1 ? -1 : 0;
      this.mf.setMatrixAt(f++, M.compose(P.set(fx - sx * b / 2, 0, fz - sz * b / 2), Q, S.set(sx ? b : t + 0.004, HM + 0.05, sx ? t + 0.004 : b)));
      Q.setFromAxisAngle(Y, Math.atan2(sx, sz)); for (const o of [-0.125, 0.125]) this.mt.setMatrixAt(k++, M.compose(P.set(fx + (sz ? o : 0) - sx * 0.02, 0.4, fz + (sx ? o : 0) - sz * 0.02), Q, S.set(1, 1, 1))); Q.identity();
      if ((F.vel ? F.vel[i] > 0.05 : true) && Math.random() < 5 * dt) { this.poeira(fx, 0.15, fz, sx * 1.1 + (Math.random() - 0.5), sz * 1.1 + (Math.random() - 0.5), '#b9a684', 0.5, 0.5); if (Math.random() < 0.7) this.faisca(fx, 0.35, fz, 3, '#ff9a2a', 3.4); }
    }
    for (const [m, q] of [[this.mb, n], [this.mf, f], [this.mt, k]]) { m.count = q; m.visible = q > 0; m.instanceMatrix.needsUpdate = true; } this.mb.instanceColor.needsUpdate = true;
  }

  pistoes() {
    this.ps = (this.game.pistons || []).map((p) => {
      const g = new T.Group(), steel = new T.MeshStandardMaterial({ color: '#9aa6b5', roughness: 0.22, metalness: 0.95, envMap: this.env, envMapIntensity: 1.2 });
      const b = new T.Mesh(new T.RoundedBoxGeometry(1, 1, 1, 1, 0.04), steel), hz = this.haz.clone(); hz.repeat.set(2, 0.5); hz.needsUpdate = true;
      const h = new T.Mesh(new T.RoundedBoxGeometry(1, 1, 1, 2, 0.05), new T.MeshStandardMaterial({ map: hz, emissiveMap: hz, emissive: '#ff9a20', emissiveIntensity: 0.6, roughness: 0.4 }));
      for (const o of [b, h]) { o.castShadow = o.receiveShadow = true; g.add(o); } this.scene.add(g); return { p, g, b, h };
    });
  }
  drawPistoes() {
    for (const { p, g, b, h } of this.ps) {
      g.visible = !!p.rect && p.h > 0.5; if (!g.visible) continue;
      const [x0, y0, x1, y1] = p.rect, w = (x1 - x0) / U, d = (y1 - y0) / U, cx = this.X((x0 + x1) / 2), cz = this.Z((y0 + y1) / 2), hor = p.dir === 'left' || p.dir === 'right', cap = Math.min(0.32, hor ? w : d), s = p.dir === 'down' || p.dir === 'right' ? 1 : -1;
      b.position.set(cx, HW * 0.44, cz); b.scale.set(hor ? w : w * 0.72, HW * 0.86, hor ? d * 0.72 : d);
      h.position.set(cx + (hor ? s * (w - cap) / 2 : 0), HW * 0.52, cz + (hor ? 0 : s * (d - cap) / 2)); h.scale.set(hor ? cap : w, HW * 1.06, hor ? d : cap);
    }
  }

  // ------------------------------------------------------------ arquibancadas com a torcida dos 4 clubes (escura de propósito: clara, rouba a atenção e cintila quando a câmera anda; confira com tools/hipno/flash.py)
  stadium(rnd) {
    const S = this.scene, hx = this.hx, hz = this.hz, dark = new T.MeshLambertMaterial({ color: '#1d2740' });
    const gr = new T.Mesh(new T.PlaneGeometry(90, 90), new T.MeshLambertMaterial({ color: '#0d1420' })); gr.rotation.x = -Math.PI / 2; gr.position.y = -0.05; gr.receiveShadow = true; S.add(gr);
    const n = this.game.racers.length, seats = [];
    const passo = 0.52, sobe = 0.3, lin = 16;
    for (const lado of [-1, 1]) for (let k = 0; k < lin + (lado > 0 ? 12 : 2); k++) { // fundo (-1) e frente (+1)
      const z = lado * (hz + 0.75 + k * passo), y = 0.15 + k * (lado < 0 ? sobe : sobe * 0.55), larg = hx + 3.5;
      const st = new T.Mesh(new T.BoxGeometry(larg * 2, 0.5, passo), dark); st.position.set(0, y - 0.25, z); st.receiveShadow = true; S.add(st);
      for (let x = -larg + 0.25; x < larg; x += 0.4) { const s = Math.min(n - 1, Math.floor(((x + hx) / (2 * hx)) * n)); if (rnd() < 0.93) seats.push({ x: x + (rnd() - 0.5) * 0.1, y, z: z + (rnd() - 0.5) * 0.12, t: clamp(s, 0, n - 1), lado }); }
    }
    for (const lado of [-1, 1]) for (let k = 0; k < 7; k++) for (let z = -hz; z < hz; z += 0.4) { const x = lado * (hx + 0.6 + k * 0.44), y = 0.15 + k * sobe * 0.6; seats.push({ x: x + (rnd() - 0.5) * 0.1, y, z: z + (rnd() - 0.5) * 0.1, t: clamp(Math.floor(((z + hz) / (2 * hz)) * n), 0, n - 1), lado: lado * 2 }); }
    const parts = [new T.BoxGeometry(0.27, 0.32, 0.17).translate(0, 0.2, 0)]; for (const s of [-1, 1]) parts.push(new T.BoxGeometry(0.075, 0.27, 0.075).translate(0, 0.13, 0).rotateZ(-s * 0.35).translate(s * 0.15, 0.3, 0));
    this.fb = new T.InstancedMesh(T.mergeGeometries(parts), new T.MeshLambertMaterial({ color: '#8c8f9c' }), seats.length); this.fh = new T.InstancedMesh(new T.IcosahedronGeometry(0.105, 1).translate(0, 0.48, 0), new T.MeshLambertMaterial({ color: '#9c98a0' }), seats.length);
    const pele = ['#f0c7a2', '#d9a06f', '#8d5a3a', '#5d3a26', '#e6b38a'], C = new T.Color();
    seats.forEach((s, i) => { s.f = rnd() * 6.28; s.v = 0.75 + rnd() * 0.5; const v = rnd(), base = this.colorOf(s.t); this.fb.setColorAt(i, C.set(v < 0.62 ? base : v < 0.8 ? shade(base, 0.35) : v < 0.88 ? '#aab2c4' : '#2a3142')); this.fh.setColorAt(i, C.set(pele[Math.floor(rnd() * 5)])); });
    for (const m of [this.fb, this.fh]) { m.frustumCulled = false; S.add(m); } this.seats = seats;
    // bandeirões
    this.flags = [];
    this.game.racers.forEach((r) => { for (const lado of [-1, 1]) {
      const c = mk(300, 200), g = c.getContext('2d'), col = this.colorOf(r.i), im = this.crestImg(r.i); g.fillStyle = col; g.fillRect(0, 0, 300, 200); g.fillStyle = shade(col, 0.2); g.fillRect(0, 0, 300, 26); g.fillRect(0, 174, 300, 26);
      if (im) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(150, 100, 74, 0, 7); g.fill(); const q = 118 / Math.max(im.width, im.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, 150 - im.width * q / 2, 100 - im.height * q / 2, im.width * q, im.height * q); }
      const x = -hx + ((r.i + 0.5) / n) * 2 * hx, k = lado < 0 ? 2 : 5, geo = new T.PlaneGeometry(2.1, 1.4, 12, 1), m = new T.Mesh(geo, new T.MeshLambertMaterial({ map: tex(c), side: T.DoubleSide, emissive: '#ffffff', emissiveMap: tex(c), emissiveIntensity: 0.18 }));
      m.position.set(x, lado < 0 ? 2.1 : 2.5, lado * (hz + 0.75 + k * passo)); m.rotation.x = lado < 0 ? -0.55 : -1.0; S.add(m); this.flags.push({ m, geo, i: r.i, f: r.i * 1.7 + lado, y: m.position.y, x });
    } });
  }
  drawTorcida(dt) {
    const S = this.game.story, w = this.story.win, lead = w ? w.i : S?.lead, M = this._m ||= new T.Matrix4(), t = this.time, saiu = !this.story.lock || this.story.lock.openT != null;
    this.fans.forEach((e, i) => { const r = this.game.racers[i], alvo = r.state === 'dead' ? 0.03 : w ? (i === w.i ? 1.5 : 0.06) : saiu && i === lead ? 1 : 0.28; this.fans[i] = lerp(e, alvo, amort(dt, 3.5)); });
    this.seats.forEach((s, i) => { const e = this.fans[s.t], j = Math.abs(Math.sin(t * 5.2 * s.v + s.f)) * 0.3 * e; const sw = Math.sin(t * 2.3 * s.v + s.f) * 0.12; M.makeRotationZ(sw * (0.4 + e)); const g0 = (this._gi ||= { 1: Math.PI, 2: -Math.PI / 2, '-2': Math.PI / 2, '-1': 0 })[s.lado]; if (g0) M.multiply((this._gm ||= {})[s.lado] ||= new T.Matrix4().makeRotationY(g0)); M.scale(this._es ||= new T.Vector3(1.2, 1.2, 1.2)); M.setPosition(s.x, s.y + j, s.z); this.fb.setMatrixAt(i, M); this.fh.setMatrixAt(i, M); });
    this.fb.instanceMatrix.needsUpdate = this.fh.instanceMatrix.needsUpdate = true;
    for (const f of this.flags) { const e = this.fans[f.i], a = f.geo.attributes.position; for (let k = 0; k < a.count; k++) a.setZ(k, Math.sin(a.getX(k) * 3 - t * 7 + f.f) * 0.11 * (a.getX(k) + 1.3)); a.needsUpdate = true; f.geo.computeVertexNormals(); f.m.position.y = f.y + 0.35 * e; f.m.position.x = f.x + Math.sin(t * 2.6 + f.f) * 0.25 * e; f.m.rotation.z = Math.sin(t * 2.6 + f.f) * 0.16 * (0.3 + e); }
    if (Math.random() < (w ? 40 : 9) * dt) { const s = this.seats[Math.floor(Math.random() * this.seats.length)]; this.add3({ k: 'g', x: s.x, y: s.y + 0.6, z: s.z, r: 0.6, c: '#ffffff', life: 0.14, a: 0.9 }); } // flash de celular
  }

  // ------------------------------------------------------------ os quadrados
  cubes() {
    this.cb = this.game.racers.map((r) => {
      const S = 256, c = mk(S, S), g = c.getContext('2d'), col = this.colorOf(r.i), im = this.crestImg(r.i), m = S * 0.115;
      g.fillStyle = col; g.fillRect(0, 0, S, S); g.fillStyle = shade(col, -0.45); g.beginPath(); g.roundRect(m - 5, m - 5, S - 2 * m + 10, S - 2 * m + 10, 28); g.fill();
      g.fillStyle = '#e6e9ef'; g.beginPath(); g.roundRect(m, m, S - 2 * m, S - 2 * m, 24); g.fill();
      if (im) { const q = ((S - 2 * m) * 0.94) / Math.max(im.width, im.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, (S - im.width * q) / 2, (S - im.height * q) / 2, im.width * q, im.height * q); }
      else { g.fillStyle = col; g.fillRect(m, m, S - 2 * m, S - 2 * m); }
      const map = tex(c), mat = new T.MeshStandardMaterial({ map, roughness: 0.22, metalness: 0.05, envMap: this.env, envMapIntensity: 0.45, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.08 });
      const h = new T.Group(), b = new T.Mesh(new T.RoundedBoxGeometry(1, 1, 1, 4, 0.13), mat); b.castShadow = true; b.receiveShadow = true; h.add(b); this.scene.add(h);
      const glow = this.sprite(this.viv[r.i]), n = 44, tg = new T.BufferGeometry(); // rastro: fita deitada no gramado
      tg.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(n * 6), 3)); tg.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(n * 8), 4)); const ix = []; for (let i = 0; i < n - 1; i++) { const a = 2 * i; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } tg.setIndex(ix);
      const tr = new T.Mesh(tg, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide })); tr.frustumCulled = false; this.scene.add(tr);
      return { r, h, b, mat, map, glow, tr, tg, n };
    });
  }
  pinta() { // a tinta do clube fica no gramado por onde ele passa (também nos quadros pulados)
    const { g, P } = this.pt, q = (x, y) => [(this.X(x) + this.hx) * P, (this.Z(y) + this.hz) * P];
    for (const r of this.game.racers) {
      const s = this.st[r.i]; if (r.state !== 'alive') { s.lx = null; continue; }
      const [x, y] = q(r.x, r.y), d = s.lx == null ? 0 : Math.hypot(x - s.lx, y - s.ly);
      if (s.lx != null && d < 0.8) continue; // espera andar um pouco (câmera lenta)
      if (s.lx != null && d < 40) { g.strokeStyle = this.pc?.[r.i] || (this.pc = this.game.racers.map((k) => { const c = vivid(this.colorOf(k.i), 0.42); return `rgba(${Math.round(c.clone().convertLinearToSRGB().r * 255)},${Math.round(c.clone().convertLinearToSRGB().g * 255)},${Math.round(c.clone().convertLinearToSRGB().b * 255)},.26)`; }))[r.i]; g.lineWidth = (r.size / U) * P * 0.8; g.lineCap = 'butt'; g.beginPath(); g.moveTo(s.lx, s.ly); g.lineTo(x, y); g.stroke(); }
      s.lx = x; s.ly = y; this.pt.dirty = true;
    }
  }
  drawCubos(dt) {
    const game = this.game, W0 = this.story.win;
    for (const c of this.cb) {
      const r = c.r, s = this.st[r.i], S = r.size / U; c.h.visible = r.state !== 'dead'; c.glow.visible = c.h.visible;
      // inclina para onde vai e balança na batida (mola amortecida)
      const tx = clamp(r.vy / 1500, -0.16, 0.16), tz = clamp(-r.vx / 1500, -0.16, 0.16), n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
      for (let i = 0; i < n; i++) { s.vx += ((tx - s.rx) * 190 - s.vx * 11) * h; s.rx += s.vx * h; s.vz += ((tz - s.rz) * 190 - s.vz * 11) * h; s.rz += s.vz * h; s.vy += (-s.ry * 170 - s.vy * 9) * h; s.ry += s.vy * h; s.vh -= 26 * h; s.h += s.vh * h; if (s.h < 0) { s.h = 0; s.vh = s.vh < -1 ? -s.vh * 0.3 : 0; } }
      const q = r.squash > 0.05 ? r.squash * 0.17 : 0, hor = Math.abs(r.vx) > Math.abs(r.vy), pop = W0 && W0.i === r.i ? 1 + 0.6 * Math.min(1, W0.t / 0.2) : 1;
      c.h.position.set(this.X(r.x), S / 2 + 0.03 + s.h + (pop - 1) * 0.6, this.Z(r.y)); c.h.rotation.set(s.rx, s.ry + (W0 && W0.i === r.i ? Math.sin(W0.t * 9) * 0.25 : 0), s.rz);
      c.h.scale.set(S * (hor ? 1 - q : 1 + q * 0.6) * pop, S * (1 + q * 0.5) * pop, S * (hor ? 1 + q * 0.6 : 1 - q) * pop);
      c.mat.emissiveIntensity = 0.08 + (r.squash > 0.4 ? (r.squash - 0.4) * 0.7 : 0);
      const pg = r.knife ? 0.75 + 0.25 * Math.sin(this.time * 9) : 0; c.glow.material.color.copy(r.knife ? new T.Color('#ff2a1a') : this.viv[r.i]); c.glow.material.opacity = (0.34 + pg * 0.4) * (W0 ? 0.4 : 1); c.glow.position.set(this.X(r.x), 0.045 + r.i * 0.002, this.Z(r.y)); c.glow.scale.setScalar(S * (3 + pg * 1.2));
      // rastro
      let tr = this.trails.get(r.i); if (!tr || tr.reset !== r.trailReset) { tr = []; tr.reset = r.trailReset; this.trails.set(r.i, tr); }
      if (r.state === 'alive') { tr.unshift([this.X(r.x), this.Z(r.y), this.time]); while (tr.length > 2 && this.time - tr[tr.length - 1][2] > 0.62) tr.pop(); } else tr.length = Math.max(0, tr.length - 3);
      c.tr.visible = tr.length > 3; if (!c.tr.visible) continue;
      const pos = c.tg.attributes.position, col = c.tg.attributes.color, v = this.viv[r.i], m = tr.length - 1;
      for (let i = 0; i < c.n; i++) { const f = (i / (c.n - 1)) * m, a = Math.min(m, Math.floor(f)), b = Math.min(m, a + 1), k = f - a, x = lerp(tr[a][0], tr[b][0], k), z = lerp(tr[a][1], tr[b][1], k), p = tr[Math.max(0, a - 1)], q2 = tr[Math.min(m, b + 1)]; let dx = p[0] - q2[0], dz = p[1] - q2[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L; const e = i / (c.n - 1), w = S * 0.46 * (1 - e) ** 0.6, al = 0.9 * (1 - e) ** 1.4, y = 0.05 + r.i * 0.003; pos.setXYZ(2 * i, x - dz * w, y, z + dx * w); pos.setXYZ(2 * i + 1, x + dz * w, y, z - dx * w); for (const o of [0, 1]) col.setXYZW(2 * i + o, v.r * 1.5, v.g * 1.5, v.b * 1.5, al); }
      pos.needsUpdate = col.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------ itens e símbolos (faca, martelo, lilás, portais, chave, cadeado, coroa)
  itens() {
    const std = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: 0.2, metalness: 0.9, envMap: this.env, envMapIntensity: 1.4, ...o }), S = this.scene;
    const ext = (pts, d, mat) => { const s = new T.Shape(); pts.forEach(([x, y], i) => s[i ? 'lineTo' : 'moveTo'](x, y)); s.closePath(); const g = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 }); g.translate(0, 0, -d / 2); return new T.Mesh(g, mat); };
    this.mkKnife = () => { const g = new T.Group(); g.add(ext([[-0.1, 0], [0.1, 0], [0.12, 0.42], [0.02, 0.72], [-0.1, 0.5]], 0.05, std('#e8f6ff', { emissive: '#19c8e6', emissiveIntensity: 0.5 })), ext([[-0.19, -0.07], [0.19, -0.07], [0.19, 0.02], [-0.19, 0.02]], 0.12, std('#ffc53a')), ext([[-0.075, -0.42], [0.075, -0.42], [0.075, -0.07], [-0.075, -0.07]], 0.1, std('#7a2cc9', { metalness: 0.2, roughness: 0.4 }))); return g; };
    this.mkHammer = () => { const g = new T.Group(); g.add(ext([[-0.05, -0.5], [0.05, -0.5], [0.05, 0.2], [-0.05, 0.2]], 0.09, std('#9a5a2a', { metalness: 0, roughness: 0.6 })), ext([[-0.34, 0.14], [0.34, 0.14], [0.34, 0.46], [-0.34, 0.46]], 0.26, std('#d7dee8'))); return g; };
    const key = new T.Group(); key.add(new T.Mesh(new T.TorusGeometry(0.15, 0.05, 8, 20), this.goldMat ||= std('#ffbf2e'))); const h = ext([[-0.035, -0.55], [0.035, -0.55], [0.035, -0.12], [-0.035, -0.12]], 0.06, this.goldMat), d1 = ext([[0, -0.52], [0.16, -0.52], [0.16, -0.45], [0, -0.45]], 0.06, this.goldMat), d2 = ext([[0, -0.38], [0.12, -0.38], [0.12, -0.32], [0, -0.32]], 0.06, this.goldMat); key.add(h, d1, d2);
    const lock = new T.Group(), sh = new T.Mesh(new T.TorusGeometry(0.24, 0.065, 8, 20, Math.PI), std('#eef3f9')), bd = new T.Mesh(new T.RoundedBoxGeometry(0.78, 0.62, 0.28, 3, 0.09), this.goldMat), hl = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 0.3, 12).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: '#1a1206' })); sh.position.y = 0.32; hl.position.y = 0.03; lock.add(sh, bd, hl); lock.sh = sh;
    const cr = new T.Group(), pts = []; for (let i = 0; i <= 40; i++) { const a = (i / 40) * 5, f = a % 1; pts.push(0.2 + 0.24 * (1 - Math.abs(f - 0.5) * 2)); }
    const cg = new T.CylinderGeometry(0.36, 0.3, 1, 40, 1, true), a = cg.attributes.position; for (let i = 0; i <= 40; i++) { a.setY(i, pts[i]); a.setY(i + 41, 0); } cg.computeVertexNormals(); const cm = this.goldMat.clone(); cm.side = T.DoubleSide; cm.emissiveIntensity = 1.1; cm.emissive.set('#a86400'); const vel = new T.Mesh(new T.SphereGeometry(0.3, 16, 10), new T.MeshStandardMaterial({ color: '#b3122e', roughness: 0.7, emissive: '#5a0010', emissiveIntensity: 0.6 })); vel.scale.y = 0.75; vel.position.y = 0.1; const aro = new T.Mesh(new T.TorusGeometry(0.31, 0.055, 8, 28).rotateX(Math.PI / 2), cm); aro.position.y = 0.04; cr.add(new T.Mesh(cg, cm), vel, aro); // coroa de 5 pontas
    for (let i = 0; i < 5; i++) { const g = new T.Mesh(new T.SphereGeometry(0.055, 10, 8), std(['#ff3b52', '#39c2ff'][i % 2], { emissive: ['#ff3b52', '#39c2ff'][i % 2], emissiveIntensity: 0.9, metalness: 0.1 })), t = ((i + 0.5) / 5) * 6.283; g.position.set(Math.sin(t) * 0.36, 0.48, Math.cos(t) * 0.36); cr.add(g); }
    for (const o of [key, lock, cr]) { o.traverse((m) => { m.castShadow = true; }); o.visible = false; S.add(o); } this.key3 = key; this.lock3 = lock; this.crown3 = cr;
    this.pk = this.game.pickups.map((p) => this.mkPick(p)); this.hold = new Map();
    this.po = this.game.portals.map((p) => { const mat = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, s: { value: p.primary ? 1 : -1 } }, vertexShader: 'varying vec2 v; void main(){ v = uv - .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }', fragmentShader: 'varying vec2 v; uniform float t, s; void main(){ float r = length(v) * 2., a = atan(v.y, v.x); float w = .5 + .5 * sin(a * 3. + s * (r * 9. - t * 6.)); vec3 c = mix(vec3(.25,.02,.6), vec3(2.2,.6,3.), w * (1. - r * .5)); c += vec3(2.) * smoothstep(.3, 0., r); gl_FragColor = vec4(c, smoothstep(1., .85, r)); }' });
      const d = new T.Mesh(new T.PlaneGeometry(1.05, 1.05).rotateX(-Math.PI / 2), mat); d.position.set(this.X(p.x), 0.06, this.Z(p.y)); const ring = new T.Mesh(new T.TorusGeometry(0.52, 0.07, 10, 32).rotateX(Math.PI / 2), std('#c56bff', { emissive: '#a02bff', emissiveIntensity: 1.6 })); ring.position.copy(d.position); S.add(d, ring); return { mat, beam: this.beam(this.X(p.x), this.Z(p.y), 0.5, 2, '#a83bff') }; });
  }
  mkPick(p) {
    const cor = p.kind === 'grow' ? '#b18bff' : p.kind === 'hammer' ? GOLD : '#35d6f5';
    const m = p.kind === 'hammer' ? this.mkHammer() : p.kind === 'grow' ? new T.Mesh(new T.RoundedBoxGeometry(0.62, 0.62, 0.62, 3, 0.1), new T.MeshStandardMaterial({ color: '#a27bff', emissive: '#7a3cff', emissiveIntensity: 0.7, roughness: 0.15, envMap: this.env })) : this.mkKnife();
    m.traverse((o) => { o.castShadow = true; }); this.scene.add(m); return { p, m, cor, beam: this.beam(0, 0, 0.42, 3, cor), glow: this.sprite(cor) };
  }
  drawItens(dt) {
    const t = this.time, S = this.story, game = this.game;
    while (this.pk.length < game.pickups.length) this.pk.push(this.mkPick(game.pickups[this.pk.length]));
    for (const { p, m, beam, glow } of this.pk) {
      const f = p.fly; m.visible = !!(p.active || f); beam.visible = glow.visible = !!p.active; if (!m.visible) continue;
      if (f) { const k = clamp((game.t - f.t0) / f.dur, 0, 1); m.position.set(lerp(this.X(f.x0), this.X(p.x), k), 0.7 + Math.sin(Math.PI * k) * 2.6, lerp(this.Z(f.y0), this.Z(p.y), k)); m.rotation.set(k * 14, 0.4, 0.6); m.scale.setScalar(1.25); if (Math.random() < 40 * dt) this.add3({ k: 'g', x: m.position.x, y: m.position.y, z: m.position.z, r: 0.5, c: '#35d6f5', life: 0.35, a: 0.8 }); continue; }
      const x = this.X(p.x), z = this.Z(p.y); m.position.set(x, 0.62 + Math.sin(t * 3) * 0.08, z); m.rotation.set(-0.75, 0, 0.5 + Math.sin(t * 2) * 0.25); m.scale.setScalar(p.kind === 'grow' ? 1 : 1.15); beam.position.set(x, 1.5, z); beam.material.opacity = 0.3 + 0.1 * Math.sin(t * 4); glow.position.set(x, 0.05, z); glow.scale.setScalar(2.6 + 0.3 * Math.sin(t * 4));
    }
    this.po.forEach((o) => { o.mat.uniforms.t.value = t; o.beam.material.opacity = 0.28 + 0.1 * Math.sin(t * 5); });
    for (const r of game.racers) { // item na mão
      let o = this.hold.get(r.i); const tem = r.state === 'alive' && (r.knife || r.hammer);
      if (tem && !o) { o = r.knife ? this.mkKnife() : this.mkHammer(); o.traverse((q) => { q.castShadow = true; }); this.scene.add(o); this.hold.set(r.i, o); }
      if (!tem && o) { this.scene.remove(o); this.hold.delete(r.i); continue; }
      if (o) { const s = r.size / U; o.position.set(this.X(r.x) + s * 0.62, s * 0.95, this.Z(r.y) - s * 0.15); o.rotation.set(-0.7, 0, -0.55 + Math.sin(t * 10) * 0.28); o.scale.setScalar(1.05); }
    }
    // cadeado na parede de saída + chave em cima do dono
    const lk = S.lock; this.lock3.visible = this.key3.visible = false;
    if (lk && lk.openT == null) {
      this.lock3.visible = true; this.lock3.position.set(this.X(lk.x), 1.15 + Math.sin(t * 2.4) * 0.06, this.Z(lk.y)); this.lock3.rotation.set(-0.45, Math.sin(t * 1.6) * 0.35, 0); this.lock3.scale.setScalar(1.05 + 0.05 * Math.sin(t * 4)); this.lock3.sh.position.y = 0.32; this.lock3.sh.rotation.y = 0;
      const o = game.racers[lk.owner]; if (o.state === 'alive') { this.key3.visible = true; this.key3.position.set(this.X(o.x), o.size / U + 0.85 + Math.sin(t * 4) * 0.07, this.Z(o.y)); this.key3.rotation.set(-0.45, t * 2.2, 0); this.key3.scale.setScalar(1.35); if (Math.random() < 9 * dt) this.brilho(this.key3.position.x, this.key3.position.y, this.key3.position.z, 0.9, '#ffcf55', 0.4, 0.55); if (Math.random() < 5 * dt) this.estrela(this.key3.position.x, this.key3.position.y, this.key3.position.z, 0.5); }
    } else if (lk && lk.openT < 0.9) { lk.openT += dt; const k = lk.openT; this.lock3.visible = true; this.lock3.position.set(this.X(lk.x) + k * 1.2, 1.2 + 5 * k - 9 * k * k, this.Z(lk.y) + k); this.lock3.rotation.set(-0.4 - k * 5, 0, k * 6); this.lock3.sh.position.y = 0.46; this.lock3.sh.rotation.y = 0.9; }
    // coroa no líder
    if (!lk || lk.openT != null) {
      const lead = S.win ? game.racers[S.win.i] : game.racers[game.story.lead]; this.crown3.visible = false;
      if (lead && (lead.state === 'alive' || S.win)) {
        const s = lead.size / U; if (!S.crown || S.crown.i !== lead.i) S.crown = { i: lead.i, x: S.crown?.x ?? this.X(lead.x), z: S.crown?.z ?? this.Z(lead.y), pop: 1 };
        const C = S.crown, k = amort(dt, 15); C.x = lerp(C.x, this.X(lead.x), k); C.z = lerp(C.z, this.Z(lead.y), k); C.pop *= Math.exp(-dt * 5);
        this.crown3.visible = !S.win || !this.fin; this.crown3.position.set(C.x, s + 0.2 + this.st[lead.i].h + C.pop * 0.9, C.z - s * 0.62); this.crown3.rotation.set(-0.28, t * 1.5, 0); this.crown3.scale.setScalar(0.8 * (1 + C.pop * 0.7));
      }
    }
  }
  drawChegada(dt) {
    const F = this.fin, w = this.story.win, t = this.time; if (!F) return; let best = 99; for (const r of this.game.racers) if (r.state === 'alive') best = Math.min(best, this.game.distOf(r)); const near = clamp((26 - best) / 18, 0, 1);
    if (w) { w.t += dt; const r = this.game.racers[w.i], k = clamp(w.t / 0.45, 0, 1), e = 1 - (1 - k) ** 3; F.tr.position.set(lerp(F.x, this.X(r.x), e), lerp(0.35, 2.2, e), lerp(F.z, this.Z(r.y), e) - 1.75 * e); F.tr.rotation.set(-0.3, t * 3, 0); F.tr.scale.setScalar(F.S * (1 + 0.35 * e)); F.beam.material.color.copy(this.viv[w.i]); F.beam.material.opacity = 0.14; F.glow.material.opacity = 0.22; F.glow.scale.setScalar(6 * e + 3); F.glow.material.color.copy(this.viv[w.i]); }
    else { F.tr.position.set(F.x, 0.3 + Math.sin(t * 2) * 0.05, F.z); F.tr.rotation.set(-0.25, t * (0.9 + near * 1.6), 0); F.tr.scale.setScalar(F.S * (1 + near * 0.08 * Math.sin(t * 8))); F.beam.material.opacity = 0.22 + near * 0.25 + 0.05 * Math.sin(t * 3); F.glow.scale.setScalar(Math.max(F.w, F.h) * (1.9 + near * 0.6)); }
    F.glow.position.set(F.x, 0.06, F.z); if (Math.random() < (3 + near * 10) * dt) this.estrela(F.x, 1, F.z, 0.8);
  }

  // ============================================================ partículas: g = brilho, s = faísca, c = pedaço sólido, p = poeira, f = confete, w = onda no chão
  fxInit() {
    this.fx3 = []; const S = this.scene, N = 700;
    const quad = new T.PlaneGeometry(1, 1), add = { transparent: true, depthWrite: false }, col4 = (m) => { m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aA; varying float vA;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvA = aA;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vA;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vA;'); }; return m; };
    const inst = (g, m, n, a = true) => { const i = new T.InstancedMesh(a ? g.clone() : g, m, n); i.frustumCulled = false; i.setColorAt(0, new T.Color()); if (a) { i.aA = new T.InstancedBufferAttribute(new Float32Array(n), 1); i.geometry.setAttribute('aA', i.aA); } i.count = 0; S.add(i); return i; };
    this.iG = inst(quad, col4(new T.MeshBasicMaterial({ ...add, map: this.glowTex, blending: T.AdditiveBlending })), N);
    this.iS = inst(quad, col4(new T.MeshBasicMaterial({ ...add, blending: T.AdditiveBlending, side: T.DoubleSide })), N);
    this.iP = inst(quad, col4(new T.MeshBasicMaterial({ ...add, map: this.glowTex })), N);
    const rc = mk(128, 128), rg = rc.getContext('2d'); rg.strokeStyle = '#fff'; rg.lineWidth = 9; rg.shadowColor = '#fff'; rg.shadowBlur = 12; rg.beginPath(); rg.arc(64, 64, 48, 0, 7); rg.stroke();
    this.iW = inst(quad, col4(new T.MeshBasicMaterial({ ...add, map: tex(rc), blending: T.AdditiveBlending })), 80);
    this.iC = inst(new T.RoundedBoxGeometry(1, 1, 1, 1, 0.12), new T.MeshStandardMaterial({ roughness: 0.4, envMap: this.env, envMapIntensity: 0.6 }), N, false); this.iC.castShadow = true;
    this.iF = inst(quad, new T.MeshLambertMaterial({ side: T.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.12 }), N, false);
  }
  add3(p) { p.max = p.life; this.fx3.push(p); }
  faisca(x, y, z, n, c, v = 5) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = v * (0.4 + Math.random() * 0.8); this.add3({ k: 's', x, y, z, vx: Math.cos(a) * s, vy: 1.5 + Math.random() * v * 0.7, vz: Math.sin(a) * s, c, life: 0.25 + Math.random() * 0.35, r: 0.045 }); } }
  poeira(x, y, z, vx, vz, c, r = 0.5, a = 0.45) { this.add3({ k: 'p', x, y, z, vx, vy: 0.5, vz, c, r, a, life: 0.7 }); }
  cacos(x, y, z, n, c, s = 0.17, v = 4) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, q = v * (0.25 + Math.random()); this.add3({ k: 'c', x: x + (Math.random() - 0.5) * 0.6, y: y * (0.4 + Math.random()), z: z + (Math.random() - 0.5) * 0.6, vx: Math.cos(a) * q, vy: 2.5 + Math.random() * v, vz: Math.sin(a) * q, c, r: s * (0.5 + Math.random()), life: 1 + Math.random() * 0.8, a1: Math.random() * 6, a2: Math.random() * 6, w1: (Math.random() - 0.5) * 22, w2: (Math.random() - 0.5) * 22 }); } }
  onda(x, z, r, c, life = 0.5, a = 1) { this.add3({ k: 'w', x, z, r, c, life, a }); }
  brilho(x, y, z, r, c, life = 0.35, a = 1) { this.add3({ k: 'g', x, y, z, r, c, life, a: a * 0.55 }); } // contido: brilho forte lava o escudo
  estrela(x, y, z, r) { this.add3({ k: 'g', x: x + (Math.random() - 0.5) * r * 2, y: y + (Math.random() - 0.3) * r, z: z + (Math.random() - 0.5) * r * 2, r: 0.28, c: '#ffe08a', life: 0.45, a: 1.3, vy: 0.6 }); }
  drawFx(dt) {
    const Mx = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), P = new T.Vector3(), S = new T.Vector3(), C = new T.Color(), cq = this.cam3.quaternion, flat = new T.Quaternion().setFromEuler(new T.Euler(-Math.PI / 2, 0, 0)), n = { g: 0, s: 0, p: 0, w: 0, c: 0, f: 0 }, I = { g: this.iG, s: this.iS, p: this.iP, w: this.iW, c: this.iC, f: this.iF };
    const dir = new T.Vector3(), up = new T.Vector3(), view = new T.Vector3(), B = new T.Matrix4();
    this.fx3 = this.fx3.filter((p) => (p.life -= dt) > 0);
    for (const p of this.fx3) {
      const k = p.life / p.max, im = I[p.k], i = n[p.k]; if (i >= im.instanceMatrix.count) continue;
      if (p.k === 'g' || p.k === 'p') { p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; p.z += (p.vz || 0) * dt; const r = p.k === 'p' ? p.r * (2.6 - k * 1.5) : p.r * (p.max > 0.4 && p.r < 0.6 ? Math.sin(k * Math.PI) : 0.6 + 0.4 * k) * 2; Mx.compose(P.set(p.x, p.y, p.z), cq, S.set(r, r, r)); im.aA.setX(i, (p.a ?? 1) * k); C.set(p.c); }
      else if (p.k === 'w') { const r = p.r * 2.6 * (1 - k ** 3); Mx.compose(P.set(p.x, 0.07, p.z), flat, S.set(r, r, r)); im.aA.setX(i, p.a * k); C.set(p.c); }
      else if (p.k === 's') { p.vy -= 13 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < 0.03) { p.y = 0.03; p.vy *= -0.4; } const v = Math.hypot(p.vx, p.vy, p.vz); dir.set(p.vx, p.vy, p.vz).multiplyScalar(1 / v); view.copy(this.cam3.position).sub(P.set(p.x, p.y, p.z)).normalize(); up.crossVectors(view, dir).normalize(); view.crossVectors(dir, up); B.makeBasis(dir, up, view); Q.setFromRotationMatrix(B); Mx.compose(P, Q, S.set(Math.min(0.55, v * 0.055), p.r, 1)); im.aA.setX(i, Math.min(1, k * 2)); C.set(p.c).multiplyScalar(2.2); }
      else { // sólidos: caem, quicam e ficam; confete plana
        const f = p.k === 'f'; p.vy -= (f ? 5 : 15) * dt; if (f) { p.vx *= 1 - 1.2 * dt; p.vz *= 1 - 1.2 * dt; p.vy = Math.max(p.vy, -2.2); } p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.r / 2) { p.y = p.r / 2; if (p.vy < -1.4) p.vy *= -0.4; else p.vy = 0; p.vx *= 0.55; p.vz *= 0.55; p.w1 *= 0.5; p.w2 *= 0.5; } p.a1 += p.w1 * dt; p.a2 += p.w2 * dt; const s = p.r * Math.min(1, k * 4); Mx.compose(P.set(p.x, p.y, p.z), Q.setFromEuler(E.set(p.a1, p.a2, p.a1 * 0.5)), S.set(s, f ? s * 0.62 : s, s)); C.set(p.c);
      }
      im.setMatrixAt(i, Mx); im.setColorAt(i, C); n[p.k]++;
    }
    for (const q in I) { const im = I[q]; im.count = n[q]; im.visible = n[q] > 0; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; if (im.aA) im.aA.needsUpdate = true; }
  }

  onEvent(name, p) {
    const X = p.x != null ? this.X(p.x) : 0, Z = p.y != null ? this.Z(p.y) : 0, pedra = '#a3a8b0', cor = (i) => (i == null ? pedra : this.colorOf(i)), viv = (i) => '#' + this.viv[i].getHexString(), mola = (i, k) => { const r = this.game.racers[i], s = this.st[i]; if (!r) return; s.vx += clamp(r.vy / 40, -8, 8) * k; s.vz += clamp(-r.vx / 40, -8, 8) * k; s.vy += (Math.random() - 0.5) * 9 * k; };
    switch (name) {
      case 'brickBreak': {
        const cx = this.X((p.cells.reduce((s, c) => s + c[0], 0) / p.cells.length + 0.5) * TILE), cz = this.Z((p.cells.reduce((s, c) => s + c[1], 0) / p.cells.length + 0.5) * TILE), c = cor(p.owner), v = p.owner == null ? '#ffe9c0' : viv(p.owner);
        this.cacos(cx, 0.5, cz, 15, c, 0.2, 3.6); for (let i = 0; i < 5; i++) this.poeira(cx, 0.3, cz, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, shade(c, 0.45), 0.6, 0.4); this.brilho(cx, 0.6, cz, 1.7, v, 0.32, 0.9); this.onda(cx, cz, 1.3, v, 0.45, 0.8); this.faisca(cx, 0.5, cz, 8, '#fff1cf', 5);
        const lk = this.story.lock; if (lk && lk.openT == null && p.cells.some(([a, r]) => lk.keys.has(r * COLS + a))) { lk.openT = 0; const x = this.X(lk.x), z = this.Z(lk.y); this.brilho(x, 0.8, z, 4, GOLD, 0.7, 0.55); this.onda(x, z, 4, GOLD, 0.7, 0.6); this.onda(x, z, 2.6, GOLD, 0.5, 0.45); this.faisca(x, 0.8, z, 40, '#ffd76a', 8); }
        break; }
      case 'brickHit': this.cacos(X, 0.4, Z, 4, cor(p.owner), 0.1, 2); this.faisca(X, 0.4, Z, 4, '#ffffff', 3); break;
      case 'bounce': { mola(p.i, 0.75); this.st[p.i].vh = Math.max(this.st[p.i].vh, 1.3); const r = this.game.racers[p.i], s = r.size / U / 2, wall = (x, y) => { const k = this.game.cell(Math.floor(y / TILE), Math.floor(x / TILE)); return !k || k.k === 'wall'; }, h = r.size / 2 + 4; for (const [a, b] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) if (wall(p.x + a * h, p.y + b * h)) { this.brilho(X + a * s, 0.35, Z + b * s, 0.75, viv(p.i), 0.22, 0.9); this.faisca(X + a * s, 0.3, Z + b * s, 4, viv(p.i), 3); } break; }
      case 'clack': this.faisca(X, 0.5, Z, 12, '#ffffff', 5); this.brilho(X, 0.6, Z, 0.9, '#ffffff', 0.18, 0.9); this.onda(X, Z, 0.8, '#ffffff', 0.3, 0.5); break;
      case 'pickupSpawn': this.onda(X, Z, 1.6, '#35d6f5', 0.5); this.brilho(X, 0.5, Z, 1.6, '#35d6f5', 0.35); this.faisca(X, 0.4, Z, 12, '#7fe9ff', 5); break;
      case 'massHit': this.faisca(X, 0.4, Z, 7, '#ffa53d', 5); mola(p.i, 1); break;
      case 'stab': this.brilho(X, 0.7, Z, 2.8, '#ff2415', 0.4); this.onda(X, Z, 2, '#ff3b2a', 0.5); this.faisca(X, 0.6, Z, 26, '#ff6a4a', 8); break;
      case 'eliminate': { const c = cor(p.i); this.cacos(X, 0.7, Z, 26, c, 0.2, 5); this.cacos(X, 0.7, Z, 12, '#ffffff', 0.15, 5); for (let i = 0; i < 6; i++) this.poeira(X, 0.4, Z, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, '#8f97a3', 0.8, 0.5); this.onda(X, Z, 2, viv(p.i), 0.55); this.brilho(X, 0.6, Z, 2, viv(p.i), 0.3); break; }
      case 'portal': for (const [x, y] of [[p.x, p.y], [p.x2, p.y2]]) { this.onda(this.X(x), this.Z(y), 1.6, '#c86bff', 0.5); this.brilho(this.X(x), 0.6, this.Z(y), 2, '#b13bff', 0.4); this.faisca(this.X(x), 0.4, this.Z(y), 18, '#dba0ff', 6); } break;
      case 'pickup': { const c = p.kind === 'grow' ? '#b18bff' : p.kind === 'hammer' ? GOLD : '#35d6f5'; this.onda(X, Z, 2, c, 0.55); this.brilho(X, 0.7, Z, 2.2, c, 0.45); this.faisca(X, 0.6, Z, 22, c, 6); this.st[p.i].vh = 4; break; }
      case 'lead': this.onda(X, Z, 2, GOLD, 0.55); this.onda(X, Z, 2.8, viv(p.i), 0.65, 0.9); this.brilho(X, 0.7, Z, 2.2, viv(p.i), 0.45, 0.9); this.faisca(X, 0.8, Z, 16, '#ffd76a', 6); this.st[p.i].vh = 3.4; break;
      case 'finish': { if (this.story.win) break; this.story.win = { i: p.i, x: p.x, y: p.y, t: 0 }; const c = this.colorOf(p.i); this.brilho(X, 0.3, Z, 3, viv(p.i), 0.3, 0.3); this.onda(X, Z, 6, viv(p.i), 0.8, 0.7); this.onda(X, Z, 3.6, GOLD, 0.6, 0.4); this.faisca(X, 0.8, Z - 0.6, 26, '#ffc24a', 11); this.st[p.i].vh = 5;
        for (let i = 0; i < 260; i++) { const a = Math.random() * 6.283, s = 2 + Math.random() * 13; this.add3({ k: 'f', x: X, y: 0.4, z: Z - 0.8, vx: Math.cos(a) * s, vy: 6 + Math.random() * 14, vz: Math.sin(a) * s, c: [c, GOLD, '#ffffff', shade(c, 0.4)][i % 4], r: 0.16 + Math.random() * 0.14, life: 2 + Math.random(), a1: Math.random() * 6, a2: Math.random() * 6, w1: (Math.random() - 0.5) * 18, w2: (Math.random() - 0.5) * 18 }); } break; }
      default: break;
    }
  }

  // ============================================================ câmera
  fitCamera() { // acha a distância e o alvo que põem o mapa inteiro na área segura, com a câmera inclinada
    this.tilt0 = 0.4; const C = this.cam3, S = SAFE; C.setViewOffset(W, H, W / 2 - (S.x0 + S.x1) / 2, H / 2 - (S.y0 + S.y1) / 2, W, H);
    let D = 50, tx = 0, tz = 0; const V = new T.Vector3(), hx = this.hx - 0.12, hz = this.hz - 0.12;
    for (let k = 0; k < 40; k++) {
      this.poe(tx, tz, D, this.tilt0, 0); let a = 9e9, b = -9e9, c = 9e9, d = -9e9;
      for (const x of [-hx, hx]) for (const z of [-hz, hz]) for (const y of [0, HW]) { V.set(x, y, z).project(C); const px = (V.x + 1) * W / 2, py = (1 - V.y) * H / 2; a = Math.min(a, px); b = Math.max(b, px); c = Math.min(c, py); d = Math.max(d, py); }
      const q = Math.max((b - a) / (S.x1 - S.x0), (d - c) / (S.y1 - S.y0)), upx = W / (2 * D * Math.tan((C.fov * Math.PI) / 360) * (W / H)); D *= q; tx += ((a + b) / 2 - (S.x0 + S.x1) / 2) / upx; tz += ((c + d) / 2 - (S.y0 + S.y1) / 2) / upx;
    }
    this.base = { D, tx, tz };
  }
  poe(x, z, D, tilt, yaw, sx = 0, sy = 0) { const C = this.cam3, h = Math.sin(tilt) * D; C.position.set(x + Math.sin(yaw) * h, Math.cos(tilt) * D, z + Math.cos(yaw) * h); C.up.set(0, 1, 0); C.lookAt(x, 0, z); if (sx || sy) { C.rotateY(sx); C.rotateX(sy); } C.updateMatrixWorld(); C.updateProjectionMatrix(); }
  drawCamera() {
    const s = this.shot || { z: 1, x: this.ox, y: this.oy, w: 0, sx: 0, sy: 0 }, B = this.base, k = clamp((s.z - 1) / 1.1, 0, 1), e = k * k * (3 - 2 * k), fx = this.X(s.x), fz = this.Z(s.y), t = this.time;
    const yaw = Math.sin(t * 0.33) * 0.016 + e * 0.2 * (fx < 0 ? -1 : 1) + e * Math.sin(t * 0.8) * 0.04;
    this.poe(B.tx / s.z + fx, B.tz / s.z + fz, B.D / s.z, this.tilt0 + e * 0.32, yaw, (s.sx || 0) * 0.00035, (s.sy || 0) * 0.00035);
    this.foco = new T.Vector3(fx, 0.3, fz).project(this.cam3); this.pw = s.w || 0;
  }

  // ============================================================ pós-produção: brilho (bloom), cor de cinema, vinheta, fachos de refletor
  postInit() {
    const hf = { type: T.HalfFloatType, depthBuffer: false }; this.rt = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, samples: 4 });
    this.b = [[W >> 2, H >> 2], [W >> 3, H >> 3], [W >> 4, H >> 4]].map(([w, h]) => [new T.WebGLRenderTarget(w, h, hf), new T.WebGLRenderTarget(w, h, hf)]);
    const vs = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }', sh = (u, f) => new T.ShaderMaterial({ uniforms: u, vertexShader: vs, fragmentShader: 'varying vec2 v;\n' + f, depthTest: false, depthWrite: false });
    this.mBr = sh({ t: { value: null }, p: { value: new T.Vector2(1 / W, 1 / H) } }, 'uniform sampler2D t; uniform vec2 p; void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) { vec2 o = vec2(i % 2 == 0 ? -1. : 1., i < 2 ? -1. : 1.); c += min(texture2D(t, v + o * p).rgb, vec3(6.)); } c *= .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(.95, 1.9, l), 1.); }');
    this.mBl = sh({ t: { value: null }, d: { value: new T.Vector2() } }, 'uniform sampler2D t; uniform vec2 d; void main(){ vec3 c = texture2D(t, v).rgb * .227; c += (texture2D(t, v + d * 1.385).rgb + texture2D(t, v - d * 1.385).rgb) * .316; c += (texture2D(t, v + d * 3.231).rgb + texture2D(t, v - d * 3.231).rgb) * .0703; gl_FragColor = vec4(c, 1.); }');
    this.mCo = sh({ t: { value: null }, a: { value: null }, b: { value: null }, c: { value: null }, f: { value: new T.Vector2(0.5, 0.5) }, w: { value: 0 }, led: { value: new T.Color() } }, `uniform sampler2D t, a, b, c; uniform vec2 f; uniform float w; uniform vec3 led;
      vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
      float facho(vec2 p, vec2 o, float ang){ vec2 d = p - o; float r = length(d); float g = abs(atan(d.x, -d.y) - ang); return smoothstep(.34, 0., g) * exp(-r * 1.1); }
      void main(){
        vec3 k = texture2D(t, v).rgb; k += texture2D(a, v).rgb * .55 + texture2D(b, v).rgb * .5 + texture2D(c, v).rgb * .45;
        vec2 q = vec2(v.x * .5625, v.y); k += (vec3(.75, .85, 1.) * .5 + led * .5) * .045 * (facho(q, vec2(-.04, 1.06), .55) + facho(q, vec2(.60, 1.06), -.55));
        float vi = smoothstep(1.02, .42, length((v - vec2(.45, .56)) * vec2(.78, .92))); k *= mix(.42, 1., vi);
        float sp = smoothstep(.17, .5, length((v - f) * vec2(.5625, 1.))); k *= 1. - w * .62 * sp;
        k = aces(k * .86); k = pow(k, vec3(1. / 2.2)); float l = dot(k, vec3(.3, .59, .11)); k = mix(vec3(l), k, 1.12); k = mix(k, k * k * (3. - 2. * k), .3);
        gl_FragColor = vec4(k, 1.); }`);
    this.pq = new T.Mesh(new T.PlaneGeometry(2, 2), this.mCo); this.pq.frustumCulled = false; this.ps3 = new T.Scene(); this.ps3.add(this.pq); this.pc3 = new T.Camera();
  }
  pass(mat, target) { this.pq.material = mat; this.gl.setRenderTarget(target); this.gl.render(this.ps3, this.pc3); }
  post() {
    const G = this.gl; G.setRenderTarget(this.rt); G.render(this.scene, this.cam3);
    let src = this.rt.texture; this.mBr.uniforms.t.value = src; this.pass(this.mBr, this.b[0][0]);
    this.b.forEach(([A, B], i) => { const u = this.mBl.uniforms; u.t.value = i ? this.b[i - 1][0].texture : A.texture; if (i) { u.d.value.set(0.5 / A.width, 0.5 / A.height); this.pass(this.mBl, A); u.t.value = A.texture; } for (const e of [1, 2]) { u.t.value = A.texture; u.d.value.set(e / A.width, 0); this.pass(this.mBl, B); u.t.value = B.texture; u.d.value.set(0, e / A.height); this.pass(this.mBl, A); } });
    const u = this.mCo.uniforms; u.t.value = this.rt.texture; u.a.value = this.b[0][0].texture; u.b.value = this.b[1][0].texture; u.c.value = this.b[2][0].texture; u.w.value = this.pw; u.f.value.set(this.foco.x / 2 + 0.5, this.foco.y / 2 + 0.5); u.led.value.copy(this.led);
    this.pass(this.mCo, null);
  }

  // ============================================================ quadro
  skip(dt) { this.time += dt; this.fx3.length = 0; this.pinta(); if (this.story?.lock?.openT != null) this.story.lock.openT += dt; }
  draw(dt) {
    this.time += dt; const game = this.game, S = this.story, t = this.time, saiu = !S.lock || S.lock.openT != null, L = S.win ? S.win.i : saiu ? game.story?.lead : null;
    this.pinta(); if (this.pt.dirty) { this.pt.t.needsUpdate = true; this.pt.dirty = false; }
    this.led.lerp(L == null ? new T.Color('#5f93ff') : this.viv[L], amort(dt, 6)); this.ledMat.color.copy(this.led).multiplyScalar((L == null ? 1.35 : 1.7) + 0.35 * Math.sin(t * 3) + (S.win ? 0.35 * Math.sin(S.win.t * 9) : 0));
    { const c = this.ledMat.color, l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; if (l > 0.42) c.multiplyScalar(0.42 / l); } // LED branco/amarelo claro demais cintilava quando a câmera andava
    const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), V = new T.Vector3();
    for (const { o, list, g } of this.bk) { list.forEach((b, i) => { const v = b.cl.hp > 0, sh = (b.cl.shake || 0) * 0.05, s = v ? b.s * 0.965 : 0; g.setMatrixAt(i, M.compose(P.set(b.x + (Math.random() - 0.5) * sh, v ? HB / 2 : -5, b.z + (Math.random() - 0.5) * sh), Q, V.set(s, v ? HB : 0, s))); }); g.instanceMatrix.needsUpdate = true; if (o >= 0) g.material.emissiveIntensity = S.lock && S.lock.owner === o && !saiu ? 0.22 + 0.16 * Math.sin(t * 4) : 0.08; }
    this.drawCamera(); this.drawMassa(dt); this.drawPistoes(); this.drawCubos(dt); this.drawItens(dt); this.drawChegada(dt); this.drawTorcida(dt); this.drawFx(dt);
    if (this.semTela) return; this.post(); this.g.drawImage(this.glc, 0, 0);
  }
}
