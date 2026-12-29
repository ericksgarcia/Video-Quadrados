// Gera um vídeo NOVO, sorteando fase, ordem das cores nas baias e corrida — sem repetir o
// que já está em historico.json. Também escreve uma legenda pronta para o TikTok.
//
//   npm run novo                          # tudo sorteado
//   npm run novo -- --category clubes     # outra categoria (padrão: cores | selecoes | clubes)
//   npm run novo -- --level serpente      # outra fase (padrão: gaiola, cofre, ponte, escada, pocos ou colunas | derby | serpente | arena8)
//   npm run novo -- --teams verde,azul,vermelho,amarelo
//   npm run novo -- --dry                 # só mostra o que seria gerado
//
// Saída: videos/<data>-<fase>-<seed>.mp4 + .txt (legenda) e uma linha nova em historico.json
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../src/levels.js';
import { melhorSeed, resumo } from './melhor.mjs';
import { TEAMS, CLUBS, COLORS, CATEGORY_DEFAULTS, pickCrests } from '../src/teams.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HIST = path.join(ROOT, 'historico.json');

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const k = argv[i].slice(2), v = argv[i + 1];
  if (v === undefined || v.startsWith('--')) args[k] = true; else { args[k] = v; i++; }
}

const rand = (n) => crypto.randomInt(n);
const pick = (arr) => arr[rand(arr.length)];
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// seleções mais conhecidas (rendem mais comentários)
const SELECOES_POP = ['br', 'ar', 'fr', 'pt', 'es', 'de', 'it', 'en', 'nl', 'be', 'uy', 'co', 'mx', 'us', 'jp', 'hr', 'ma', 'sn', 'kr', 'ch'];
const CLUBES_POP = Object.keys(CLUBS);

// biblioteca de escudos (assets/escudos): cada vídeo sorteia 4, que preenchem os quadrados de cor
const CRESTLIB = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/escudos.json'), 'utf8'));
const hist = fs.existsSync(HIST) ? JSON.parse(fs.readFileSync(HIST, 'utf8')) : [];
// cores: a ordem importa (qual cor fica em qual baia); times: só a combinação
const key = (c) => `${c.level}|${(c.category === 'cores' ? [...c.teams] : [...c.teams].sort()).join(',')}|${(c.crests || []).join(',')}`;
const used = new Set(hist.map(key));

// fase menos usada: conta historico.json + publicados.json (as gen-* são renderizadas sem passar pelo 'novo') e sorteia entre as menos vistas
const PUBL = path.join(ROOT, 'publicados.json');
const usos = {};
for (const h of hist) usos[h.level] = (usos[h.level] || 0) + 1;
if (fs.existsSync(PUBL)) for (const slug of new Set(JSON.parse(fs.readFileSync(PUBL, 'utf8')).map((p) => p.slug))) {
  if (hist.some((h) => h.arquivo?.includes(slug))) continue;
  const id = LEVELS.map((l) => l.id).filter((x) => slug === x || slug.startsWith(x + '-') || slug.endsWith('-' + x)).sort((a, b) => b.length - a.length)[0];
  if (id) usos[id] = (usos[id] || 0) + 1;
}
const fora = new Set(args.level ? [] : hist.slice(-25).map((h) => h.level)); // nunca repete a fase dos últimos 25 vídeos; aqui entram também as descartadas nesta rodada
const descartadas = fora.size;
const menosUsada = (todas) => { const ids = todas.filter((i) => !fora.has(i)); const min = Math.min(...ids.map((i) => usos[i] || 0)); return pick(ids.filter((i) => (usos[i] || 0) === min)); };

// clubes equilibrados: entre 60 sorteios válidos fica o que usa os clubes menos vistos nos últimos 40 vídeos (sem isso, Juventus e Real saíam em quase todos)
// peso: cada aparição nos últimos 40 vídeos conta; nos 3 últimos conta muito mais (o mesmo clube não aparece em vídeos seguidos)
const vistos = {};
hist.slice(-40).reverse().forEach((h, i) => { for (const id of h.crests || []) vistos[id] = (vistos[id] || 0) + (i < 3 ? 14 - i * 4 : i < 12 ? 2 : 0.5); });
function escudosEquilibrados(n) {
  const nota = (ids) => ids.reduce((s, id) => s + (vistos[id] || 0) ** 2, 0) + rand(20);
  return Array.from({ length: 1500 }, () => { const ids = pickCrests(CRESTLIB, n, () => rand(1e9) / 1e9).map((c) => c.id); return { ids, n: nota(ids) }; })
    .reduce((a, b) => (b.n < a.n ? b : a)).ids;
}

