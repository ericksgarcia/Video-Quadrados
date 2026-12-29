# Corrida dos Quadrados — instruções para o Claude

Projeto do canal de TikTok do usuário: vídeos verticais (1080x1920, 60fps, ~60s) de corrida de
quadrados **só de cor** (vermelho, azul, amarelo, verde...), no estilo flat dos vídeos de
referência que o usuário mandou. Bandeiras/escudos ainda existem como opção (`--category`). Fale sempre em **português do Brasil**.

## ▶ "Faça o próximo vídeo" (procedimento COMPLETO e automático)

Quando o usuário escrever algo como **"faça o próximo vídeo"**, "próximo", "gera o próximo da pendente",
"pega um da fila": siga **todos** os passos abaixo, em ordem, **sem pedir confirmação** (ele já autorizou
tudo, inclusive excluir o vídeo da fila e publicar no branch padrão). Fale em português do Brasil. Uma
janela por vez (duas ao mesmo tempo pegariam o mesmo vídeo).

**0. Preparo.** `git fetch origin`. Vídeo da vez = `ls pendente/*.mp4 | sort | head -1`. Se `pendente/`
não tiver nenhum `.mp4`: avise e faça o fluxo "vídeo novo" (`npm run novo`, mais abaixo). Confirme as
ferramentas: `ffmpeg -version`, `node -e "require('playwright')"`
(se faltar Playwright: `npm install && npx playwright install chromium`).

**1. Ver o vídeo.** Copie o `.mp4` para uma pasta nova do scratchpad e extraia quadros com `ffmpeg` (primeiro quadro,
contact sheet `fps=1/3 ... tile`); **olhe** (Read mostra imagens) para ler o mapa, a ordem da quebra dos tijolos, o
caminho da massa, os pistões e a posição inicial. Veja também os prints parecidos em `referencias/` e as fases já
feitas em `src/levels.js`. (Não há mais analisador automático.)

**2. Criar a fase** (copie a estrutura de uma parecida):
- função nova em `tools/levelgen.py` (helper `unitmap(U, code, R0, C0)`; `R0=(48-2·alturaU)/2`,
  `C0=(36-2·larguraU)/2`) e o mapa gerado vira `map:` em `src/levels.js` (rode o `levelgen` e cole, ou
  gere com Python como nas fases anteriores);
- **donos dos tijolos**: tijolo de cor = dígito `'1'..'8'` = (índice do quadrado da MESMA cor)+1; os
  quadrados são numerados na ordem das células `S` do mapa **varrendo linha por linha (cima→baixo,
  esquerda→direita)**; `--teams` no render segue essa ordem dos índices (ex.: amarelo, azul, verde, vermelho
  da esquerda para a direita → `--teams amarelo,azul,verde,vermelho`). Tijolo escuro = `B`, chegada = `F`;
- `massTrack` seguindo o mapa de chegada da massa (um trecho por faixa, com velocidade em blocos/s);
  `pistons` com os números do relatório; `racerSize` = tamanho(unid)×56; `racerSpeed` = vel(unid/s)×56;
  `zoom` ≈ 0,9×1080 / (largura do mapa em px do jogo); `homing:0, steer:0, snap:0` nas cópias;
- **REGRA DE JUSTIÇA (obrigatória)**: rode `node tools/justica.mjs <id>`. O quadrado que nasce MAIS LONGE da saída tem de ser o
  dono da parede que libera todos (a parede de cor entre a prisão e o resto do caminho). Se o script sugerir `ownerPerm: [...]`,
  coloque na fase (o mapa continua igual ao vídeo; o motor troca os donos na leitura) e confira se `flood.stage2After` (que é o
  dígito-1 ORIGINAL do mapa) ainda aponta para a parede certa — em geral a massa só deve varrer a prisão depois que a SAÍDA abre;
- registre o id em `tools/novo.mjs` (listas `pick([...])`) e documente a fase aqui (seção Regras);
- **elementos que o motor ainda NÃO tem** (martelo, portais, quadrado lilás, bloco verde na chegada…):
  se aparecerem no vídeo, aproxime com o que existe (ou implemente no motor se for simples) e **diga
  claramente ao usuário o que foi aproximado**.

**3. Validar.** `npm test` e `npm run fisica` (e o histograma de esmagados se houver); prints com o
script Playwright (`?render=1`, veja `tools/render.mjs`/`src/main.js`: `__studio.setup/frame`) e compare
com `an/inicio.png` e `an/folha.png`: mapa, ordem de quebra, massa, pistões. Ajuste até ficar igual.

**4. Renderizar** (em segundo plano, ~2–4 min): `node tools/render.mjs --level <id> --teams <cores na ordem
dos índices> --crests sorteio --theme concreto --best 160 --seed <n> --out videos/<id>-concreto.mp4`. Confira com um contact
sheet (`ffmpeg ... fps=1/5 ... tile`) e o final (sem placar, ~0,5s após o 1º chegar).

**5. Entregar.** `SendUserFile` do `.mp4` + legenda de TikTok pronta (sem revelar o vencedor) e um resumo
curto do que foi copiado/aproximado.

**5b. AGENDAR (obrigatório, pedido do usuário em 09/11: "quero que sempre agende depois de fazer").** Todo vídeo pronto
(da fila OU do `npm run novo`) é agendado na hora, sem perguntar: `python3 publicar.py videos/<arquivo>.mp4 --legenda
videos/<arquivo>.txt` (próximo horário livre). Vários vídeos = um por horário, na ordem em que foram feitos. Só pergunte se
for para postar AGORA (`--agora`) ou reenviar um post com erro. Depois do agendamento, commit de `publicados.json`.

**6. Fechar (obrigatório, não esqueça).**
- print do início em `referencias/NN-nome.png` se ainda não existir (os 58 primeiros já existem; o nome traz
  os 8 primeiros caracteres do arquivo de vídeo) e linha da tabela de `referencias/LEIA-ME.md` →
  `feito (<id da fase>)`;
- **excluir o vídeo da fila**: `git rm pendente/<arquivo>.mp4`;
- atualizar este `CLAUDE.md` (regras da fase nova), `README.md` se preciso;
- `git add -A && git commit` (mensagem em português, com as linhas de atribuição pedidas no sistema);
- **publicar**: `git push -u origin <branch da sessão>` **e** `git push origin HEAD:claude/affectionate-albattani-ox3ava`
  (esse é o **branch padrão** do repositório — é de onde as janelas novas partem; o usuário autorizou
  publicar nele). Se for rejeitado (não é fast-forward): `git pull --rebase origin
  claude/affectionate-albattani-ox3ava` e repita.

## Referência rápida: config de uma fase (`src/levels.js`)

- `id, name, maxRacers, racers` (nº de quadrados; padrão 4), `zoom` (câmera), `racerSize` (px; 44), `racerSpeed`
  (px/s; 210), `homing/steer/snap` (instinto; 0 = quique livre), `endScreen` (true = tela de vencedor).
- `brickBlock: 2` (cada tijolo 2x2 blocos quebra sozinho), `colorBrickHp` (batidas do tijolo de cor),
  `brickHp` (do escuro), `knifeKeep: true` (faca não se gasta; `!` no mapa).
- `flood: { delay, zoneRate (blocos/s do stage1), delay2, stage2After (índice do dono cujo 1º tijolo quebrado
  dispara o stage2), stage2Gap (s), rate (blocos/s padrão dos trechos), accel, maxRate }`.
- `massTrack: { unit (1=blocos, 2=unidades), origin: [linha, coluna] do mapa no grid 36x48, stage1: [...] (em
  paralelo), stage2: [...] (em sequência), lanes: [[...],[...]] (sequências em paralelo) }`; trecho =
  `[linha0, col0, linha1, col1, dir, velocidade?]` (coordenadas DO MAPA ×unit; `dir`: `'up'` enche de baixo p/
  cima, `'down'`, `'left'`, `'right'`; frente sempre reta; não pinta parede/tijolo inteiro/`noFlood`; pistão
  fechado na frente segura).
- `pistons: [{ c, r, w, max, period, phase, dir }]` em coordenadas ABSOLUTAS de blocos (bloco do mapa + origin):
  `dir:'up'` (padrão) base na linha `r`, cresce p/ cima nas colunas `c..c+w-1`; `'down'` base na linha `r` (borda de cima), cresce p/ baixo; `'left'/'right'` base na coluna
  `c`, cresce nas linhas `r..r+w-1`; `max` em blocos; `period` s.
- `noFlood: [[r0,c0,r1,c1]]` (absolutos) áreas que a massa nunca preenche (nicho da faca, atalho).
- `map`: 48 strings de 36: `#` parede, `.` chão, `F` chegada, `B` escuro, `1`–`8` tijolo do quadrado índice+1,
  `S` largada, `!` faca. Exemplos prontos: Poços (14x18 u, 4 poços), Ponte (lanes+pistões), Escada (blocos,
  trechos com velocidade), Colunas (original, 5 quadrados).

## Bug de física corrigido (importante)

`squeeze()` (quadrado espremido pela massa/pistão escapa para o espaço livre mais próximo) agora só
escolhe destino com **caminho reto livre** (`clearPath`): antes podia teleportar o quadrado através de
paredes finas (apareceu como "todo mundo no nicho da faca aos 50s" na fase Colunas).

**Consequência**: depois dessa correção, `npm test` mostra ~15–30% de corridas sem vencedor em algumas
fases (quadrados que a massa prensa no teto da sala antes de a saída abrir morrem de verdade; antes o
teleporte os "salvava"). Tudo bem: o `novo`/`render --best 30` escolhe a melhor corrida e
`dramaScore` agora **penaliza esmagados** (−14 cada) e prefere ~55s. Se o usuário reclamar de mortes
por esmagamento, deixe a massa mais lenta ou pare a subida antes do teto. Há 0,6s de graça: a massa
segura (`massWait`) e o quadrado prensado pode quebrar o tijolo em que encosta (`pinT`).

## Criar fase do zero: lições (fase Colunas)

- Janelas/barras em corrente: cada quadrado encosta nas barras dos dois lados da sua coluna; só a
  cor do dono quebra. Calcule a ordem por busca (script em Python) para ter 1–2 começos e o menor
  deslocamento entre colunas; a ordem "óbvia" costuma ser a pior.
- A massa **nunca** deve selar a saída antes de os quadrados presos conseguirem sair; e não deve
  esmagar quem está no fundo: pare a subida antes do teto do cômodo (`massTrack` com trecho curto).
- Corredores estreitos (2 unidades) e longos com quique 100% livre demoram demais (difusão): use
  `homing` leve (0.1–0.2) em fases originais.
- Verifique sempre: `npm test`, `npm run fisica`, e o histograma de esmagamentos por tempo/lugar.

## Pasta `referencias/` (biblioteca de exemplos)

Prints do **início** de cada vídeo de referência (`01-…58-…png`, mais 2 folhas de contato `_folha-*.png`) + `LEIA-ME.md` com a tabela
(arquivo → fase → grade → resumo) e o **vocabulário de elementos** (prisões da largada, tijolos,
massa por trilho, pistões, atalho escuro, chegada, escala dos quadrados). Use essa pasta como
inspiração quando o usuário pedir para **criar uma fase do zero** (sem vídeo de referência):
olhe os prints, combine os elementos e registre a fase nova como nas outras.

## Quando o usuário pedir "um vídeo novo" (ou "faz outro vídeo", "gera mais um"...)

(Isto é **diferente** de "faça o próximo vídeo": aqui NÃO se usa a fila `pendente/`; sorteia-se uma fase que
já existe. "Próximo vídeo" / "da pendente" = procedimento completo no topo deste arquivo.)

1. Confirme as ferramentas (já vêm no ambiente de nuvem): `ffmpeg -version` e
   `node -e "require('playwright')"`. Se o Playwright faltar: `npm install` e
   `npx playwright install chromium`.
2. Rode **`npm run novo -- --handle "@seucanal"`** (rode em segundo plano; leva ~6 min). Ele sorteia
   fase, ordem das cores nas baias e a
   corrida mais emocionante entre 30 — **sem repetir** combinações já registradas em
   `historico.json`.
   - Fase padrão: sorteia **SÓ entre as cópias dos vídeos de referência** (pedido do usuário): `gaiola`, `cofre`, `ponte`,
     `escada`, `pocos`, `pente`, `pilares`, `meandro`, `portais`, `grade`, `trilha`, `corredor`, `salao`, `teto`, `xadrez`, `portoes`, `bolsao`, `escadaria`, `cortina`, `mirante`, `lilas`, `martelo`, `degraus`, `jaula`, `serra`, `lamina`, `cruz`, `bigorna`, `caracol`, `gancho`, `catraca`, `coroa`, `atalho`, `chamine`, `zigue`, `galeria`, `balcao`, `estufa`, `espelho` (a `prensa` fica FORA do sorteio: mata demais, a seed tem de ser escolhida à mão). A original `colunas` (5 quadrados, com "instinto") NÃO entra
     no sorteio; só com `--level colunas` se o usuário pedir. Se o usuário pedir algo
     específico, repasse: `--level gaiola|cofre|ponte|escada|pocos|colunas|derby|serpente|arena8`,
     `--teams vermelho,azul,amarelo,verde`, `--category clubes|selecoes` (bandeiras/escudos),
     `--theme concreto|pedra|geleira|roxo` (padrão: concreto), `--no-music`.
   O `novo` já aplica TUDO o que foi decidido: só fases copiadas, 4 escudos sorteados (só os 20 maiores da Europa, desde 19/11) com quadrado na cor do clube e sem cores repetidas, sem texto no vídeo, mapa na área segura do
   TikTok, quique perfeito, regra de justiça (`ownerPerm` nas fases) e legenda de futebol no `.txt`.
