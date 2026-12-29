// Renderiza uma corrida direto para MP4 (1080x1920, 60fps, áudio AAC) — quadro a quadro,
// sem travadas, independente da velocidade do seu PC.
//
//   npm run render -- --level subida --teams br,ar,fr,pt --best 160 --out videos/corrida.mp4
//
// Opções:
//   --level <id|n>       fase (gaiola, derby, serpente, arena8 ou 1..4)
//   --category cores|selecoes|clubes   categoria (padrão: cores)
//   --teams a,b,c,d      ids dos times (veja src/teams.js) — ou --preset "Grandes do Rio"
//   --count n            quantos competidores (quando não passa --teams)
//   --seed <n>           seed da corrida (mesma seed = mesma corrida)
//   --best <n>           testa n seeds (em paralelo) e escolhe a mais emocionante, a partir de --seed (padrão recomendado: 160)
//   --jobs <n>           quantas janelas desenham ao mesmo tempo (padrão: nº de núcleos)
//   --theme roxo|agua|lava|acido
//   --title "..." --subtitle "..." --handle "@canal" --cta "..."
//   --fps 60             quadros por segundo (30 ou 60)
//   --no-music           sem música de fundo (bom para usar som em alta do TikTok)
//   --kill               a água elimina quem encosta (padrão: a onda só empurra)
//   --out arquivo.mp4    saída (padrão: videos/<fase>-<seed>.mp4)
//   --batch <n>          gera n vídeos com seeds diferentes de uma vez
//   --forcar             aceita corrida com menos de 4 trocas de líder no final (a regra do dono recusa)
//   --no-camera          sem zoom nem câmera lenta nos momentos-chave (padrão: ligados no visual 3d)
//   --visual estadio|3d|flat   estadio (padrão): 3D de verdade num estádio | 3d: maquete | flat: o visual chapado antigo
//   --efeitos / --sem-efeitos (só no flat)   liga/desliga os efeitos visuais discretos (padrão: ligados só nas fases do gerador)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startServer } from './serve.mjs';
import { melhorSeed, simula, aceita, resumo, MIN_VIRADAS_FIM } from './melhor.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch {
  console.error('Playwright não encontrado. Rode:  npm install  &&  npx playwright install chromium');
  process.exit(1);
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    if (k.startsWith('no-')) { o[k.slice(3)] = false; continue; }
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) o[k] = true; else { o[k] = v; i++; }
  }
  return o;
}

const args = parseArgs(process.argv.slice(2));
const fps = Number(args.fps || 60);
const batch = Number(args.batch || 1);

function ffmpeg(argsList, opts = {}) {
  return spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...argsList], { stdio: ['pipe', 'inherit', 'inherit'], ...opts });
}
const waitExit = (p) => new Promise((res, rej) => p.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg saiu com código ' + c)))));

// Várias janelas (um processo de navegador cada) desenham trechos diferentes do MESMO vídeo ao mesmo tempo; o som é feito em
// paralelo por outra. A corrida é determinística e o acaso dos efeitos é semeado por quadro, então as emendas não aparecem.
const server = await startServer(0);
const port = server.address().port;
const browsers = [];
async function openPage() {
  const b = await playwright.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  browsers.push(b);
  const page = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  page.on('pageerror', (e) => console.error('Erro na página:', e.message));
  await page.goto(`http://127.0.0.1:${port}/index.html?render=1`);
  await page.waitForFunction(() => window.__studio);
  return page;
}
const JOBS = Math.max(1, Number(args.jobs) || Math.min(6, os.availableParallelism?.() ?? os.cpus().length));
const [audioPage, ...pages] = await Promise.all(Array.from({ length: JOBS + 1 }, openPage));

// JPEG do canvas é BT.601 cheio; o vídeo HD é lido como BT.709: converte e marca (sem isso as cores dos clubes saíam alteradas)
const COR = ['-vf', 'scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];

async function renderOne(cfg, out) {
  const t0 = Date.now();
  const info = await audioPage.evaluate((c) => window.__studio.setup(c), cfg);
  const { frames: total, stats, planos } = await audioPage.evaluate(() => window.__studio.info());
  console.log(`\n▶ Fase ${info.level} | seed ${info.seed} | times ${info.teams.join(', ')} | ${(total / fps).toFixed(1)}s`);
  if (planos.length) console.log('  câmera: ' + planos.map((p) => `${p.nome} ${p.em}s`).join(' | '));
  out = out || path.join('videos', `${info.level}-${info.seed}.mp4`);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), '.render-'));
  try {
    const wav = path.join(tmp, 'a.wav');
    const audio = audioPage.evaluate(() => window.__studio.audio()).then((b64) => fs.writeFileSync(wav, Buffer.from(b64, 'base64')));
    let done = 0, shown = 0;
    const parts = pages.map((page, w) => (async () => {
      const from = Math.floor((total * w) / pages.length), to = Math.floor((total * (w + 1)) / pages.length);
      const file = path.join(tmp, `v${w}.mp4`);
      if (to <= from) return null;
      await page.evaluate(([c, n]) => window.__studio.setup(c).then(() => window.__studio.seek(n)), [cfg, from]);
      const enc = ffmpeg(['-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', ...COR,
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '8500k', '-bufsize', '17M', '-r', String(fps), file]);
      const fim = waitExit(enc);
      fim.catch(() => {}); enc.stdin.on('error', () => {}); // o erro do ffmpeg aparece no await abaixo
      for (let n = from; n < to; n++) {
        const url = await page.evaluate(() => window.__studio.frame());
        const buf = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
        if (!enc.stdin.write(buf)) await Promise.race([new Promise((r) => enc.stdin.once('drain', r)), fim]);
        if (++done - shown >= fps * 5) { shown = done; process.stdout.write(`\r  quadros: ${done}/${total} (${((Date.now() - t0) / 1000).toFixed(0)}s gastos)`); }
      }
      enc.stdin.end();
      await fim;
      return file;
    })());
    const files = (await Promise.all([...parts, audio])).filter(Boolean);
    const list = path.join(tmp, 'l.txt');
    fs.writeFileSync(list, files.map((f) => `file '${path.basename(f)}'`).join('\n'));
    await waitExit(ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out]));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(`\n  ✔ ${out}  em ${((Date.now() - t0) / 1000).toFixed(0)}s  (vencedor: ${stats.winner ?? 'ninguém'}, ${stats.eliminated} eliminado(s))`);
  return out;
}