function sortear() {
  // padrão: quadrados só de cor (estilo das referências)
  const category = args.category || 'cores';
  // padrão: sorteia SÓ entre as cópias dos vídeos de referência (pedido do usuário; a original 'colunas' fica fora); --level escolhe outra
  const fase = args.level || menosUsada(['gaiola', 'cofre', 'ponte', 'escada', 'pocos', 'pente', 'pilares', 'meandro', 'portais', 'grade', 'trilha', 'corredor', 'salao', 'teto', 'xadrez', 'portoes', 'bolsao', 'escadaria', 'cortina', 'mirante', 'lilas', 'martelo', 'degraus', 'jaula', 'serra', 'lamina', 'cruz', 'bigorna', 'caracol', 'gancho', 'catraca', 'coroa', 'atalho', 'chamine', 'zigue', 'galeria', 'balcao', 'estufa', 'espelho', 'gen-2', 'gen-3', 'gen-13', 'gen-4', 'gen-21', 'gen-22', 'gen-23', 'gen-24', 'gen-25', 'gen-26', 'gen-27', 'gen-28', 'gen-29', 'gen-30', 'gen-31', 'gen-32', 'gen-33', 'gen-34', 'gen-35', 'gen-36', 'gen-37', 'gen-38', 'gen-39', 'gen-40', 'gen-41', 'gen-42', 'gen-43', 'gen-44', 'gen-45', 'gen-46', 'gen-47', 'gen-48', 'gen-49', 'gen-50', 'gen-51', 'gen-52', 'gen-53', 'gen-54', 'gen-55', 'gen-56', 'gen-57']); // sorteia UMA vez (dentro do find sorteava de novo a cada fase e caía quase sempre em LEVELS[0])
  const level = LEVELS.find((l) => l.id === fase) || LEVELS[0];
  const count = Number(args.count) || level.racers || Math.min(level.maxRacers, level.maxRacers >= 8 ? 8 : 4);
  const CORES = count > 4 ? Object.keys(COLORS) : ['vermelho', 'azul', 'amarelo', 'verde'];
  const pool = category === 'cores' ? CORES : category === 'clubes' ? CLUBES_POP : SELECOES_POP;
  const teams = args.teams ? String(args.teams).split(',') : shuffle(pool).slice(0, count);
  const theme = args.theme || 'concreto'; // paleta Concreto (prensa), escolhida pelo usuário
  const crests = args['no-crests'] ? undefined : args.crests ? String(args.crests).split(',') : escudosEquilibrados(teams.length);
  return { category, level: level.id, levelName: level.name, teams, theme, crests };
}

let cfg = sortear();
for (let i = 0; i < 200 && used.has(key(cfg)) && !args.teams; i++) cfg = sortear();
// a corrida é escolhida ANTES do render: se a fase não der 4+ trocas de líder no final (regra do dono), sorteia outra fase
let corrida = null;
while (!args.dry && !corrida) {
  console.log(`Procurando corrida na fase ${cfg.levelName}…`);
  corrida = await melhorSeed({ level: cfg.level, count: cfg.teams.length, n: Number(args.best) || 160, start: 1 + rand(900000), lotes: args.level ? 6 : 2, maxT: args.level ? Infinity : 85 });
  if (corrida) { console.log(`Melhor corrida (${corrida.aceitas} aceitas em ${corrida.testadas}): ${resumo(corrida)}`); break; }
  if (args.level || fora.size - descartadas > 12) { console.error('Nenhuma corrida cumpriu as regras (trocas de líder no final e até 85s). Vídeo NÃO gerado.'); process.exit(3); }
  fora.add(cfg.level); cfg = sortear();
  for (let i = 0; i < 200 && used.has(key(cfg)) && !args.teams; i++) cfg = sortear();
}
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2');
const base = `videos/${stamp}-${cfg.level}`;
const names = cfg.crests ? cfg.crests.map((id) => CRESTLIB.find((c) => c.id === id)?.name || id) : cfg.teams.map((id) => TEAMS[id]?.name || id);

console.log(`Novo vídeo: fase ${cfg.levelName} | ${cfg.category} | ${names.join(', ')} | tema ${cfg.theme}`);
if (args.dry) process.exit(0);