3. Confira antes de entregar: contact sheet (`ffmpeg -i V -vf "fps=1/5,scale=216:-1,tile=6x2" -frames:v 1 folha.png`) e o
   quadro de 1,2s (capa): mapa inteiro, nada nas zonas do app, escudos legíveis, final sem placar.
   Envie o `.mp4` ao usuário (SendUserFile) e mostre a legenda do `.txt` (sem revelar o vencedor).
4. **AGENDE SEMPRE** (pedido do usuário: todo vídeo feito é agendado, sem perguntar): `python3 publicar.py videos/<arquivo>.mp4`
   (usa o `.txt` ao lado como legenda, sobe no R2 e agenda no Instagram no próximo horário livre; o TikTok saiu em 18/11) e mostre
   `python3 publicar.py --fila`, `--status <slug>` e `--lista`. Detalhes na seção "Publicação". Para trocar um agendado:
   `--cancela <slug>` e agende o novo com `--quando`.
5. Commit de `historico.json` (e `publicados.json` se agendou) — os vídeos ficam fora do git — e push na branch da sessão
   **e** no branch padrão (`git push origin HEAD:claude/affectionate-albattani-ox3ava`), para a próxima janela saber o que
   já foi feito/postado (senão repete combinação ou duplica post).

Não mude as regras do jogo abaixo sem o usuário pedir — elas foram definidas com ele, iteração por
iteração. Se ele pedir mudança, atualize esta lista.

## Regras do jogo (decididas com o usuário)

- **Quadrados com ESCUDO na cor do clube** (padrão atual; ver "Escudos nos quadrados"). Sem escudo (`--no-crests`): só de cor. 4 cores clássicas
  (vermelho, azul, amarelo, verde) nas fases de 4; 8 cores na Arena 8.
- **Mapas no estilo das referências**: corredores largos (5 blocos = 140px) em serpentina/U,
  paredes de 2 blocos, alguns tijolos escuros comuns no caminho.
- **Fase principal: Gaiola** — cópia do 4º vídeo de referência (mapa de 16x21 unidades, 1 unidade =
  2x2 blocos). 4 baias empilhadas à direita, presas **em corrente**: cada barra é da cor de quem
  está logo abaixo dela; a barra de **saída** (em cima) é da cor do **último** preso (baia de baixo)
  e a barra que solta o último é da cor do **primeiro** (baia de cima). Cada tijolo (2x2) quebra
  sozinho, com 1 batida ("quebram 1 a 1").
- **Fase Cofre** — cópia do 5º vídeo de referência (mesma grade 16x21, espelhada): baias à
  **esquerda** com a mesma prisão em corrente; massa nasce na borda esquerda de cada baia; sobe,
  vai pelo topo para a direita, desce o corredor da direita, volta por baixo e sobe até a chegada
  (no meio, protegida por tijolos escuros de 2 batidas). Barra escura no meio = atalho entre os
  corredores (a massa não entra). **Sem faca.** 3 pistões **horizontais** (`dir: 'right'`).
- **Fase Ponte** — cópia do 6º vídeo (mapa 14x18 unidades, `zoom: 1.2`, quadrados menores
  `racerSize: 34`, ~4 unidades/s): duas metades simétricas; em cada sala de baixo uma dupla
  (vermelho+amarelo / verde+azul) e a coluna acima tem tijolos que **alternam as cores da dupla**
  (um abre para o outro). Chegada no topo cercada por um mosaico das cores das duplas. Barra em T
  com 2 pistões nas pontas (esquerda 8s, direita 10s). Massa sobe **bem devagar** (~0,12 unidade/s)
  pelas duas salas ao mesmo tempo (`massTrack.lanes`).
- **Fase Escada** — cópia do 7º vídeo (mapa de 32x42 **blocos**, `zoom: 1.08`, quadrados
  `racerSize: 34`, ~3,4 unidades/s): baias à esquerda na mesma prisão em corrente (verde, azul,
  vermelho, amarelo de cima para baixo; barra de saída em cima = cor do último; a que solta o
  último = cor do primeiro). A massa nasce na borda esquerda das baias (0,75 bloco/s, 6 blocos),
  depois **sobe** pelas baias (2,4 blocos/s), corre pelo **topo para a direita** (2,7), desce o
  eixo direito e uma **escada em zigue-zague** com 12 tijolos escuros de 1 batida (0,95 bloco/s,
  frente horizontal) e termina no corredor de baixo até a chegada (canto inferior esquerdo,
  atrás de 4 tijolos escuros). Sem pistões, sem faca. Cada trecho do `massTrack` pode ter
  velocidade própria (6º item, blocos/s). A massa não pinta por cima de tijolo ainda inteiro.
- **Fase Poços** — cópia do 8º vídeo (mapa 14x18 unidades, `zoom: 1.24`, `racerSize: 36`, ~4,2
  unidades/s): os **4 quadrados começam juntos** na sala de baixo (amarelo, azul, verde, vermelho
  da esquerda para a direita). 4 poços estreitos (1 unidade) sobem até uma sala grande; cada poço
  é fechado em cima por **UM tijolo da cor de um quadrado** (só ele quebra). Quem entra no poço
  errado fica esperando o dono do tijolo (o amarelo abre o seu primeiro e libera a subida para
  todos). A massa **sobe devagar e igual** (~0,13 unidade/s = 0,265 bloco/s, começa em ~1,2s) pela
  sala de baixo e pelos 4 poços. Chegada no canto de cima à esquerda atrás de 4 tijolos escuros
  (1 batida), num corredor sobre uma lingueta de parede com **1 pistão vertical** (8s, 2
  unidades). Sem faca. Duração varia muito (40–115s; referência ~63s) — a corrida depende de
  quem acerta o poço certo.
- **Fase Pente** — cópia do vídeo 09 (`07c1f66c`; mapa 19x22 **blocos**, 1 célula = 1 bloco, `brickBlock: 1`, `zoom 1.83`,
  `racerSpeed 170`, `racerSize 26` — no vídeo ~16px, aumentado para o escudo caber): 4 baias de 2 blocos no topo (verde,
  vermelho, ciano, amarelo da esquerda para a direita) presas em corrente por tijolos de 1 bloco x 4: vermelho (entre baias 1-2),
  ciano (2-3), verde (3-4) e por fim o **amarelo** (parede da esquerda, a saída). Depois serpentina de corredores de 3 blocos
  (1 **pistão** vertical de 10s no 1º corredor), tijolo escuro no meio (2 pontos) e 2 tijolos escuros + 2 antes da chegada
  (embaixo à esquerda). Massa: topo das baias desce 4 linhas (1s), e a **varredura da direita para a esquerda só começa
  1,5s depois que o verde quebra o 1º tijolo** (`stage2After: 0`) — senão prensa o amarelo antes da corrente abrir e todos
  morrem; depois percorre a serpentina (1,3–2,6 blocos/s). Sim.: ~27/30 com vencedor, ~64s (referência 63s).
- **Fase Pilares** — cópia do vídeo 10 (`08babe70`; mapa 14x18 unidades, `zoom 1.24`, `racerSize 40`, ~4,2 unidades/s, `brickBlock 2`,
  `knifeKeep`): 4 baias embaixo (vermelho, verde, ciano, amarelo da esquerda para a direita; `--teams vermelho,verde,ciano,amarelo`)
  separadas por tijolos de cor de 4 unidades: ciano (entre baias 1-2), verde (2-3), vermelho (3-4) e amarelo (saída pela direita).
  O amarelo já nasce junto do seu tijolo e sai primeiro; verde abre p/ ciano, ciano abre p/ vermelho. Depois: corredor da direita
  sobe → sala de cima → passagem de baixo → coluna do meio → sala da esquerda (**faca**) → chegada atrás de 3 tijolos escuros.
  2 **pistões horizontais** medidos no vídeo: A (linha 2, nasce na parede esquerda da sala da direita, 8s, 3 unid.) e B (linha 5,
  nasce na parede direita da coluna do meio, 10s, 3 unid.). Massa: sobe pelas 4 baias (0,4 unid/s) e **só varre a sala das baias
  1s depois que o vermelho quebra o 1º tijolo** (`stage2After: 0`; sem isso prensava quem ainda estava preso: 24 esmagados em 30
  corridas, agora 1); depois corredor da direita, faixa de cima, sala da direita, passagem de baixo e coluna do meio.
  Sim.: 0/30 sem vencedor, ~68s (referência 57s).
- **Fase Meandro** — cópia do vídeo 11 (`099c992e`; mapa 14x18 unidades, `zoom 1.24`, `racerSize 40`, ~4,2 unidades/s, `brickBlock 2`, sem faca):
  4 baias embaixo (ciano, vermelho, amarelo, verde da esquerda para a direita; `--teams ciano,vermelho,amarelo,verde`) separadas por
  tijolos de cor de 4 unidades: vermelho (1-2), ciano (2-3), verde (3-4) e amarelo (saída pela direita). Vermelho abre 1-2, verde abre
  3-4, ciano abre o meio e o amarelo sai. Depois: corredor da direita sobe → 2 tijolos escuros → desce pela coluna 9-10 → passagem
  inferior (pistão P2 **desce** da parede) → sobe pela coluna 6-7 → faixa de cima (pistão P1 sobe da col 5) → desce pela coluna 3-4
  → 2 tijolos escuros → coluna da esquerda sobe → 4 tijolos escuros → chegada no canto de cima. Pistões medidos: ambos 6s, pico em 3s,
  máx 2 unidades. **Novo no motor: pistão `dir: 'down'`** (base na linha `r`, cresce para baixo). Massa: sobe pelas baias (0,33 unid/s),
  varre a sala das baias (começa em 10s, ~0,9 unid/s), sobe o corredor da direita, faixa de cima, desce, passagem, sobe, faixa, desce
  (tempos medidos no vídeo). Sim.: 0/30 sem vencedor, ~75s (referência ~80s), nenhum esmagado.
- **Fase Portais** — cópia do vídeo 12 (`0aed7916`; mapa 16x20 unidades, `zoom 1.085`, `racerSize 50` (~0,9 unid.), ~4,2 unidades/s, `brickBlock 2`,
  `knifeKeep`): 4 baias horizontais à esquerda (ciano, verde, amarelo, vermelho de cima para baixo; `--teams ciano,verde,amarelo,vermelho`),
  cada uma com 3 unidades de fundo e, à direita, **barras horizontais de 4 unidades** em corrente: ciano (entre baias 1-2), amarelo (2-3),
  vermelho (3-4) e verde (teto da baia 1 = saída para a sala de cima). Sala de cima → 2 tijolos escuros → corredor de cima da serpentina
  (em zigue-zague, vãos alternando direita/esquerda, 6 corredores) → chegada embaixo à esquerda atrás de 2 tijolos escuros. **Portal de mão
  única** (`P` no canto de cima à direita → `p` no corredor de baixo, à esquerda; atalho que pula o meio da serpentina) e **faca** no corredor
  do meio. Massa: cresce da borda esquerda de cada baia (3 unid., 0,33 unid/s), depois **sobe pelo eixo das baias** (~1 unid/s, só começa
  depois que o verde quebra a barra dele: `stage2After: 1`) e corre pelo corredor de cima; o resto da serpentina é extrapolado (~1 unid/s,
  o vídeo acaba antes). Sem pistões. Largada centralizada na baia (quadrado grande). Os dois portais são desenhados roxos (como no vídeo).
  Sim.: 0/30 sem vencedor, ~66s (referência 43s), a faca elimina em média ~2,5 dos 4 (o best-of-40 escolhe a melhor).
- **Fase Grade** — cópia do vídeo 13 (`0c2d8f83`; mapa 16x21 unidades, variação da Gaiola, `racerSize 38`, ~4,2 unid/s, `brickBlock 2`,
  sem faca): 4 baias horizontais à direita (verde, amarelo, vermelho, ciano de cima p/ baixo; `--teams verde,amarelo,vermelho,ciano`)
  com barras de 4 unidades em corrente: verde (1-2), amarelo (2-3), vermelho (3-4) e ciano em cima (saída = do último, o mais longe:
  já cumpre a justiça). Saída → faixa de cima p/ a esquerda → coluna da esquerda desce → canto de baixo → sobe cols 3-4 (**pistão
  horizontal** na linha 16, nasce no pilar da col 2, 2 unid., 8s) → atravessa → desce cols 6-7 → corredor de baixo → sobe à direita →
  1 tijolo escuro → chegada. "H" com ilha no topo (sala sem saída). Massa (medida): entra pela borda direita das baias (~0,4 unid/s),
  sobe pelo eixo das baias (~1 unid/s, só depois que a saída abre: `stage2After: 3`), faixa de cima rápida (~2 unid/s), desce, sobe,
  desce; o fim (corredor de baixo) é extrapolado. Sim.: 1/30 sem vencedor, ~84s (referência ~76s), 0 esmagados, vitórias 6/7/8/8.