const { PRESETS, CATEGORY_DEFAULTS } = await import('../src/teams.js');
const category = args.category || (args.teams ? undefined : 'cores'); // com --teams, a categoria é deduzida dos times
// --crests a,b,c,d (ids de src/escudos.json, na ordem dos índices dos quadrados) ou --crests sorteio (4 aleatórios)
if (args.crests === 'sorteio' || args.crests === true) {
  const lib = JSON.parse(fs.readFileSync(new URL('../src/escudos.json', import.meta.url), 'utf8')).filter((c) => c.sorteio !== false); // só os marcados para sorteio
  const n = args.teams ? String(args.teams).split(',').length : Number(args.count || 4);
  const { pickCrests } = await import('../src/teams.js');
  args.crests = pickCrests(lib, n).map((c) => c.id).join(','); // cores de clube bem diferentes
  console.log('Escudos sorteados:', args.crests);
}
const base = {
  level: args.level || 'gaiola',
  category,
  teams: args.teams ? String(args.teams).split(',') : args.preset ? (PRESETS[category] || {})[args.preset] : CATEGORY_DEFAULTS[category].teams.slice(0, Number(args.count || 4)),
  theme: args.theme, subtitle: args.subtitle, handle: args.handle, cta: args.cta ?? (category ? CATEGORY_DEFAULTS[category].cta : undefined),
  music: args.music !== false,
  floodKills: !!args.kill,
  fps, camera: args.camera, // --no-camera desliga zoom e câmera lenta
  visual: args.visual, // 'estadio' (padrão), '3d' (maquete) ou 'flat' (chapado antigo)
  efeitos: args.efeitos ? true : args['sem-efeitos'] ? false : undefined, // padrão: os da fase (as do gerador vêm com efeitos)
  crests: args.crests ? String(args.crests).split(',') : undefined,
  title: args.crests ? (args.title ?? 'QUAL ESCUDO VENCE?') : (args.title ?? (category ? CATEGORY_DEFAULTS[category].title : undefined)),
};
if (base.teams) base.count = base.teams.length;
for (const k of Object.keys(base)) if (base[k] === undefined) delete base[k];

try {
  for (let b = 0; b < batch; b++) {
    const cfg = { ...base };
    if (args.best) {
      const start = args.seed ? Number(args.seed) + b * 1000 : 1 + Math.floor(Math.random() * 1e5);
      const best = await melhorSeed({ level: cfg.level, count: cfg.count, n: Number(args.best) || 160, start, floodKills: cfg.floodKills });
      if (!best) { console.error(`✖ Fase ${cfg.level}: nenhuma corrida com ${MIN_VIRADAS_FIM}+ trocas de líder no final. Vídeo NÃO gerado; use outra fase ou outra --seed inicial.`); process.exitCode = 3; break; }
      cfg.seed = best.seed;
      console.log(`Melhor corrida: ${resumo(best)}`);
    } else {
      cfg.seed = args.seed ? Number(args.seed) + b : Math.floor(Math.random() * 1e6);
      const st = simula(cfg.level, cfg.count, cfg.seed, cfg.floodKills); // a regra vale também para seed escolhida à mão
      if (!aceita(st) && !args.forcar) { console.error(`✖ Seed ${cfg.seed}: ${st.viradasFim} troca(s) de líder no final (mínimo ${MIN_VIRADAS_FIM}). Vídeo NÃO gerado. Use --best 160, ou --forcar para gerar assim mesmo.`); process.exitCode = 3; break; }
    }
    await renderOne(cfg, batch === 1 ? args.out : undefined);
  }
} finally {
  await Promise.all(browsers.map((b) => b.close()));
  server.close();
}