const renderArgs = ['tools/render.mjs', '--level', cfg.level, '--teams', cfg.teams.join(','), '--theme', cfg.theme,
  '--seed', String(corrida.seed), '--out', `${base}.mp4`,
  '--title', cfg.crests ? 'QUAL ESCUDO VENCE?' : CATEGORY_DEFAULTS[cfg.category].title, '--cta', CATEGORY_DEFAULTS[cfg.category].cta];
if (cfg.crests) renderArgs.push('--crests', cfg.crests.join(','));
if (args.handle) renderArgs.push('--handle', args.handle);
if (args.music === false || args['no-music']) renderArgs.push('--no-music');

let out = '';
const child = spawn(process.execPath, renderArgs, { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
child.stdout.on('data', (d) => { out += d; process.stdout.write(d); });
const code = await new Promise((r) => child.on('close', r));
if (code !== 0) { console.error('Falhou ao renderizar.'); process.exit(code); }

const seed = Number((out.match(/seed (\d+) \|/) || [])[1]);
const winner = (out.match(/vencedor: ([^,)]+)/) || [])[1];
const hadKnife = Number((out.match(/(\d+) eliminado/) || [])[1] || 0) > 0; // só a faca elimina

// legenda (sem spoiler do vencedor)
const lista = names.length > 2 ? `${names.slice(0, -1).join(', ')} ou ${names[names.length - 1]}` : names.join(' ou ');
const cores = cfg.category === 'cores' && !cfg.crests;
const escudos = !!cfg.crests; // vídeo com escudos: legenda de futebol (os quadrados levam os escudos sorteados)
const tags = escudos ? ['#futebol', '#championsleague', '#premierleague', '#satisfying', '#corrida', '#oddlysatisfying', '#fyp', '#viral'] : cores ? ['#satisfying', '#corrida', '#cores', '#oddlysatisfying', '#fyp', '#viral']
  : ['#futebol', ...cfg.teams.slice(0, 4).map((id) => '#' + (TEAMS[id]?.name || id).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')),
    cfg.category === 'clubes' ? '#brasileirao' : '#copadomundo', '#satisfying', '#fyp', '#viral'];
const ganchos = escudos ? [
  `${lista}: quem escapa da prisão e chega primeiro? 🧱🏁`,
  `Só um escudo cruza a chegada: ${lista}. Qual é o seu? 👀🏁`,
  `${lista}: todo mundo começa PRESO 🔒 Quem sai primeiro?`,
] : cores ? [
  `Todo mundo começa preso... qual cor escapa primeiro? 🟥🟦🟨🟩`,
  `${lista}: quem foge da água e chega primeiro? 🌊🏁`,
  `Só uma cor vai cruzar a chegada. Qual é a sua? 👀🏁`,
] : [
  `${lista}: quem escapa da correnteza e chega primeiro? 🌊🏁`,
  `Só um vai cruzar a chegada... e não é o seu 😏🏁`,
  `${cfg.category === 'clubes' ? 'Seu time' : 'Sua seleção'} chega ou fica pelo caminho? 🌊👀`,
];
const extra = hadKnife ? ' Cuidado com quem pegar a faca 🔪' : '';
let legenda = `${pick(ganchos)}${extra} Comenta seu palpite ANTES do final! 👇\n\n${tags.join(' ')}\n`;
if (escudos) { // público da Índia (22/11/2026): legenda em Hinglish + hindi + inglês, feita por tools/legenda.py
  const { execFileSync } = await import('node:child_process');
  const L = LEVELS.find((l) => l.id === cfg.level), M = L.map.join(''); // o que a fase tem (a legenda cita só o que existe mesmo)
  const mecanica = [/[1-8]/.test(M) ? '' : 'juntos', hadKnife ? 'faca' : '', /P/.test(M) ? 'portal' : '', /L/.test(M) ? 'lilás' : '', /H/.test(M) ? 'martelo' : '', L.pistons?.length ? 'pistão' : ''].filter(Boolean).join(' ');
  legenda = execFileSync('python3', [path.join(ROOT, 'tools', 'legenda.py'), cfg.crests.join ? cfg.crests.join(',') : String(cfg.crests),
    mecanica], { encoding: 'utf8' });
}
fs.writeFileSync(path.join(ROOT, `${base}.txt`), legenda);

hist.push({ data: new Date().toISOString(), category: cfg.category, level: cfg.level, teams: cfg.teams, crests: cfg.crests, theme: cfg.theme, seed, winner, arquivo: `${base}.mp4` });
fs.writeFileSync(HIST, JSON.stringify(hist, null, 2) + '\n');

console.log(`\n✔ Vídeo: ${base}.mp4\n✔ Legenda: ${base}.txt\n\n${legenda}`);