- **Fase Trilha** — cópia do vídeo 14 (`0e02eeee`; mapa 14x18 unidades, `racerSize 38`, ~4,2 unid/s, `brickBlock 2`, sem faca): 4 baias
  embaixo (verde, azul, amarelo, vermelho da esq. p/ dir.; `--teams verde,azul,amarelo,vermelho`) com tijolos de cor de 3 unidades.
  **Justiça** `ownerPerm [2,1,0,3]`: a saída (col 11) é do quadrado da baia 1 (mais longe); `stage2After: 2` (a massa só varre a prisão
  depois que a saída abre). Saída → corredor da direita sobe → **corredor de 1 unidade** (linha 10) p/ a esquerda → sala da esquerda sobe
  → faixa de cima → desce cols 4-5 → sobe a coluna 7 (1 unidade) → desce cols 9-10 → sobe cols 12-13 → tijolos escuros → chegada no
  canto de cima à direita. Pistões medidos: P1 sobe do topo do pilar da col 3 (2 unid., 8s) e P2 **desce** do pé da parede da col 11
  (3 unid., 8s). Massa medida até ~57s (o resto é extrapolado). Sim.: 0/30 sem vencedor, ~81s (referência ~58s), 0 esmagados.
- **Fase Corredor** — cópia do vídeo 15 (`1528db85`; mapa 14x18 unidades, parente da Trilha, `racerSize 42`, ~4,2 unid/s, `brickBlock 2`,
  sem faca): 4 baias embaixo (ciano, verde, amarelo, vermelho; `--teams ciano,verde,amarelo,vermelho`) com tijolos de cor de 3 unidades.
  **Justiça** `ownerPerm [1,2,3,0]`: a saída (col 11) é do quadrado da baia 1 (mais longe) e cada tijolo entre baias é do vizinho da
  direita (corrente rápida: a troca mínima `[3,1,2,0]` dava ~97s e 3/30 travadas); `stage2After: 3`. Corredor do meio de 2 unidades,
  2 tijolos escuros antes da chegada, **2 pistões horizontais na linha 5** (nascem nos pilares das cols 3 e 8; 6s e 10s/fase 7; 2 unid.).
  **Aproximado**: o quadrado lilás parado no canto de cima à esquerda do vídeo NÃO foi copiado (o motor não tem; ninguém interage com
  ele no vídeo). Sim.: 0/30 sem vencedor, ~86s (referência ~50s), 0 esmagados.
- **Fase Salão** — cópia do vídeo 16 (`21ea1037`; mapa 14x18 unidades, `racerSize 40`, ~4,2 unid/s, `brickBlock 2`, `knifeKeep`): 4 baias
  embaixo (vermelho, verde, ciano, amarelo; `--teams vermelho,verde,ciano,amarelo`) com tijolos de cor de 3 unidades. **Justiça**
  `ownerPerm [2,1,0,3]`: a saída (col 11) é do quadrado da baia 1; `stage2After: 2`. Saída → corredor da direita sobe → **salão** (linhas
  8-10) com **faca** no meio → sobe pela esquerda → corredor das linhas 4-6 (**pistão** sobe da parede na col 4, 3 unid., 6s) → sobe à
  direita → faixa de cima → 6 tijolos escuros → chegada no canto de cima à esquerda. Massa medida até ~48s. Sim.: 1/30 sem vencedor,
  ~79s (referência ~50s), 0 esmagados; a faca elimina em média ~2,9 dos 4 (o best-of-30 escolhe a melhor).
- **Fase Teto** — cópia do vídeo 17 (`21fe3eb7`; mapa 15x18 unidades, `racerSize 38`, ~4,2 unid/s, `brickBlock 2`, `knifeKeep`): 4 baias
  **penduradas no topo** (vermelho, ciano, amarelo, verde; `--teams vermelho,ciano,amarelo,verde`), tijolos de cor de 3 unidades à
  direita de cada baia (no vídeo cada um nasce colado no seu). **Justiça** `ownerPerm [1,2,3,0]`: a saída (col 12, verde no vídeo) é do
  quadrado da baia 1 e cada tijolo entre baias é do vizinho da direita; `stage2After: 3`. Saída → desce a direita → corredor largo
  (linhas 7-10) → desce a esquerda → corredor de baixo (**faca** no canto) → sobe à direita → 1 tijolo escuro → chegada no meio. Sala
  em U sem saída com ilha. Sem pistões. Massa medida: desce das baias (~0,4 unid/s), varre a sala dos tijolos (~1,6 unid/s), corredor
  da direita, corredor largo rápido, esquerda, baixo. Sim.: 1/30 sem vencedor, ~54s (referência 37s), 0 esmagados.
- **Fase Xadrez** — cópia do vídeo 18 (`243a6531`; mapa de 19x22 **blocos** como a Pente, `brickBlock 1`, `racerSize 26`, `racerSpeed 170`,
  `knifeKeep`): 4 baias no topo (ciano, verde, vermelho, amarelo; `--teams ciano,verde,vermelho,amarelo`) com tijolos de cor 1x4.
  **Justiça** `ownerPerm [2,1,0,3]`: a saída (col 15) é do quadrado da baia 1; `stage2After: 2`. Saída → corredor de 2 blocos com
  **tijolos escuros em xadrez** → desce a esquerda → corredor do meio e corredor de baixo (com **faca**), cada um fechado nas pontas por
  colunas de 3 tijolos escuros → corredor final → 6 tijolos escuros → chegada (col 17). **Aproximado**: o bloco verde-limão à direita
  da chegada virou parede. Massa medida até o fim (~61s). Sim.: 0/30 sem vencedor, ~69s (referência 63s), 1 esmagado; a faca elimina
  em média ~3.
- **Fase Portões** — cópia do vídeo 19 (`263d8cf4`; mapa 14x18 unidades, `racerSize 42`, ~4,2 unid/s, `brickBlock 2`, sem faca): 4 baias
  embaixo (vermelho, verde, azul, amarelo; `--teams vermelho,verde,azul,amarelo`) com tijolos de cor de 4 unidades; a saída (vermelha,
  col 11) já é do quadrado mais longe no vídeo (justiça ok sem `ownerPerm`; `stage2After: 0`). Corredores de 3 unidades com **tijolos de
  cor SOLTOS** (1 unidade, só o dono quebra, não fecham a passagem): corredor do meio p/ a esquerda → sobe a esquerda → corredor de cima
  p/ a direita → desce pela passagem de 1 unidade ao lado do bloco lilás → corredor interno → 2 tijolos escuros → chegada. **Aproximado**:
  o quadrado lilás virou parede. Massa medida até ~60s; a frente do corredor de cima para uma coluna antes da passagem (antes prensava
  3 em 30 no canto). Sim.: 0/30 sem vencedor, ~68s (referência ~63s), 0 esmagados.
- **Fase Bolsão** — cópia do vídeo 20 (`2ac9f100`; mapa 14x18 unidades, `racerSize 44`, ~4,2 unid/s, `brickBlock 2`, `knifeKeep`): 4 baias
  embaixo (vermelho, amarelo, verde, azul; `--teams vermelho,amarelo,verde,azul`) com tijolos de cor de 4 unidades. **Justiça**
  `ownerPerm [1,0,2,3]`: a saída (col 11, amarela no vídeo) é do quadrado da baia 1; `stage2After: 1`. Saída → corredor da direita sobe
  (embaixo dele, um **bolsão** sem saída) → 2 tijolos escuros → desce a sala da direita → atravessa → sobe a sala do meio → 2 tijolos
  escuros → sala da **faca** → 3 tijolos escuros → chegada. **2 pistões horizontais na linha 3** (um de cada parede do U, 6s, 3 unid.).
  **Aproximado**: o quadrado lilás no fundo do bolsão virou parede. Massa medida até ~62s. Sim.: 0/30 sem vencedor, ~68s (referência
  ~64s), 1 esmagado.
- **Fase Escadaria** — cópia do vídeo 21 (`2c710cfe`; mapa 16x20 unidades, família da Portais, `racerSize 48`, ~4,2 unid/s, `brickBlock 2`,
  sem faca, sem pistões): 4 baias horizontais à esquerda (verde, ciano, vermelho, amarelo de cima p/ baixo; `--teams verde,ciano,vermelho,amarelo`)
  com barras de 4 unidades; a saída (amarela, em cima) já é do quadrado da última baia (justiça ok; `stage2After: 3`). Saída → sala de cima →
  faixa do topo (bolsinho sem saída no canto) → serpentina descendo, alternando sala da direita e sala do meio, ligadas por **7 colunas de
  tijolos escuros** → chegada embaixo no meio. Massa medida até ~63s. Sim.: 0/30 sem vencedor, ~77s (referência ~75s), 2 esmagados em 30.
- **Fase Cortina** — cópia do vídeo 22 (`34170bc5`; mapa de 19x22 **blocos**, `brickBlock 1`, `racerSize 26`, `racerSpeed 170`, `knifeKeep`):
  4 baias no topo (vermelho, azul, amarelo, verde; `--teams vermelho,azul,amarelo,verde`) com tijolos 1x4; a saída é o tijolo à
  **esquerda** da baia 1 (col 3). **Justiça** `ownerPerm [0,3,2,1]`: a saída passa ao quadrado da baia 4 (mais longe); `stage2After: 1`
  (a massa varre RUMO à saída, então só começa depois que ela abre). Saída → sala da esquerda → serpentina de 4 corredores com **3
  tijolos escuros em cada curva** → corredor final (**faca**) → 1 escuro → chegada embaixo à esquerda. Bolsinho sem saída à direita
  das baias. Massa medida até ~47s. Sim.: 0/30 sem vencedor, ~64s (referência 49s), 0 esmagados.
- **Fase Mirante** — cópia do vídeo 23 (`36054105`; mapa 16x21 unidades, família da Escadaria, `racerSize 48`, ~4,2 unid/s, `brickBlock 2`,
  sem faca): 4 baias horizontais à esquerda (azul, verde, amarelo, vermelho de cima p/ baixo; `--teams azul,verde,amarelo,vermelho`).
  **Justiça** `ownerPerm [3,0,1,2]`: a barra de saída (em cima) passa ao quadrado da baia 4 e cada barra entre baias a quem está logo
  acima; `stage2After: 0`, `stage2Gap: 3` (com 1s a massa prensava 5 em 30 sob os pedaços da barra de saída). Saída → topo (**pistão**
  sobe do pilar da col 13 e fecha a passagem, 6s, 2 unid.) → corredor da direita desce → sala de baixo → sobe → 2 tijolos escuros →
  sala do meio → desce → corredor de baixo → 1 tijolo escuro → chegada. Sala sem saída no alto. **Aproximado**: os 2 quadrados lilás
  viraram parede (estavam em cantos, sem uso). Sim.: 0/30 sem vencedor, ~89s (referência ~69s), 2 esmagados em 30.
- **Fase Lilás** — cópia do vídeo 24 (`3b8f8bdd`; mapa 15x18 unidades, planta da Teto, `racerSize 36`, ~4,2 unid/s, `brickBlock 2`, sem faca):
  4 baias penduradas no topo com tijolos de cor de 3 unidades. **Justiça** `ownerPerm [1,2,3,0]`; `stage2After: 3`. Saída → desce a direita
  → corredor largo → desce a esquerda (coluna de tijolos escuros) → corredor de baixo (**pistão** `dir:'down'` desce do teto, 6s, 3 unid.)
  → sobe → chegada no meio. **QUADRADO LILÁS** (novo no motor: `L` no mapa; quem encosta primeiro cresce ×`growScale` (1,8) e fica
  grande até o fim; cada quadrado só cresce uma vez, e o lilás continua lá para os outros). Sim.: 0/30 sem vencedor, ~57s (referência 47s). Nem toda corrida usa o lilás: na hora de
  renderizar, escolha uma seed em que alguém encosta nele (o vídeo de 09/11 usou a seed 2443).
- **Fase Martelo** — cópia do vídeo 25 (`3cd48485`; mapa 14x18 unidades, `racerSize 40`, ~4,2 unid/s, `brickBlock 2`, sem faca): 4 baias
  embaixo com tijolos de cor de 4 unidades. **Justiça** `ownerPerm [2,1,0,3]`: a saída (col 11) passa ao quadrado da baia 1; `stage2After: 2`.
  Saída → corredor da direita sobe → desce a sala da direita → travessa do U → sobe a sala do meio → faixa de cima → desce a esquerda →
  3 tijolos escuros → chegada. **4 pistões horizontais na linha 10** (2 em cada pilar, um p/ cada lado; 6s). **MARTELO** (novo no motor:
  `H` no mapa, no topo à esquerda; quem pega quebra qualquer tijolo, de qualquer cor, com 1 batida; não volta). **Aproximado**: no vídeo
  não dá para ver o martelo quebrando nada — a regra "quebra qualquer tijolo" foi escolha nossa (não mata ninguém). Massa medida até o
  fim do vídeo; o resto é extrapolado. Sim.: 0/30 sem vencedor, ~63s (referência ~58s).
- **Fase Degraus** — cópia do vídeo 26 (`46b15019`; mapa 16x21 unidades, família da Escadaria, `racerSize 44`, ~4,2 unid/s, `brickBlock 2`,
  sem faca): 4 baias horizontais à esquerda (verde, vermelho, amarelo, ciano de cima p/ baixo; `--teams verde,vermelho,amarelo,ciano`)
  com barras de 4 unidades; a saída (ciano, em cima) já é do quadrado da última baia (justiça ok; `stage2After: 3`). Saída → sala de cima
  (bolsinho sem saída à esquerda) → topo → desce cols 8-9 → fundo do U → sobe cols 11-12 → topo → desce cols 14-15 → sala com
  **degraus de tijolos escuros** nos cantos → corredor de baixo → 1 escuro → chegada embaixo à esquerda. **2 pistões** sobem do topo
  dos pilares das cols 7 e 13 (8s, 2 unid., juntos) e fecham o topo. Massa medida até ~75s. Sim.: 1/30 sem vencedor, ~92s (referência 80s).
