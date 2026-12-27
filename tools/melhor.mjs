// Procura a corrida mais emocionante entre n seeds, em paralelo (um processo por núcleo), sem navegador.
//   import { melhorSeed } from './melhor.mjs'
//   node tools/melhor.mjs <fase> [n] [seed inicial]      # mostra as 5 melhores aceitas
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Game, SIM_HZ, dramaScore } from '../src/game.js';
import { getLevel } from '../src/levels.js';

const FILE = fileURLToPath(import.meta.url);

export function simula(levelId, count, seed, floodKills = false) {
  const level = getLevel(levelId);
  const teams = Array.from({ length: count }, (_, i) => ({ id: String(i), name: String(i), color: '#f00' }));
  const g = new Game({ level, teams, seed, floodKills });
  while (!g.done && g.t < 220) g.step(1 / SIM_HZ);
  const st = g.stats();
  st.winnerIndex = g.winner ? g.winner.i : null;
  st.score = dramaScore(st, count);
  return st;
}

// devolve todas as corridas, da melhor para a pior
export async function ranqueia({ level, count = 4, n = 160, start = 1, floodKills = false }) {
  const k = Math.max(1, Math.min(os.availableParallelism?.() ?? os.cpus().length, 8, n));
  const partes = await Promise.all(Array.from({ length: k }, (_, w) => new Promise((ok, erro) => {
    const seeds = []; for (let s = start + w; s < start + n; s += k) seeds.push(s);
    const wk = new Worker(FILE, { workerData: { level, count, seeds, floodKills } });
    wk.once('message', ok); wk.once('error', erro);
  })));
  return partes.flat().sort((a, b) => b.score - a.score || a.seed - b.seed);
}

// REGRA DO DONO (27/12/2026): só vale corrida com vencedor e pelo menos 4 trocas de líder no final (os últimos 40% depois da fuga).
export const MIN_VIRADAS_FIM = 4;
export const aceita = (s) => s.winner != null && s.viradasFim >= MIN_VIRADAS_FIM;
// procura em lotes de n; para no 1º lote que tiver corrida aceita e devolve a melhor. Depois de 'lotes' sem achar: null
export async function melhorSeed({ n = 160, start = 1, lotes = 6, maxT = Infinity, ...o }) { // maxT = duração máxima da corrida (s)
  for (let l = 0; l < lotes; l++) {
    const ok = (await ranqueia({ ...o, n, start: start + l * n })).filter((s) => aceita(s) && s.raceTime <= maxT);
    if (ok.length) return { ...ok[0], aceitas: ok.length, testadas: n * (l + 1) };
    console.log(`  ${n * (l + 1)} corridas testadas e nenhuma com ${MIN_VIRADAS_FIM}+ trocas de líder no final…`);
  }
  return null;
}

export const resumo = (s) => `seed ${s.seed} | nota ${s.score.toFixed(1)} | ${s.raceTime.toFixed(0)}s | fuga aos ${s.escapeT.toFixed(0)}s | ${s.viradas} trocas de líder (${s.viradasFim} no fim)`
  + ` | vencedor liderou ${(s.winnerShare * 100).toFixed(0)}% | maior pausa ${s.calm.toFixed(0)}s | ${s.eliminated} eliminado(s), ${s.crushed} esmagado(s)`;

if (!isMainThread && workerData?.seeds) {
  parentPort.postMessage(workerData.seeds.map((s) => simula(workerData.level, workerData.count, s, workerData.floodKills)));
} else if (process.argv[1] === FILE) {
  const [level = 'gaiola', n = 160, start = 1] = process.argv.slice(2);
  const L = getLevel(level);
  const r = await ranqueia({ level, count: L.racers ?? Math.min(4, L.maxRacers), n: Number(n), start: Number(start) });
  const ok = r.filter(aceita);
  console.log(`${ok.length} de ${r.length} corridas aceitas (${MIN_VIRADAS_FIM}+ trocas de líder no final)`);
  for (const s of ok.slice(0, 5)) console.log(resumo(s));
}