- **Fase Jaula** — cópia do vídeo 27 (`4ab7ab02`; mapa 16x21 unidades, família da Degraus, `racerSize 36`, ~4,2 unid/s, `brickBlock 2`, sem faca):
  4 baias horizontais à esquerda (amarelo, ciano, verde, vermelho de cima p/ baixo; `--teams amarelo,ciano,verde,vermelho`). **Justiça**
  `ownerPerm [0,3,1,2]`: a barra de saída (ciano no vídeo) passa ao quadrado da baia 4 e cada barra entre baias a quem está logo acima
  (o `justica.mjs` não analisa esta fase sozinho: o piso da jaula encosta em duas regiões); `stage2After: 1`. Saída → topo → desce a
  direita (porta da sala do **quadrado lilás**, `L`: quem encosta cresce) → corredor das linhas 7-8 (**pistão** sobe do pilar da col 10,
  8s, 2 unid.) → desce cols 8-9 → corredor das linhas 13-14 (em cima, a **jaula** com piso de 4 tijolos de cor) → desce a direita →
  corredor de baixo → sobe → 8 tijolos escuros → chegada embaixo à esquerda. **Aproximado**: o quadrado roxo com olhos preso na jaula
  (vira um 5º corredor quando soltam) NÃO foi copiado; a jaula fica vazia. Sim.: 0/30 sem vencedor, ~83s (referência 76s). Escolha
  uma seed em que alguém pega o lilás (o vídeo de 11/11 usou a 2719).
- **Fase Serra** — cópia do vídeo 28 (`542e6ec4`; mapa 14x18 unidades, `racerSize 44`, ~4,2 unid/s, `brickBlock 2`, sem faca): 4 baias embaixo
  (amarelo, verde, ciano, vermelho; `--teams amarelo,verde,ciano,vermelho`) com tijolos de cor de 3 unidades. **Justiça** `ownerPerm [1,3,2,0]`:
  a saída (vermelha, col 11) passa ao quadrado da baia 1 e cada tijolo entre baias ao vizinho da direita; `stage2After: 3`. Saída → corredor
  da direita sobe (embaixo, bolsinho sem saída) → corredor da linha 10 → sobe a esquerda → topo → desce cols 4-5 → sobe a coluna 7 (**4
  tijolos escuros**) → topo do meio → desce → sobe cols 12-13 → 2 escuros → chegada no canto de cima à direita. Sem pistões. Massa
  medida até ~58s. Sim.: 1/30 sem vencedor, ~82s (referência 62s), 1 esmagado.
- **Fase Lâmina** — cópia do vídeo 29 (`5bc64a9d`; mapa 18x22 unidades, `racerSize 42`, ~4,2 unid/s, `brickBlock 2`, `knifeKeep`): 4 baias
  horizontais à esquerda (ciano, vermelho, amarelo, verde; `--teams ciano,vermelho,amarelo,verde`) com barras de 3 unidades; a saída (verde,
  em cima) já é do quadrado da última baia (justiça ok; `stage2After: 3`). Saída → sala de cima → desce o corredor da esquerda (tijolos
  escuros soltos nas paredes) → **4 escuros** no pé da parede ligam ao corredor do meio → sobe → faixa do topo com a **faca** → desce a
  direita → 2 linhas de escuros → chegada. Sem pistões. Massa medida até ~46s. Sim.: 2/30 sem vencedor, ~87s (referência 50s).
- **Fase Prensa** — cópia do vídeo 30 (`66ad3ff5`; mapa de 20x23 **blocos**, `brickBlock 1`, `racerSize 24`, `racerSpeed 90` (medido: ~3
  blocos/s), sem massa): **sem prisão**, os 4 nascem juntos no corredor de baixo (vermelho, azul, amarelo, verde). Coluna central de 8
  blocos com 3 pares de braços; **6 PRENSAS** (pistões horizontais, todas juntas, 14s) atravessam os braços e entram na coluna até deixar
  só 0,6 bloco de vão. **Novo no motor**: `pistonCrush: true` + `pinGrace` (0,17s) = quem fica entre duas prensas é esmagado (antes o
  pistão empurrava o quadrado para dentro do outro pistão e ninguém morria; `inOtherPiston`). Chegada no topo atrás de 2 tijolos escuros.
  **Aproximado**: o bloco verde-limão acima da chegada virou parede; as prensas são desenhadas como pistões (escuras), não roxas. Mata
  muito (3 de 4 em média; 1/3 das corridas sem vencedor): escolha a seed à mão (o vídeo de 11/11 usou a 3156: 51s, 2 esmagados, como
  na referência). Justiça não se aplica (largada junta).
- **Fase Cruz** — cópia do vídeo 31 (`6f20aceb`; mapa 16x21 unidades, planta da Degraus, `racerSize 44`, ~4,2 unid/s, `brickBlock 2`, sem faca):
  4 baias horizontais à esquerda (amarelo, azul, vermelho, verde de cima p/ baixo; `--teams amarelo,azul,vermelho,verde`); a saída (verde,
  em cima) já é do quadrado da última baia (justiça ok; `stage2After: 3`). Mesmo caminho da Degraus, sem bolsinho, com **tijolos escuros em
  "T"** nas pontas dos 3 pilares; embaixo, **2 pistões** (6s, pico em 3s): um sobe do chão da sala de baixo (col 12, 3 unid.) e outro desce do
  teto do corredor de baixo (col 8, 2 unid.); chegada atrás de 4 escuros. Massa medida até ~68s. Sim.: 0/30 sem vencedor, ~85s (referência 71s).
- **Fase Bigorna** — cópia do vídeo 32 (`6f324bf3`; mapa 14x18 unidades, `racerSize 46`, ~4,2 unid/s, `brickBlock 2`, sem faca): 4 baias embaixo
  (vermelho, verde, azul, amarelo; `--teams vermelho,verde,azul,amarelo`) com tijolos de cor de 4 unidades; a saída (vermelha, col 11) já é do
  quadrado da baia 1 (justiça ok; `stage2After: 0`). Saída → corredor da direita → corredor das linhas 7-8 (**quadrado lilás** `L` na ponta,
  `growScale 1.5`; **pistão** sobe da parede na col 6) → sobe a esquerda → faixa do topo (**pistão** do pilar da col 3) → desce à direita
  (**martelo** `H`) → sala da chegada → escuros → chegada. Pistões 10s, pico em 5s. Massa medida até ~53s. Sim.: 1/30 sem vencedor, ~78s
  (referência 59s).
- **Fase Caracol** — cópia do vídeo 33 (`71b4f380`; mapa 16x21 unidades em **espiral**, `racerSize 44`, ~4,2 unid/s, `brickBlock 2`, sem faca):
  4 baias embaixo (ciano, amarelo, verde, vermelho; `--teams ciano,amarelo,verde,vermelho`); a saída (ciano, col 11) já é do quadrado da baia 1
  (justiça ok; `stage2After: 0`). Saída → sobe a direita → topo p/ a esquerda → desce a esquerda → faixa de baixo → sobe cols 10-11 → sala de
  dentro (**pistão** sobe da parede da col 6, 8s) → chegada no **centro**. 12 tijolos escuros soltos nas paredes; bolsinho sem saída embaixo à
  direita. Massa medida até ~66s. Sim.: 0/30 sem vencedor, ~79s (referência 69s).
- **Fase Gancho** — cópia do vídeo 34 (`73bab6b7`; mapa 14x18 unidades, família da Serra, `racerSize 44`, ~4,2 unid/s, `brickBlock 2`, sem faca):
  4 baias embaixo (amarelo, vermelho, verde, ciano; `--teams amarelo,vermelho,verde,ciano`); a saída (amarela, col 11) já é do quadrado da baia
  1 (justiça ok; `stage2After: 0`). Saída → corredor da direita (bolsinho embaixo) → corredor das linhas 7-8 (**pistão** col 11) → sobe a
  esquerda (2 escuros soltos) → faixa do topo (**pistão** col 2) → desce à direita → sala da chegada → 6 escuros → chegada estreita (col 3).
  Pistões 10s, pico em 5s, 2 unid. Massa medida até ~57s. Sim.: 0/30 sem vencedor, ~81s (referência 60s).
- **Fase Catraca** — cópia do vídeo 35 (`76a579e5`; mapa 16x20 unidades, `racerSize 44`, ~4,2 unid/s, `brickBlock 2`, sem faca): 4 baias horizontais
  à esquerda (vermelho, verde, azul, amarelo de cima p/ baixo; `--teams vermelho,verde,azul,amarelo`). **Justiça** `ownerPerm [3,1,2,0]` (feita à
  mão: o `justica.mjs` confunde o último portão com a saída): a barra de saída passa ao quadrado da baia 4 e cada barra entre baias a quem está
  logo acima; `stage2After: 0`. Saída → faixa do topo → zigue-zague com **4 PORTÕES de cor** (3 unidades, só o dono quebra; os donos trocam
  junto com o `ownerPerm`) → chegada embaixo. A massa no zigue-zague é mais lenta que no vídeo (1,1 bloco/s): quem espera o dono do portão era
  prensado. Sim.: 7/30 sem vencedor, ~87s (referência 78s), ~1 esmagado por corrida (o best-of-30 escolhe uma sem).
- **Fase Coroa** — cópia do vídeo 36 (`7792dbe0`; mapa 14x18 unidades, família da Serra, `racerSize 44`, ~4,2 unid/s, `brickBlock 2`, `knifeKeep`):
  4 baias embaixo (amarelo, azul, verde, vermelho; `--teams amarelo,azul,verde,vermelho`); a saída (amarela, col 11) já é do quadrado da baia 1
  (justiça ok; `stage2After: 0`). Um **"M"**: sobe a direita → topo → desce → fundo do "M" com a **faca** (escuros em "L" nos cantos) → sobe →
  topo → desce a esquerda → 2 escuros → chegada. **2 pistões horizontais** na linha 3 (6s): sai do pilar da col 2 p/ a esquerda (2 unid.) e do
  pilar da col 10 p/ a direita (3 unid.). Sim.: 1/30 sem vencedor, ~74s (referência 54s), a faca elimina ~2,7 dos 4.
- **Fase Atalho** — cópia do vídeo 37 (`82a98258`; mapa 14x18 unidades, planta da Coroa sem os escuros dos cantos, `racerSize 44`, `knifeKeep`):
  4 baias embaixo (ciano, amarelo, vermelho, verde; `--teams ciano,amarelo,vermelho,verde`). **Justiça** `ownerPerm [3,1,2,0]`: a saída (verde,
  col 11) passa ao quadrado da baia 1; `stage2After: 3`. **Pistão desce** do pé do pilar do meio (8s, 3 unid.). **Portal de mão única**: entra no
  canto de cima à esquerda (`P`, perto da faca) e sai no bolsinho embaixo à direita (`p`), lá atrás. Sim.: 6/30 sem vencedor, ~64s (referência 51s).
- **Fase Chaminé** — cópia do vídeo 38 (`83f2bead`; mapa 14x18 unidades, **sem prisão**, `racerSize 42`, `growScale 1.25`): os 4 nascem juntos na
  sala de baixo (vermelho, verde, ciano, amarelo); **2 quadrados lilás** nos cantos; 4 chaminés de 1 unidade com 1 escuro no topo; a massa sobe
  devagar e igual (0,27 bloco/s, como a Poços); **pistão** na faixa do topo (8s); chegada no canto de cima à esquerda atrás de 2 escuros. Quem
  fica na sala de baixo quando a massa chega ao teto é esmagado (21 em 30 corridas; o best-of-30 escolhe uma sem). Sim.: 1/30 sem vencedor,
  ~59s (referência 58s). Justiça não se aplica.
- **Fase Zigue-zague** — cópia do vídeo 39 (`887cd998`; mapa 14x18 unidades, **sem prisão**, `racerSize 40`): os 4 nascem juntos no canto de baixo
  à esquerda com a massa logo atrás (1,6–2 blocos/s); serpentina de 5 corredores de 3 unidades com **9 pistões** (8s, pico em 4s: em cada
  parede um sobe, um desce e um sai da ponta); chegada no canto de cima à direita, sem tijolos. Sim.: 0/30 sem vencedor, ~94s (referência 76s).
- **Fase Galeria** — cópia do vídeo 40 (`8c5a8a28`; mapa de 19x22 **blocos** como a Cortina, `brickBlock 1`, `racerSize 26`, `racerSpeed 170`,
  `knifeKeep`): 4 baias penduradas no topo (vermelho, amarelo, verde, azul; `--teams vermelho,amarelo,verde,azul`) com tijolos 1x4 à direita;
  a saída (vermelha, col 15) já é do quadrado da baia 1 (justiça ok; `stage2After: 0`). Depois, 5 colunas compridas ligadas por grupos de **4
  tijolos escuros** (alternando em cima/embaixo), **faca** no pé da 2ª coluna, chegada embaixo à esquerda atrás de 3 escuros. Massa medida até
  ~55s. Sim.: 0/30 sem vencedor, ~74s (referência 56s); a faca elimina ~3 (quem pega costuma vencer).
- **Fase Balcão** — cópia do vídeo 41 (`98ade87a`; mapa 15x18 unidades, planta da Teto, `racerSize 40`, `knifeKeep`): 4 baias penduradas no topo
  (amarelo, ciano, vermelho, verde; `--teams amarelo,ciano,vermelho,verde`), cada uma com o próprio tijolo à direita. **Justiça** `ownerPerm
  [1,2,3,0]` (como a Teto); `stage2After: 3`. Corredor do meio com **pistão que desce** (col 9, 6s, 3 unid.) → 3 escuros → desce a esquerda →
  corredor de baixo → 3 escuros → sobe → sala da **faca** → 3 escuros → chegada. Sala sem saída com ilha. Sim.: 0/30 sem vencedor, ~58s
  (referência 50s).
- **Fase Estufa** — cópia do vídeo 42 (`a93d4b41`; mapa 16x21 unidades, família da Mirante, `racerSize 44`, `growScale 1.5`): 4 baias à esquerda
  (amarelo, azul, vermelho, verde de cima p/ baixo; `--teams amarelo,azul,vermelho,verde`). **Justiça** `ownerPerm [3,1,2,0]`; `stage2After: 0`,
  `stage2Gap: 3`. Faixa do topo com porta de 1 unidade para a sala do **quadrado lilás** (quem cresce fica preso lá, como no vídeo) → desce a
  direita → corredor de baixo → sobe → desce → corredor de baixo → sala da chegada. **3 pistões** (6s, 2 unid., todos sobem). Massa medida até
  ~81s. Sim.: 0/30 sem vencedor, ~93s (referência 88s). Escolha uma seed em que alguém pega o lilás (o vídeo de 14/11 usou a 4221).
- **Fase Espelho** — cópia do vídeo 43 (`aa2a65f1`; mapa 14x18 unidades, "M" da Coroa com a saída pela **esquerda**, `racerSize 40`, `knifeKeep`):
  4 baias embaixo (amarelo, vermelho, verde, ciano; `--teams amarelo,vermelho,verde,ciano`); a saída (ciano, col 2) já é do quadrado da baia 4,
  o mais longe (justiça ok; `stage2After: 3`, a varredura vai rumo à saída). Sobe a esquerda (bolsinho embaixo) → topo → fundo do "M" (**pistão
  desce** do pilar do meio, 8s) → sobe → topo da direita (**faca**) → 2 linhas de escuros → chegada. Escuros em "T" no topo dos pilares.
  Sim.: 0/30 sem vencedor, ~71s (referência 67s).
- **Fase Colunas** (ORIGINAL, criada a partir do padrão dos 58 prints; **5 quadrados**, `racers: 5`, mapa
  17x20 unidades, `zoom 1.08`, `racerSize 36`, ~4,6 unidades/s, `homing 0.2 / steer 0.1 / snap 0.05`
  levemente guiado, senão os corredores estreitos demoram demais): 5 colunas na base, 1 quadrado em cada
  (vermelho, azul, amarelo, verde, ciano). A parede entre colunas tem uma **janela de 6 tijolos de cor**
  (só o dono quebra); janelas da esquerda para a direita: cores 2,1,5,4,3 (azul, vermelho, ciano, verde,
  amarelo): o 2º e o 4º abrem as primeiras ao mesmo tempo, depois o 1º e o 5º abrem as do meio e o 3º
  abre a **saída pela direita** (ordem escolhida por busca: deslocamento máximo de 2 colunas — a ordem
  "reversa" que parece óbvia é o pior caso). Depois: corredor da direita → corredor de baixo (**pistão** 8s +
  nicho com **faca** permanente, bem fundo) → sobe pela esquerda → corredor de cima (**pistão** 10s) → chegada
  atrás de 4 tijolos escuros; **atalho de 4 tijolos escuros** liga o corredor de baixo ao de cima. Massa
  (`massTrack`): 1) sobe pelas colunas e pelo fundo do corredor da direita a 0,22 bloco/s **só até 2
  unidades abaixo do topo das colunas** (sempre sobra faixa livre: sem esmagamento), 2) corredor da
  direita, 3) corredor de baixo, 4) esquerda, 5) topo a 0,6 bloco/s. `noFlood` protege o nicho da faca.
  Sim.: 23/30 com vencedor (os que travam são descartados pelo best-of-30), ~50–100s.
- **Massa sólida (não é água)**: cinza-chumbo de concreto (paleta Concreto), firme — ninguém entra nela; a frente **empurra os
  quadrados na hora**. Se prensar alguém contra a parede, ele escorrega no sentido do caminho; sem
  saída nenhuma, é esmagado. Na Gaiola a massa anda por um **trilho de trechos** (`massTrack`):
  cada trecho enche numa direção fixa, frente sempre reta, e só passa ao próximo quando o atual
  termina (ex.: sobe no canto até o teto e **só então** vai da direita para a esquerda) — nunca
  aparece de cima prensando. 1ª etapa nasce no fundo de cada baia e anda 3 unidades; 2ª etapa sobe
  do fundo da sala depois que a barra que solta o último abre; depois segue o caminho longo
  (~1,2 unidade/s); pistão fechado na frente segura a massa. A massa **não entra no atalho da faca**.
- **Física da massa (27/12/2026, pedido do dono: "melhore a física dessa onda")**: tem **inércia** (acelera aos poucos, vira a curva
  perdendo um pouco do embalo), arranca até 22% mais rápido quando ficou longe de todos e perde 10% empurrando alguém (`segStep`). Bater
  na frente em movimento é batida elástica em parede móvel: o quadrado sai **mais rápido** (`kick`, embalo some em ~1s). Encostou em quem não
  tem saída: a massa **para no contato, sem entrar no quadrado**, e ele **espirra de lado** para o vão mais próximo (`ventAlong`);
  só é esmagado após 0,6s sem sair do lugar (2,5s no total), ou se uma pilha travar a massa por 1,5s. Escada, Pente e Poços esmagam mais que
  antes; a busca de corrida descarta essas.
- **Pistões**: blocos escuros que crescem e recolhem (8s; no pico fecham a passagem por completo e
  seguram a massa). Verticais na Gaiola (pontas dos pilares), horizontais no Cofre. Quem ficar
  prensado sem espaço (massa + pistão) é esmagado, como o azul no vídeo de referência.
- **Faca de um golpe só (REGRA DO DONO, 27/12/2026)**: quem pega a faca elimina o primeiro em que encostar e **perde a faca**; ela voa e
  cai num lugar sorteado ainda disponível da fase (piso livre que algum vivo alcança, fora da massa, dos pistões, dos itens e da
  chegada, longe dos quadrados e, de preferência, à frente da massa). Se a massa cobrir a faca caída, ela pula para outro lugar. Vale para TODAS as
  fases (`dropKnife`/`updateKnives` em `src/game.js`); o `knifeKeep` das fases antigas não tem mais efeito, e onde este arquivo diz "faca
  permanente" leia esta regra. Eliminado mostra um X e some.
- Largada imediata (sem 3-2-1). Quique livre, sem "instinto" (homing/steer 0). Quadrados ~275 px/s.
- **Quique PERFEITO** (pedido do usuário: "o quadrado muda o curso do nada ao bater"): ao bater em parede/tijolo/chão a
  velocidade só inverte o eixo da batida (ângulo de saída = de entrada), SEM desvio aleatório (`bounceJitter` padrão 0; antes era
  ±0,14 rad). Colisão entre quadrados só troca as velocidades (`hitJitter` padrão 0; antes ±0,2). Testado nas 9 cópias: igual ou
  melhor (menos corridas sem vencedor/esmagados), exceto a Pente (8/30 sem vencedor; o best-of-30 escolhe uma boa).
- Fases antigas (derby/serpente/arena8) continuam disponíveis, agora também com massa sólida.
- **Chegada**: na Gaiola é um nicho quadriculado sem tijolos (igual ao vídeo); nas fases antigas,
  tijolos duros (`finishBrickHp`).
- **Final sem placar**: o vídeo acaba ~0,5s depois que o 1º chega (sem comemoração, sem tela de
  vencedor) — o TikTok volta para o começo e a corrida "reinicia", como no vídeo de referência.
  (`endScreen: true` numa fase traz de volta a tela de vencedor.)
- **Física verificada** (`npm run fisica`): ninguém dentro de parede/tijolo/massa/pistão, ninguém
  um dentro do outro, ninguém travado. Quadrados empurrados pela massa não voltam para trás na
  colisão (o vizinho sai da frente); a separação nunca entra em parede/pistão; se a pilha estiver
  compactada, a massa segura um instante (pressão) em vez de enfiar um quadrado no outro.
- **Duração**: Gaiola ~65–80s (referência 78s); Cofre ~58–74s (referência 58s); Ponte ~55–105s
  (referência 82s); Escada ~60–85s (referência 58s); Poços 40–115s (referência 63s); fases
  antigas ~60s.
- Categorias opcionais com bandeira/escudo: Seleções x Times (clubes), cada uma com título próprio
  ("QUAL SELEÇÃO VENCE?" / "QUAL TIME VENCE?").
- Áudio todo sintetizado, ~-14 LUFS.

## Gerador de fases inéditas — `tools/gerador.mjs` (`npm run gerar`)

Cria fases **novas** (não são cópia de vídeo) no estilo das referências. **Só gera a fase**: não renderiza nem publica; depois
vale o fluxo normal (`tools/render.mjs` → conferir → `publicar.py`). Use quando o usuário pedir "gera um mapa novo/aleatório",
"cria uma fase com o gerador" (isto é diferente de "próximo vídeo", que copia a fila `pendente/`).

    node tools/gerador.mjs --seed 123            # mostra a planta, a corrente e as estatísticas (mesma seed = mesma fase)
    node tools/gerador.mjs --seed 123 --salvar   # grava a fase `gen-123` (levels.js, levelgen.py, novo.mjs, este arquivo, gerados.json)
    # opções: --tipo baixo|lado|topo|juntos, --n 3 (seeds N..N+2), --tentativas 50, --forcar (regrava a seed)

- **Famílias da largada** (sorteadas; todas podem sair espelhadas): `baixo` (4 baias verticais embaixo, saída lateral — Pilares/Serra/
  Coroa), `lado` (4 baias horizontais empilhadas, saída em cima, faixa do topo — Gaiola/Escadaria/Degraus), `topo` (4 baias penduradas
  no topo — Teto/Balcão) e `juntos` (~15%: sem prisão, os 4 juntos com a massa logo atrás — Zigue-zague).
- **Caminho**: serpentina única de corredores de 2–3 unidades com paredes de 1 unidade, horizontais (zigue-zague) ou verticais ("M");
  na família `lado`, às vezes um corredor final por baixo da prisão. Bolsinhos sem saída em `baixo` e `lado`.
- **Elementos** (com moderação): tijolos escuros fechando curvas e soltos nas paredes, 0–3 pistões (6/8/10s, atravessam o corredor),
  no máximo 1 entre faca, lilás (`growScale 1.3`), martelo e portal (atalho ou "volta para o começo"); raramente (8%) portões de cor
  nas curvas. Chegada no fim do último corredor (1–2 unidades de fundo) atrás de 2–6 tijolos escuros.
- **Justiça embutida**: a saída já nasce do quadrado mais longe (os dígitos do mapa já são os donos finais; **não usa `ownerPerm`**) e
  cada parede entre baias fica, de preferência, com o vizinho do lado da saída; `stage2After` = dono da saída. O gerador resolve a
  corrente por busca própria (inclusive portões e portal) e mostra a ordem; ao salvar, roda também o `tools/justica.mjs`.
- **Massa**: `massTrack` montado junto com a planta (fundo das baias → varredura da prisão depois que a saída abre → cada trecho do
  caminho na ordem; bolsinhos ficam livres). A velocidade é afinada sozinha: é a massa que dita a duração da corrida.
- **Validação (a fase só vale se passar)**: corrente solucionável; 30 corridas com ≥27 vencedores, duração média 50–80s, ≤1 esmagado
  por corrida e nenhuma baia com mais de 50% das vitórias; física de 10 corridas sem quadrado dentro de parede/fora do mapa/travado.
  Reprovou: ajusta massa/folga e, se não der, troca de planta (até 50 por seed). Planta repetida (impressão digital em `gerados.json`,
  comparada também com todas as fases de `levels.js`, espelho incluso) é descartada.
- Render de uma fase gerada: `node tools/render.mjs --level gen-<seed> --teams vermelho,azul,amarelo,verde --crests sorteio --theme
  concreto --best 160 --out videos/gen-<seed>-concreto.mp4` (o gerador imprime o comando e uma seed boa). As fases salvas entram no
  sorteio do `npm run novo`.

Fases geradas e salvas (uma linha por fase, escrita pelo gerador):

- `gen-2` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores verticais; bolsinho sem saída no canto de cima; chegada de 2x3 unid. atrás de 3 tijolos escuros; 1 pistão(ões) de 6s; portal de mão única que pula um trecho (atalho). Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 1/30 sem vencedor, ~60s, 0.03 esmagados/corrida.
- `gen-3` — 4 baias verticais embaixo com tijolos de cor de 3 unidades e saída lateral; serpentina de corredores verticais ("M"); bolsinho sem saída embaixo da saída; chegada de 2x2 unid. atrás de 2 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 1 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 1 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~66s, 0.00 esmagados/corrida.
- `gen-13` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 4 unidades ao lado, saída lateral; serpentina de corredores verticais; chegada de 1x2 unid. atrás de 4 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 3 pistão(ões) de 6s; 2 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 1 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~79s, 0.00 esmagados/corrida.
- `gen-4` — sem prisão: os 4 nascem juntos com a massa logo atrás; serpentina de corredores horizontais; chegada de 2x2 unid. atrás de 2 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 2 tijolo(s) escuro(s) solto(s) na parede; quadrado lilás (quem encosta cresce). Justiça não se aplica; massa 2.4 bloco/s. Sim.: 0/30 sem vencedor, ~52s, 0.00 esmagados/corrida.
- `gen-21` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores verticais; chegada de 2x3 unid. atrás de 6 tijolos escuros; 1 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~72s, 0.00 esmagados/corrida.
- `gen-22` — 4 baias verticais embaixo com tijolos de cor de 4 unidades e saída lateral; serpentina de corredores verticais ("M"); bolsinho sem saída embaixo da saída; chegada de 2x2 unid. atrás de 4 tijolos escuros; 2 pistão(ões) de 8s. Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~73s, 0.00 esmagados/corrida.
- `gen-23` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 3 unidades ao lado, saída lateral; serpentina de corredores horizontais; chegada de 1x2 unid. atrás de 2 tijolos escuros; 3 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 4 (o mais longe); massa 4.16 bloco/s. Sim.: 1/30 sem vencedor, ~78s, 0.00 esmagados/corrida.
- `gen-24` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 4 unidades ao lado, saída lateral; serpentina de corredores horizontais; chegada de 1x2 unid. atrás de 2 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 6s; portal de mão única que pula um trecho (atalho). Saída do quadrado 1 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~70s, 0.00 esmagados/corrida.
- `gen-25` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores horizontais; chegada de 1x3 unid. atrás de 6 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 10s; 1 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 4 (o mais longe); massa 4.16 bloco/s. Sim.: 0/30 sem vencedor, ~77s, 0.03 esmagados/corrida.
- `gen-26` — 4 baias verticais embaixo com tijolos de cor de 4 unidades e saída lateral; serpentina de corredores horizontais; chegada de 1x2 unid. atrás de 4 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 1 pistão(ões) de 10s; 1 tijolo(s) escuro(s) solto(s) na parede; faca permanente no caminho. Saída do quadrado 1 (o mais longe); massa 3.05 bloco/s. Sim.: 0/30 sem vencedor, ~74s, 0.03 esmagados/corrida.
- `gen-27` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 4 unidades ao lado, saída lateral; serpentina de corredores horizontais; chegada de 2x2 unid. atrás de 4 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 1 tijolo(s) escuro(s) solto(s) na parede; faca permanente no caminho. Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~68s, 0.03 esmagados/corrida.
- `gen-28` — sem prisão: os 4 nascem juntos com a massa logo atrás; serpentina de corredores horizontais; chegada de 1x2 unid. atrás de 4 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 2 tijolo(s) escuro(s) solto(s) na parede; faca permanente no caminho. Justiça não se aplica; massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~53s, 0.00 esmagados/corrida.
- `gen-29` — 4 baias verticais embaixo com tijolos de cor de 4 unidades e saída lateral; serpentina de corredores horizontais; chegada de 1x3 unid. atrás de 3 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 1 pistão(ões) de 8s. Saída do quadrado 1 (o mais longe); massa 2.33 bloco/s. Sim.: 0/30 sem vencedor, ~73s, 0.03 esmagados/corrida.
- `gen-30` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores horizontais; bolsinho sem saída no canto de cima; chegada de 1x3 unid. atrás de 6 tijolos escuros; 3 curva(s) fechada(s) por tijolos escuros; 1 pistão(ões) de 8s. Saída do quadrado 4 (o mais longe); massa 3.34 bloco/s. Sim.: 0/30 sem vencedor, ~74s, 0.07 esmagados/corrida.
- `gen-31` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 4 unidades ao lado, saída lateral; serpentina de corredores horizontais; chegada de 2x3 unid. atrás de 3 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 3 pistão(ões) de 10s; 2 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 1 (o mais longe); massa 4.16 bloco/s. Sim.: 0/30 sem vencedor, ~76s, 0.00 esmagados/corrida.
- `gen-32` — 4 baias verticais embaixo com tijolos de cor de 3 unidades e saída lateral; serpentina de corredores verticais ("M"); bolsinho sem saída embaixo da saída; chegada de 1x2 unid. atrás de 2 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 8s; faca permanente no caminho. Saída do quadrado 1 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~73s, 0.00 esmagados/corrida.
- `gen-33` — sem prisão: os 4 nascem juntos com a massa logo atrás; serpentina de corredores horizontais; chegada de 1x3 unid. atrás de 6 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 2 tijolo(s) escuro(s) solto(s) na parede. Justiça não se aplica; massa 2.4 bloco/s. Sim.: 0/30 sem vencedor, ~58s, 0.00 esmagados/corrida.
- `gen-34` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores verticais; chegada de 2x2 unid. atrás de 4 tijolos escuros; martelo (quem pega quebra qualquer tijolo). Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~59s, 0.00 esmagados/corrida.
- `gen-35` — 4 baias verticais embaixo com tijolos de cor de 3 unidades e saída lateral; serpentina de corredores horizontais; chegada de 1x2 unid. atrás de 2 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros. Saída do quadrado 4 (o mais longe); massa 3.19 bloco/s. Sim.: 1/30 sem vencedor, ~63s, 0.00 esmagados/corrida.
- `gen-36` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 3 unidades ao lado, saída lateral; serpentina de corredores verticais; chegada de 2x2 unid. atrás de 4 tijolos escuros; 3 curva(s) fechada(s) por tijolos escuros; 1 pistão(ões) de 6s; 2 tijolo(s) escuro(s) solto(s) na parede; martelo (quem pega quebra qualquer tijolo). Saída do quadrado 1 (o mais longe); massa 4.16 bloco/s. Sim.: 0/30 sem vencedor, ~73s, 0.00 esmagados/corrida.
- `gen-37` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores verticais; chegada de 2x3 unid. atrás de 3 tijolos escuros; 1 pistão(ões) de 8s; 1 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 4 (o mais longe); massa 3 bloco/s. Sim.: 0/30 sem vencedor, ~60s, 0.00 esmagados/corrida.
- `gen-38` — 4 baias verticais embaixo com tijolos de cor de 3 unidades e saída lateral; serpentina de corredores horizontais; bolsinho sem saída embaixo da saída; chegada de 2x2 unid. atrás de 4 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 6s; portal de mão única que pula um trecho (atalho). Saída do quadrado 1 (o mais longe); massa 3.19 bloco/s. Sim.: 2/30 sem vencedor, ~77s, 0.00 esmagados/corrida.
- `gen-39` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 4 unidades ao lado, saída lateral; serpentina de corredores horizontais; chegada de 1x3 unid. atrás de 3 tijolos escuros; 2 pistão(ões) de 8s; 3 tijolo(s) escuro(s) solto(s) na parede; faca permanente no caminho. Saída do quadrado 4 (o mais longe); massa 2.48 bloco/s. Sim.: 0/30 sem vencedor, ~64s, 0.00 esmagados/corrida.
- `gen-40` — sem prisão: os 4 nascem juntos com a massa logo atrás; serpentina de corredores horizontais; chegada de 2x3 unid. atrás de 3 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 tijolo(s) escuro(s) solto(s) na parede; faca permanente no caminho. Justiça não se aplica; massa 1.8 bloco/s. Sim.: 0/30 sem vencedor, ~52s, 0.00 esmagados/corrida.
- `gen-41` — 4 baias verticais embaixo com tijolos de cor de 4 unidades e saída lateral; serpentina de corredores horizontais; bolsinho sem saída embaixo da saída; chegada de 2x3 unid. atrás de 3 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 10s; 1 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 4 (o mais longe); massa 3.05 bloco/s. Sim.: 0/30 sem vencedor, ~67s, 0.10 esmagados/corrida.
- `gen-42` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores verticais; bolsinho sem saída no canto de cima; chegada de 1x3 unid. atrás de 6 tijolos escuros. Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~74s, 0.03 esmagados/corrida.
- `gen-43` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 4 unidades ao lado, saída lateral; serpentina de corredores horizontais; chegada de 1x2 unid. atrás de 2 tijolos escuros; portal de mão única que pula um trecho (atalho). Saída do quadrado 1 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~58s, 0.00 esmagados/corrida.
- `gen-44` — 4 baias verticais embaixo com tijolos de cor de 3 unidades e saída lateral; serpentina de corredores verticais ("M"); bolsinho sem saída embaixo da saída; chegada de 2x2 unid. atrás de 2 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 8/6s; 1 tijolo(s) escuro(s) solto(s) na parede; faca permanente no caminho. Saída do quadrado 4 (o mais longe); massa 4.16 bloco/s. Sim.: 0/30 sem vencedor, ~67s, 0.00 esmagados/corrida.
- `gen-45` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores verticais; bolsinho sem saída no canto de cima; chegada de 1x3 unid. atrás de 6 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 6s; 2 tijolo(s) escuro(s) solto(s) na parede. Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~78s, 0.00 esmagados/corrida.
- `gen-46` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 3 unidades ao lado, saída lateral; serpentina de corredores horizontais; chegada de 1x3 unid. atrás de 3 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 3 tijolo(s) escuro(s) solto(s) na parede; martelo (quem pega quebra qualquer tijolo). Saída do quadrado 4 (o mais longe); massa 3.19 bloco/s. Sim.: 0/30 sem vencedor, ~68s, 0.00 esmagados/corrida.
- `gen-47` — sem prisão: os 4 nascem juntos com a massa logo atrás; serpentina de corredores horizontais; chegada de 1x2 unid. atrás de 2 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 6/8s; 1 tijolo(s) escuro(s) solto(s) na parede. Justiça não se aplica; massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~51s, 0.00 esmagados/corrida.
- `gen-48` — 4 baias verticais embaixo com tijolos de cor de 4 unidades e saída lateral; serpentina de corredores horizontais; chegada de 2x3 unid. atrás de 3 tijolos escuros; 2 pistão(ões) de 8s; portal de mão única que manda de volta para o começo. Saída do quadrado 4 (o mais longe); massa 2.33 bloco/s. Sim.: 1/30 sem vencedor, ~63s, 0.73 esmagados/corrida.
- `gen-49` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores verticais; chegada de 1x3 unid. atrás de 6 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 3 pistão(ões) de 6/8s; portal de mão única que pula um trecho (atalho). Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~65s, 0.00 esmagados/corrida.
- `gen-50` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 4 unidades ao lado, saída lateral; serpentina de corredores horizontais; chegada de 2x3 unid. atrás de 3 tijolos escuros; 3 pistão(ões) de 10s; martelo (quem pega quebra qualquer tijolo). Saída do quadrado 1 (o mais longe); massa 2.48 bloco/s. Sim.: 0/30 sem vencedor, ~58s, 0.07 esmagados/corrida.
- `gen-51` — 4 baias verticais embaixo com tijolos de cor de 3 unidades e saída lateral; serpentina de corredores horizontais; bolsinho sem saída embaixo da saída; chegada de 1x3 unid. atrás de 3 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 2 pistão(ões) de 10s; 1 tijolo(s) escuro(s) solto(s) na parede; faca permanente no caminho. Saída do quadrado 1 (o mais longe); massa 3.9 bloco/s. Sim.: 0/30 sem vencedor, ~76s, 0.00 esmagados/corrida.
- `gen-52` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores verticais; bolsinho sem saída no canto de cima; chegada de 1x3 unid. atrás de 6 tijolos escuros; 1 pistão(ões) de 8s. Saída do quadrado 4 (o mais longe); massa 4.16 bloco/s. Sim.: 0/30 sem vencedor, ~74s, 0.03 esmagados/corrida.
- `gen-53` — sem prisão: os 4 nascem juntos com a massa logo atrás; serpentina de corredores horizontais; chegada de 2x3 unid. atrás de 6 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros. Justiça não se aplica; massa 1.8 bloco/s. Sim.: 0/30 sem vencedor, ~52s, 0.00 esmagados/corrida.
- `gen-54` — 4 baias horizontais empilhadas com barras de cor de 4 unidades e saída em cima; faixa do topo e serpentina de corredores horizontais; bolsinho sem saída no canto de cima; chegada de 2x3 unid. atrás de 6 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 1 tijolo(s) escuro(s) solto(s) na parede; quadrado lilás (quem encosta cresce). Saída do quadrado 4 (o mais longe); massa 3.14 bloco/s. Sim.: 1/30 sem vencedor, ~69s, 0.03 esmagados/corrida.
- `gen-55` — 4 baias penduradas no topo, cada uma com um tijolo de cor de 4 unidades ao lado, saída lateral; serpentina de corredores verticais; chegada de 1x2 unid. atrás de 2 tijolos escuros; 2 curva(s) fechada(s) por tijolos escuros; 1 pistão(ões) de 8s; quadrado lilás (quem encosta cresce). Saída do quadrado 4 (o mais longe); massa 3.2 bloco/s. Sim.: 0/30 sem vencedor, ~78s, 0.00 esmagados/corrida.
- `gen-56` — 4 baias verticais embaixo com tijolos de cor de 3 unidades e saída lateral; serpentina de corredores horizontais; bolsinho sem saída embaixo da saída; chegada de 1x3 unid. atrás de 3 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 1 pistão(ões) de 10s; 3 tijolo(s) escuro(s) solto(s) na parede; faca permanente no caminho. Saída do quadrado 4 (o mais longe); massa 4.15 bloco/s. Sim.: 1/30 sem vencedor, ~67s, 0.00 esmagados/corrida.
- `gen-57` — sem prisão: os 4 nascem juntos com a massa logo atrás; serpentina de corredores horizontais; chegada de 2x2 unid. atrás de 2 tijolos escuros; 1 curva(s) fechada(s) por tijolos escuros; 1 pistão(ões) de 8s; 2 tijolo(s) escuro(s) solto(s) na parede. Justiça não se aplica; massa 1.8 bloco/s. Sim.: 0/30 sem vencedor, ~55s, 0.00 esmagados/corrida.
<!-- gerador:fases -->

## Regra de justiça e área segura do TikTok (pedidos do usuário)

- **Justiça**: quem nasce mais longe da saída é o dono da parede que libera todos. `tools/justica.mjs` acha a parede de saída,
  mede a distância de cada largada e propõe a troca de donos (`ownerPerm` na fase) que mantém a corrente solucionável, preferindo
  a que deixa cada parede PERTO do seu dono (corrente rápida) e, depois, a que muda menos donos.
  Aplicado: **Pilares** `[3,1,2,0]` (saída passa à baia 1; `stage2After: 3` = a massa só varre depois que a saída abre),
  **Meandro** `[2,1,0,3]` (saída passa à baia 1), **Portais** `[0,3,2,1]` (barra de saída passa à baia 4). Já cumpriam: Gaiola,
  Cofre, Escada, Pente. Não se aplica: Poços (todos nascem juntos, 4 poços) e Ponte (chegada cercada pelas 4 cores).
  Sim. (30): Pilares 0 sem vencedor/0 esmagados, vitórias por baia 6/7/11/6; Meandro 0/0, 15/5/5/5 (a baia 1 vence mais);
  Portais 0/0, ~85s.
- **Área segura do TikTok** (`SAFE` em `src/render.js`): nada importante em y<150 (barra de status + abas), x>945 entre y 700–1500
  (ícones da direita) nem y>1500 (@, legenda, música). O mapa ocupa x 24–945 / y 160–1500 no **maior zoom que cabe** (ignora o
  `zoom` da fase; vale para TODAS as fases, inclusive Gaiola/Cofre que não têm `zoom` — antes elas escapavam da área segura). `safe: false` nas opções do Renderer volta ao enquadramento antigo.
- **SEM textos no vídeo** (pedido do usuário: "não coloque legendas, mapa o maior possível"): nada de título ("QUAL ESCUDO
  VENCE?") nem lista de escudos no topo; os escudos aparecem só dentro dos quadrados. `texto: true` nas opções do Renderer
  traz o título/legenda de volta. A legenda do POST (TikTok/Instagram) continua normal (`.txt` do `novo`).

## Escudos nos quadrados (pedido do usuário)

- Biblioteca em `assets/escudos/*.png` (PNG sem fundo, 256x256) + `src/escudos.json`, gerada por `tools/escudos_build.py`
  (fontes no cabeçalho do script): 20 clubes da Série A 2026 e 36 grandes de Inglaterra, Espanha, Itália, Alemanha e França.
- **Sorteio só entre os 20 MAIORES DA EUROPA** (pedido do dono em 19/11/2026: "pare com os escudos brasileiros e coloque os dos
  maiores times das 5 maiores ligas da Europa, aleatoriamente a cada vídeo"): Man. City, Liverpool, Arsenal, Man. United, Chelsea,
  Tottenham, Real Madrid, Barcelona, Atlético Madrid, Inter, Milan, Juventus, Napoli, Roma, Bayern, Dortmund, Leverkusen, PSG,
  Marseille e Lyon (campo `sorteio: true` + `cor` em `src/escudos.json`; `CORES_EU` em `tools/escudos_build.py`). Os brasileiros e os
  outros europeus continuam na biblioteca, FORA do sorteio. Legenda sem #brasileirao.
- **Cada vídeo sorteia 4 escudos** (`novo` faz isso sozinho; no render manual use `--crests sorteio` ou `--crests id1,id2,id3,id4`
  na ordem dos índices dos quadrados). O `--teams` só define a ordem dos índices; com escudo, a cor vem do clube.
- **Quadrado na COR DO CLUBE** (pedido do usuário): campo `cor` em `src/escudos.json` (preto/branco → preto). O quadrado tem moldura
  grossa na cor do clube + miolo branco com o escudo grande; rastro e tijolos do dono também na cor do clube (a física não depende
  da cor: os tijolos são do dono pelo índice). Tijolo de clube preto ganha "tijolinho" claro (não confunde com o tijolo escuro).
  O sorteio (`pickCrests` em `src/teams.js`) nunca junta duas cores parecidas (ex.: dois vermelhos ou dois pretos).
- **Topo do vídeo**: hoje SEM texto (ver "SEM textos no vídeo"). Com `texto: true`, mostra o título e, para cada quadrado, o
  escudo na moldura da cor do clube, o nome e uma barra na cor do clube.
- No "próximo vídeo" use `--crests sorteio` no passo 4 (e cite os escudos sorteados na legenda).

## Publicação (SÓ Instagram via R2 e Buffer) — `publicar.py`

**HORÁRIOS E RESERVA (pedido do dono em 27/12/2026; vale sobre o que está abaixo)**: 4 posts por dia, **08:00, 12:00, 16:00 e 20:00** de
Brasília, 10 agendados no Buffer e o resto pronto na **reserva** (vídeo em `pendentes/` no R2 + legenda em `reserva.json`, no git).
- **AUTOMÁTICO (pedido do dono em 29/12/2026: "enviados ao buffer automaticamente sem precisar te pedir")**: uma tarefa agendada ("Repor fila do Instagram", todo dia
  21:21 de Brasília) abre uma sessão nova, roda `python3 publicar.py --rotina` na branch `claude/happy-volta-wrdwdm` (completa a fila até 10 com a reserva, avisa de erros e de
  reserva acabando). Ela lê o GitHub mas NÃO grava (sem push): quem manda é o Buffer, a rotina pergunta lá o que já existe e não duplica post. Por isso: **commit e push da
  reserva logo depois de cada `--guarda`** e, antes de mexer na fila em qualquer sessão, rode `python3 publicar.py --rotina` (acerta `publicados.json`/`reserva.json`) e dê commit.
  Ela não faz vídeo novo nem reenvia post com erro.
- Clubes equilibrados: o `novo` escolhe os escudos menos vistos nos últimos 40 vídeos, com peso extra nos 3 últimos: nenhum clube em vídeos seguidos (`escudosEquilibrados`).
- Guardar um vídeo sem postar: `python3 publicar.py --guarda videos/X.mp4`.
- Fila com menos de 10: `python3 publicar.py --completa` (puxa da reserva até 10, preenchendo os horários vazios). Faça isso ANTES de gerar vídeo novo e depois commit de
  `publicados.json` e `reserva.json`. Postar 1 da reserva já: `--completa --agora` (só se o dono pedir).

**Público dos EUA (pedido do dono em 23/11/2026: "quero que esse conteúdo chegue em pessoas dos EUA, altere legendas para inglês,
marque locais dos EUA se conseguir... já pode editar os prontos")** — substitui o bloco da Índia abaixo:
- **Legenda em inglês americano** (`tools/legenda.py`, padrão `--lang en`; a versão Hinglish ficou em `--lang hi`): gancho "who wins?",
  linha da mecânica (KEY/KNIFE/PORTAL/HAMMER/PISTONS/purple block), "comment before the end", "watch till the end", "follow for a new
  race every day" e hashtags #soccer #football #premierleague #ucl #mls #usa...
- **Horários dos EUA** (`HORARIOS` em `publicar.py`): 10:10, 14:20, 19:40, 22:50 de Brasília = 08:10, 12:20, 17:40, 20:50 no leste
  (05:10–17:50 no Pacífico). Com horário de verão nos EUA (mar–nov) a diferença cai de 2 h para 1 h: reveja a lista em março.
- **Editar posts já agendados**: `python3 publicar.py --edita <slug> [--legenda arquivo.txt] [--quando AAAA-MM-DDTHH:MM]` (legenda,
  horário e metadados; o vídeo continua o mesmo). Em 23/11 os 10 agendados foram passados para inglês e para os horários dos EUA.
- **Localização**: o Buffer aceita `geolocation {id, text}` (id do lugar no Facebook), mas não tem busca de lugares. Teste em 23/11:
  "New York, New York" (`108424279189115`) no post gen-48 (23/11 10:10): saiu SEM erro, então `GEO` (publicar.py) já marca NY em
  todos os posts (os agendados foram reeditados). Para alternar cidades, acrescente outros `{id, text}` em `GEO` só depois de testar
  cada id num post. **1º comentário** (`firstComment`): o Buffer só libera
  no plano pago (deu erro), então `PRIMEIRO_COMENTARIO = ''`.

**Público da ÍNDIA (pedido do dono em 22/11/2026: "minha maior audiência virou Índia... mude a legenda para o idioma deles e altere
mais coisas se ajudar o engajamento")**:
- **Legenda** feita por `tools/legenda.py <ids dos escudos> "<descrição da fase>" [saida.txt]`: Hinglish (hindi em letras latinas, o
  jeito que se escreve nos Reels indianos) com gancho "kaun jeetega?", linha da mecânica (chaabi/chaaku/portal/piston/hammer), pedido
  de comentário antes do fim, uma linha em inglês, convite para seguir e hashtags de futebol + #reelsindia. O `npm run novo` usa o
  mesmo script nos vídeos com escudo. Nunca revela o vencedor.
- **Horários** (`HORARIOS` em `publicar.py`): 04:40, 10:10, 12:10 e 13:50 de Brasília = 13:10, 18:40, 20:40 e 22:20 na Índia
  (picos do Instagram de lá). Antes eram 07:50/11:50/16:50/20:30, e dois caíam de madrugada na Índia. Os posts já agendados antes
  da mudança ficaram como estavam.

**Regras do dono (18/11/2026)**: "exclua o tiktok do buffer, deixe só o Instagram" e "ver quantos tem e fazer o restante até
ficar um número de **10 agendados**". Então: o TikTok **não** é mais usado (`REDES_ATIVAS = ['instagram']` no script; o canal
aprendendo.facil99 só aparece no `--status` de posts antigos). Sempre que o dono pedir para completar a fila: `python3 publicar.py
--fila` (mostra quantos há no Instagram e a meta 10), faça os vídeos que faltam (gerador → render → conferir) e agende um por
horário. (Os pedidos antigos de "5 agendados em cada canal" valiam para TikTok+Instagram e foram substituídos por este.)

Só publica vídeo que JÁ existe e que o dono aprovou (não gera nada). Canal: Instagram **disputadostimes**. Chaves: nunca no git/chat; o proxy do ambiente injeta o `Authorization: Bearer`
em api.buffer.com e api.cloudflare.com (sem variável: valor fictício). 401/403 = falta o segredo → pare e avise.

Comando para publicar um vídeo novo (próximo horário livre, capa no quadro de 1,2s):

    python3 publicar.py videos/<arquivo>.mp4 --legenda videos/<arquivo>.txt

Cancelar um agendado (apaga os posts no Buffer e o vídeo de pendentes/): `python3 publicar.py --cancela <slug>`.
Se um post der ERRO no Buffer (ex.: 06/11 11:50 o TikTok respondeu "Something went wrong"; o Instagram saiu): veja com
`--status <slug>` e reenvie SÓ o que falhou com `python3 publicar.py --reenvia <slug>` (agora) ou `--reenvia <slug> --quando
AAAA-MM-DDTHH:MM` — **pergunte ao dono antes** (é publicação pública; o ambiente bloqueia o reenvio imediato sem confirmação).
Opções: `--capa-s 1.2`, `--quando 2026-11-07T11:50` (Brasília), `--agora`. Conferir: `python3 publicar.py --fila`, `--status <slug>`
(slug = nome do arquivo sem `.mp4`), `--lista` (R2). Depois que os posts saírem: `python3 publicar.py --arruma` (move
`aprendendo-facil/pendentes/<slug>.mp4` → `enviados/`; NUNCA antes, quebraria o post agendado).

- R2: bucket `xlaudebuffer` (já existe, público), SÓ as pastas `aprendendo-facil/pendentes/` e `aprendendo-facil/enviados/`.
  O script confere que o link público `https://pub-cd071ac800384b009eaf3ddab42583fe.r2.dev/<chave>` devolve 200 com o
  arquivo inteiro antes de criar os posts.
- Buffer: canais achados pelo NOME (`channels { id name service isDisconnected }`); para se faltar/desconectado. Post por
  rede: `createPost` com `mode: customScheduled`, vídeo = link do R2, `thumbnailOffset` (ms), TikTok `isAiGenerated:false`,
  Instagram `type: reel` + `shouldShareToFeed: true` + `isAiGenerated:false`.
- `publicados.json` (no git) registra cada post (slug, rede, id no Buffer, horário, link, chave no R2, capa em ms) e impede
  duplicata. Os 4 vídeos de escudos de 05–06/11 (pente, pilares, meandro, portais) foram postados fora do script e estão
  registrados lá; pente/meandro/portais saíram só no TikTok.
- Legenda: o `--legenda` aceita um `.txt` ou o próprio texto; sem ele, usa `VIDEO.txt` ao lado do vídeo (o `npm run novo` já
  escreve esse `.txt`). Se faltar vídeo ou legenda, o script para e diz qual.

## Vídeos hipnóticos — `tools/hipno/` (27/12/2026, pedido do dono; AMOSTRAS. O dono viu e decidiu: fazer SÓ a disputa de clubes; não produzir nem publicar estes sem ele pedir)

- `node tools/hipno/render.mjs <aneis|mandala|caos|flor> [saida.mp4]` (~5 min; `--fotos 1,5` só tira quadros). Cenas em `cenas.js` (cada quadro
  desenhado sozinho, sem estado), som casado com os eventos em `som.mjs`. `aneis` = bola fugindo de 15 anéis; `mandala` = bolas em ritmos
  diferentes que se realinham; `caos` = bolinhas que caem e formam uma bola de futebol; `flor` = vórtice infinito. `mandala` e `flor` são loops perfeitos.
- Técnicas usadas (com estudo): ponto fixo no centro + expansão para fora (prende a atenção de forma sustentada, Wang 2012); pulso de ~1,65 Hz
  (o cérebro acompanha melhor que 2,85 Hz, Aparicio-Terrés 2025, só 19 pessoas); "respiração" de ~6 ciclos/min; lacuna de curiosidade; previsível com
  surpresa (Cheung 2019). Vídeo NÃO hipnotiza de verdade: não prometer isso na legenda.
- **Segurança (obrigatório)**: `python3 tools/hipno/flash.py video.mp4` = nunca mais de 3 flashes/s em 25% da tela (regra WCAG, epilepsia fotossensível).

## Visual ESTÁDIO (29/12/2026, pedido do dono: "outro nível de vídeo")

**Aprovado pelo dono em 29/12/2026** ("Aprovar e fazer 10"): vídeos em série, com agendamento normal. Arquivo limitado a 8,5 Mbps (até ~100 MB).
Piloto: `gen-32`, seed 2.

- `src/arena.js` (`RendererArena`), 3D de verdade com three.js (`vendor/three.min.js`, tudo num arquivo; sem internet no render). É o padrão
  do `render.mjs`/`novo`; os antigos continuam em `--visual 3d` (maquete) e `--visual flat`. Física, regras, diretor e fases não mudaram.
- Cenário: gramado listrado, paredes com fita de LED na cor do líder, taça de ouro na chegada (o vencedor a ergue), arquibancadas com a
  torcida e as bandeiras dos 4 clubes; a torcida de quem assume a ponta pula mais. Cada quadrado é um dado com o escudo em todas as faces,
  inclina no movimento e deixa **tinta do clube no gramado**. Tijolo de cor traz o escudo do dono. Massa = triturador de aço com dentes e
  frente em brasa. Eliminado estilhaça. Cadeado na saída, chave no dono, coroa no líder (atrás do escudo, para não tapar).
- Câmera em perspectiva: `fitCamera` põe o mapa inteiro na área segura; nos closes ela inclina e gira um pouco. `solta: true` no diretor.
- Planos próximos são emendados (`ponte` no diretor) para a câmera não abrir e fechar várias vezes; a torcida é escura de propósito. Rode sempre
  `python3 tools/hipno/flash.py video.mp4` (limite 25%): a 1ª versão do piloto dava 58% só pela câmera passando sobre a torcida clara.
- Câmera calma no estádio (`solta`): fuga, item e virada entram e saem devagar; o zoom do item é só metade (correr sobre a tinta do gramado cintilava). TODO vídeo passa
  por `flash.py` antes de agendar; se passar de 25%, não agende: renderize de novo com a câmera mais lenta.
- LED com brilho limitado (0,42): branco/amarelo forte cintilava com a câmera andando. Se só sobra 1 vivo, a festa da chegada também aparece (antes cortava).
- Pós-produção em `postInit`: brilho (bloom), cor de cinema, vinheta, holofote na câmera lenta. Escudos não podem estourar para o branco.
- Som de estádio (`torcida` em `src/audio.js`): murmúrio, grito nas viradas/fuga, "ooh" nas facadas, explosão na chegada, apito no início.
- Render ~15 min por vídeo nesta máquina (sem placa de vídeo; ~0,23 s por quadro com 4 janelas). Quadros de aquecimento não são desenhados
  (`semTela`); a tinta é pintada também nos quadros pulados (`skip`), senão aparece emenda.

## Visual 3D (maquete, `--visual 3d`; foi o padrão de 27 a 29/12/2026, pedido do dono: "melhore muito a qualidade visual, efeitos, detalhes... outro nível")

- `src/render3d.js` (`Renderer3D`, herda de `Renderer`): a corrida vira uma maquete. Paredes, tijolos, massa, pistões e quadrados são blocos
  com altura (`HB`), luz de cima à esquerda, sombra e textura. **O topo de cada bloco fica exatamente onde a física diz**; a face da frente
  desce abaixo dele. Ordem do desenho: chão → sombras → faces → camada das paredes → topos. O estático é feito uma vez, na resolução final.
- Luz da arena (LED na borda + refletores do fundo) na cor do líder: branca com todos presos, muda com um pulso a cada ultrapassagem.
  Massa com chapa de perigo laranja/preta na frente; raios girando atrás do vencedor; contraste de cinema (`soft-light`).
- Efeitos: estilhaços com altura que quicam, poeira e luz, ondas de impacto, tinta do rastro no chão (some devagar), brilho na chegada,
  confete na cor do vencedor, parede de saída pulsando em dourado, raios nos itens, fundo de estádio com poeira iluminada.
- Vale para TODAS as fases. O visual chapado antigo (seção abaixo): `--visual flat`. Continua valendo: sem texto, área segura (com o mapa inteiro),
  moldura grossa na cor do clube.
- **Regra técnica**: todo acaso do desenho vem de `makeRng` ou de `Math.random` (resemeado a cada quadro em `main.js`), e efeito nenhum pode
  durar mais que ~2,8s de corrida (o aquecimento de cada trecho é de 2,9s). Sem isso aparecem emendas no render em paralelo.

## Diretor: zoom e câmera lenta (27/12/2026, pedido do dono: "coloque zoom e câmera lenta em momentos chaves")

- `src/diretor.js` simula a corrida antes e planeja a que instante corresponde cada quadro do vídeo e onde está a câmera. **Não mexe na física.**
- Momentos: `abertura` (fechada nos escudos, mapa inteiro antes de 1,2s = capa), `saida` (0,3x), `item`, `facada`/`esmagado` (0,22x, até 4),
  `virada` (ultrapassagem no final, 0,5x), `reta` (zoom leve) e `chegada` (0,26x, zoom 2,1). Cada um tem zoom `z`, velocidade `v`, entrada/saída `in`/`out` e prioridade `p`.
- Na câmera lenta: holofote, vibração curta no impacto, música abafada, coração batendo na chegada. O vídeo fica ~5–7s mais longo que a corrida.
- O som usa os tempos já convertidos (`plan.events`). Camadas do cenário em 2x para o close ficar nítido. `--no-camera` desliga tudo.

## Render, nota da corrida e som (27/12/2026)

- **Render em paralelo** (`tools/render.mjs`, `--jobs`): um navegador por núcleo desenha um trecho; o som sai ao mesmo tempo.
  Cores convertidas para BT.709 (antes saíam alteradas: o azul do Napoli 18,160,215 virava 0,153,211).
- **REGRA DO DONO (27/12/2026): só aceitar corrida com pelo menos 4 trocas de líder no final** ("final" = os últimos 40% entre a fuga e a
  chegada; `MIN_VIRADAS_FIM`/`aceita` em `tools/melhor.mjs`). A busca testa lotes de 160; se a fase não der, o `novo` sorteia outra fase e o
  `render` recusa (vale também para `--seed` à mão; `--forcar` só se o dono pedir). Nunca publicar corrida que não cumpra.
- O `npm run novo` só aceita corrida de até 85s (`maxT`) e não repete a fase dos últimos 25 vídeos.
- **Busca de corrida** (`tools/melhor.mjs`, em paralelo, sem navegador): use `--best 160`. `node tools/melhor.mjs <fase> 160` lista as 5 melhores.
- **`dramaScore` pensa em retenção**: fuga cedo (`escapeT` = 1º a sair da prisão por uma parede de cor), sem tempo morto (`calm`), trocas de líder (as do fim valem mais), vencedor que veio de trás
  (`winnerShare`), chegada apertada, ninguém correndo sozinho (`soloT`). Medidas em `trackStory`/`storyStats` (não mexem na física).
- **Som**: cada seed tem a sua música (5 progressões, 4 arpejos, 118–132 bpm, 7 tons). A música abre quando alguém escapa e cresce na reta
  final; ronco grave quando a massa chega perto; duas notinhas na troca de líder; acorde cheio na hora da chegada.
- O `npm run novo` sorteia entre as fases **menos usadas** (`historico.json` + `publicados.json`).
- **Instagram no Buffer**: a conta aparece como `verrimont` (o dono trocou o nome; é a MESMA conta do `disputadostimes`, confirmado em 27/12/2026).
  O `publicar.py` aceita os dois nomes (`APELIDOS`). Posts anteriores à reconexão dão "Post not found": normal.

## Visual chapado (antigo, `--visual flat`; copiado dos 3 vídeos de referência que o usuário mandou)

- **Paleta Concreto (escolhida pelo usuário)**: fundo/paredes cinza `#5b636c` (paredes = fundo,
  não são desenhadas), corredores brancos `#f1efe9` com contorno escuro fino (~3,5px), massa
  concreto cinza-chumbo `#3c434b`, pistões quase pretos `#22262b`, tijolo escuro `#2c3035`, título
  claro `#f6f6f2`. Outras paletas em `THEMES` (render.js): pedra, geleira, roxo (índigo original). A massa nunca é
  vermelha/azul/amarela/verde (não confunde com os quadrados). Mapa na área segura do TikTok (ver acima), no maior zoom.
- Tijolos: cor sólida + desenho de "tijolinho" em linhas escuras, contorno preto. Tijolo comum/da
  chegada é escuro (da paleta). Chegada quadriculada preto/branco.
- Massa chapada (sem gradiente), frente reta de parede a parede.
- Quadrados: cor chapada com contorno preto, sem sombra/brilho; rastro em cunha semitransparente
  da mesma cor. Paleta: vermelho `#d50000`, azul `#265ef3`, amarelo `#ffd839`, verde `#007d53`,
  ciano, laranja, roxo, rosa.
- Eliminado fica parado com um X. Faca: lâmina ciano + cabo roxo.
- Sem HUD: nada de contagem 3-2-1, popups, faixas, chips, cronômetro, tremida ou flash. E agora também SEM título:
  nenhum texto no vídeo, só o mapa (o maior possível na área segura do TikTok).
- (só no flat) Sem zoom no final. Quando o 1º chega: ~0,5s e o vídeo acaba (sem placar).
- **Efeitos visuais discretos** (`src/render.js`, só desenho: não mexem na física, na velocidade nem no estilo chapado). Ligados nas
  fases do gerador (`efeitos: true` na fase) e, em qualquer outra, com `node tools/render.mjs ... --efeitos` (`--sem-efeitos` desliga).
  As cópias aprovadas continuam como estavam. Nada de flash, tremida, brilho, gradiente ou texto. Dois grupos:
  - **"História" da corrida** (o que prende o espectador): **cadeado** branco na parede de saída e **chave** dourada balançando em cima
    do quadrado que é o dono dela (mostra quem vai libertar todo mundo; achados sozinhos: a fase do gerador grava `saida`, nas outras é a
    parede de cor que separa a prisão do caminho); quando a saída quebra, o cadeado abre, pula e cai. **Coroa** dourada no líder (o mais
    perto da chegada), só depois que a saída abre, trocando de dono só se a liderança durar 0,35s; no fim fica com o vencedor.
    **Gotinhas azuis** saindo de quem está com a massa a menos de ~1,5 unidade (perigo). **Chegada acende** em ondas douradas quando o
    líder chega perto (cada vez mais forte) e é **pintada com a cor do vencedor** a partir do ponto onde ele entrou. **Marcas** curtinhas
    na parede, na cor de quem bateu (a parede "guarda" a corrida; ficam por baixo da massa).
  - **Acabamento**: sombra interna chapada nas paredes (7px, 7,5% de preto), linha mais escura e poeirinha na frente da massa, listras
    diagonais nos pistões, anel fino na batida, onda quadrada no tijolo que quebra, quadrado achata ~13% na batida, faísca branca no
    choque entre quadrados, contorno vermelho pulsando em quem está com a faca, redemoinho nos portais, lilás pulsando, faca/martelo
    balançando, estilhaços de quem é esmagado.

## Como o projeto funciona

- `src/game.js` simulação determinística (mesma seed = mesma corrida); `src/render.js` visual;
  `src/audio.js` sons/música; `src/teams.js` cores/bandeiras/escudos; `src/levels.js` mapas ASCII 36x48.
- `tools/render.mjs` renderiza MP4 quadro a quadro (Playwright + ffmpeg); `tools/novo.mjs` sorteia
  e chama o render; `tools/levelgen.py` gera os mapas (`derby()`, `serpente()`, `arena8()`) cavando retângulos; `gaiola()`, `cofre()` e `ponte()` são desenhadas em unidades (helper `unitmap`); `escada()` em blocos; `pocos()` e `colunas()` em unidades.
- Ao mexer em fases/física, rode `npm test` (simula corridas; mire 100% com vencedor) e
  `npm run fisica` (acusa quadrado dentro de parede/massa/pistão/outro quadrado ou travado). Use prints (Playwright em `?render=1`) para conferir o visual antes de renderizar.
- `tools/gerador.mjs` (`npm run gerar`) cria fases inéditas validadas (ver a seção do gerador); `gerados.json` guarda as impressões digitais.
- `tools/fisica.mjs` (`npm run fisica`) verifica a física. `tools/levelgen.py` tem uma função por fase.
- `npm start` abre o painel interativo em http://localhost:5173.
