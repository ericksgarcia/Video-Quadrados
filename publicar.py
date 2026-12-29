#!/usr/bin/env python3
"""Publicação dos vídeos prontos: Cloudflare R2 -> Buffer (SÓ Instagram desde 18/11/2026; o TikTok saiu do sistema).

Só publica o que já existe; não gera vídeo, voz, imagem nem roteiro.

Uso:
  python3 publicar.py --fila                      posts agendados no Instagram + próximo horário livre
  python3 publicar.py VIDEO.mp4 --legenda L.txt   agenda no Instagram (próximo horário livre)
      [--capa-s 1.2] [--quando AAAA-MM-DDTHH:MM] [--agora]
  python3 publicar.py --guarda VIDEO.mp4          sobe para o R2 e guarda na reserva (reserva.json), sem postar
  python3 publicar.py --rotina                    (tarefa automática) confere erros e completa a fila com a reserva
  python3 publicar.py --completa [--agora]        enche a fila (meta 10) com a reserva; --agora posta só 1, já
  python3 publicar.py --status SLUG               status dos posts do vídeo
  python3 publicar.py --lista                     o que está em pendentes/ e enviados/ no R2
  python3 publicar.py --arruma                    move para enviados/ o que já foi publicado
  python3 publicar.py --cancela SLUG              apaga os posts AGENDADOS do vídeo e o tira de pendentes/
  python3 publicar.py --reenvia SLUG [--quando ..] reenvia SÓ os posts que deram erro (agora, ou no horário dado)

Chaves: NUNCA neste arquivo. O proxy do ambiente injeta "Authorization: Bearer ..." em api.buffer.com e
api.cloudflare.com; se as variáveis BUFFER_TOKEN / CLOUDFLARE_API_TOKEN não existirem, vai um valor fictício.
"""
import argparse
import json
import os
import re
import sys
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

# ------------------------------------------------------------------ configuração fixa
TZ = ZoneInfo('America/Sao_Paulo')
HORARIOS = ['08:00', '12:00', '16:00', '20:00']           # Brasília (pedido do dono em 27/12/2026: 4 por dia)
CF_CONTA = '255764ef4414e924c3f8b3e571f7435e'
R2_BUCKET = 'xlaudebuffer'
R2_PUBLICO = 'https://pub-cd071ac800384b009eaf3ddab42583fe.r2.dev'
PASTA_PEND = 'aprendendo-facil/pendentes/'
PASTA_ENV = 'aprendendo-facil/enviados/'
CF_API = f'https://api.cloudflare.com/client/v4/accounts/{CF_CONTA}/r2/buckets/{R2_BUCKET}/objects'
BUFFER_API = 'https://api.buffer.com'
BUFFER_ORG = '6ae886087fd694bcfd819a92'
CANAIS = {  # rede -> (service, nome do canal). Os NOMES são a referência; os ids são descobertos por consulta.
    'tiktok': ('tiktok', 'aprendendo.facil99'),
    'instagram': ('instagram', 'disputadostimes'),
}
# a mesma conta do Instagram também aparece no Buffer com este nome (o dono trocou o nome dela em 12/2026; confirmado por ele em 27/12)
APELIDOS = {'instagram': ['verrimont']}
# Redes em uso (pedido do dono em 18/11/2026: "exclua o tiktok do buffer, deixe só o Instagram").
# O TikTok continua em CANAIS só para --status/--cancela de posts antigos; NÃO é usado para postar.
REDES_ATIVAS = ['instagram']
# Instagram: 1º comentário automático (puxa comentários) e localização opcional. GEO = [] não marca local; para marcar,
# ponha {'id': '<id do lugar no Facebook>', 'text': '<nome>'} (os posts alternam entre os itens). Ver CLAUDE.md (Publicação).
PRIMEIRO_COMENTARIO = ''  # o Buffer só aceita 1º comentário no plano pago (testado em 23/11/2026)
GEO = [{'id': '108424279189115', 'text': 'New York, New York'}]  # confirmado em 23/11/2026 (post gen-48 saiu sem erro)
REDE_FILA = 'instagram'          # rede que define a fila e o próximo horário livre
META_FILA = 10                   # quantos vídeos manter agendados (regra do dono em 18/11/2026)
REGISTRO = Path(__file__).with_name('publicados.json')
RESERVA = Path(__file__).with_name('reserva.json')  # vídeos prontos no R2, ainda sem post (--guarda / --completa)
MARGEM = timedelta(minutes=5)

H_BUFFER = {'Authorization': 'Bearer ' + os.environ.get('BUFFER_TOKEN', 'dummy'), 'Content-Type': 'application/json'}
H_CF = {'Authorization': 'Bearer ' + os.environ.get('CLOUDFLARE_API_TOKEN', 'dummy')}


def falha(msg):
    print('ERRO:', msg, file=sys.stderr)
    sys.exit(1)


def checa_http(r, qual):
    if r.status_code in (401, 403):
        falha(f'{qual} respondeu {r.status_code}: falta o segredo de {qual} no ambiente (ou ele não cobre este caminho). Parei.')
    if r.status_code == 407 or (r.status_code == 403 and 'proxy' in r.text.lower()):
        falha(f'host de {qual} bloqueado pela rede do ambiente. Parei.')


# ------------------------------------------------------------------ Buffer (GraphQL)
def gql(query, variables=None):
    try:
        r = requests.post(BUFFER_API, json={'query': query, 'variables': variables or {}}, headers=H_BUFFER, timeout=60)
    except requests.RequestException as e:
        falha(f'sem conexão com api.buffer.com: {e}')
    checa_http(r, 'Buffer')
    try:
        d = r.json()
    except ValueError:
        falha(f'Buffer respondeu {r.status_code} sem JSON: {r.text[:300]}')
    return d


def gql_ok(query, variables=None):
    d = gql(query, variables)
    if d.get('errors'):
        falha('Buffer: ' + '; '.join(e.get('message', str(e)) for e in d['errors']))
    return d['data']


def canais(redes=None):
    redes = redes or REDES_ATIVAS
    data = gql_ok('query($o: OrganizationId!){ channels(input:{organizationId:$o}) { id name service isDisconnected } }', {'o': BUFFER_ORG})
    out = {}
    for rede in redes:
        service, nome = CANAIS[rede]
        achados = [c for c in data['channels'] if c['service'] == service and c['name'] in [nome, *APELIDOS.get(rede, [])]]
        if len(achados) > 1:
            falha(f'mais de um canal {rede} com os nomes aceitos; confira no Buffer. Parei.')
        if not achados:
            falha(f'canal {rede} "{nome}" não existe no Buffer. Parei (não posto em outro canal).')
        c = achados[0]
        if c['isDisconnected']:
            falha(f'canal {rede} "{nome}" está DESCONECTADO no Buffer. Reconecte e rode de novo.')
        out[rede] = c['id']
    return out


POST_CAMPOS = 'id status dueAt channelService externalLink error { message }'


def posts_agendados(canal_id):
    q = '''query($o: OrganizationId!, $c: [ChannelId!], $after: String){
      posts(first: 50, after: $after, input:{organizationId:$o, filter:{channelIds:$c, status:[scheduled]}, sort:[{field:dueAt, direction:asc}]}) {
        edges { node { %s text } } pageInfo { hasNextPage endCursor } } }''' % POST_CAMPOS
    out, after = [], None
    while True:
        d = gql_ok(q, {'o': BUFFER_ORG, 'c': [canal_id], 'after': after})['posts']
        out += [e['node'] for e in d['edges']]
        if not d['pageInfo']['hasNextPage']:
            return out
        after = d['pageInfo']['endCursor']


def post_por_id(pid):
    """Devolve o post, ou None se o Buffer responder 'Post not found'."""
    d = gql('query($i: PostId!){ post(input:{id:$i}) { %s } }' % POST_CAMPOS, {'i': pid})
    if d.get('errors'):
        msgs = '; '.join(e.get('message', '') for e in d['errors'])
        if any((e.get('extensions') or {}).get('code') == 'NOT_FOUND' or 'not found' in e.get('message', '').lower() for e in d['errors']):
            return None
        falha('Buffer: ' + msgs)
    return d['data']['post']


CRIA = '''mutation($input: CreatePostInput!){ createPost(input:$input){
  __typename
  ... on PostActionSuccess { post { id status dueAt channelService } }
  ... on NotFoundError { message } ... on UnauthorizedError { message } ... on UnexpectedError { message }
  ... on RestProxyError { message } ... on LimitReachedError { message } ... on InvalidInputError { message } } }'''


def meta_instagram(chave=''):
    m = {'type': 'reel', 'shouldShareToFeed': True, 'isAiGenerated': False}
    if PRIMEIRO_COMENTARIO:
        m['firstComment'] = PRIMEIRO_COMENTARIO
    if GEO:
        m['geolocation'] = GEO[sum(map(ord, chave)) % len(GEO)]
    return m


def cria_post(rede, canal_id, texto, link, capa_ms, quando_utc, chave=''):
    meta = {'tiktok': {'tiktok': {'isAiGenerated': False}},
            'instagram': {'instagram': meta_instagram(chave)}}[rede]
    inp = {
        'channelId': canal_id, 'text': texto,
        'assets': [{'video': {'url': link, 'metadata': {'thumbnailOffset': capa_ms}}}],
        'metadata': meta, 'schedulingType': 'automatic', 'needsApproval': False,
        'mode': 'shareNow' if quando_utc is None else 'customScheduled',
    }
    if quando_utc is not None:
        inp['dueAt'] = quando_utc.strftime('%Y-%m-%dT%H:%M:%S.000Z')
    res = gql_ok(CRIA, {'input': inp})['createPost']
    if res['__typename'] != 'PostActionSuccess':
        falha(f'{rede}: Buffer recusou o post ({res["__typename"]}): {res.get("message")}')
    return res['post']


# ------------------------------------------------------------------ Cloudflare R2
def r2_url(chave):
    return f'{CF_API}/{urllib.parse.quote(chave, safe="")}'


def r2_put(chave, dados, tipo='video/mp4'):
    try:
        r = requests.put(r2_url(chave), data=dados, headers={**H_CF, 'Content-Type': tipo}, timeout=600)
    except requests.RequestException as e:
        falha(f'sem conexão com api.cloudflare.com: {e}')
    checa_http(r, 'Cloudflare')
    if not r.ok or not r.json().get('success', False):
        falha(f'R2 recusou o envio de {chave}: {r.status_code} {r.text[:300]}')


def r2_get(chave):
    r = requests.get(r2_url(chave), headers=H_CF, timeout=600)
    checa_http(r, 'Cloudflare')
    if not r.ok:
        falha(f'R2 não devolveu {chave}: {r.status_code} {r.text[:200]}')
    return r.content


def r2_delete(chave):
    if not (chave.startswith(PASTA_PEND) or chave.startswith(PASTA_ENV)):
        falha(f'recusei apagar {chave}: fora das pastas deste canal')
    r = requests.delete(r2_url(chave), headers=H_CF, timeout=60)
    checa_http(r, 'Cloudflare')
    if not r.ok:
        falha(f'R2 não apagou {chave}: {r.status_code} {r.text[:200]}')


def r2_lista(prefixo):
    out, cursor = [], None
    while True:
        params = {'prefix': prefixo, 'per_page': 1000}
        if cursor:
            params['cursor'] = cursor
        r = requests.get(CF_API, params=params, headers=H_CF, timeout=60)
        checa_http(r, 'Cloudflare')
        d = r.json()
        if not d.get('success'):
            falha(f'R2 não listou {prefixo}: {d.get("errors")}')
        out += d.get('result') or []
        cursor = (d.get('result_info') or {}).get('cursor')
        if not cursor or not (d.get('result_info') or {}).get('is_truncated'):
            return out


def link_publico(chave):
    return f'{R2_PUBLICO}/{chave}'


def confere_link(link, tamanho):
    try:
        r = requests.get(link, timeout=600)
    except requests.RequestException as e:
        falha(f'link público inacessível ({e}); host *.r2.dev bloqueado?')
    tam = len(r.content)
    cl = r.headers.get('Content-Length')
    if r.status_code != 200 or tam != tamanho or (cl is not None and int(cl) != tamanho):
        falha(f'link público não devolveu o arquivo completo: HTTP {r.status_code}, Content-Length {cl}, recebido {tam}, local {tamanho}. Parei.')
    return cl


# ------------------------------------------------------------------ registro e horários
def le_registro():
    return json.loads(REGISTRO.read_text()) if REGISTRO.exists() else []


def grava_registro(reg):
    REGISTRO.write_text(json.dumps(reg, ensure_ascii=False, indent=2) + '\n')


def slug_de(caminho):
    s = Path(caminho).stem.lower()
    s = re.sub(r'[^a-z0-9]+', '-', s).strip('-')
    return s or 'video'


def proximo_horario(ocupados):
    """1º horário da lista (Brasília) sem post agendado e >= agora + 5 min (preenche buracos da fila)."""
    piso = datetime.now(timezone.utc) + MARGEM
    cheios = {t.astimezone(timezone.utc).replace(second=0, microsecond=0) for t in ocupados}
    dia = piso.astimezone(TZ).date()
    for k in range(0, 60):
        d = dia + timedelta(days=k)
        for h in HORARIOS:
            hh, mm = map(int, h.split(':'))
            t = datetime(d.year, d.month, d.day, hh, mm, tzinfo=TZ).astimezone(timezone.utc)
            if t >= piso and t not in cheios:
                return t
    falha('não achei horário livre nos próximos 60 dias')


def dt(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00'))


def br(t):
    return t.astimezone(TZ).strftime('%d/%m/%Y %H:%M (Brasília)')


# ------------------------------------------------------------------ comandos
def cmd_fila():
    ids = canais([REDE_FILA])
    fila = posts_agendados(ids[REDE_FILA])
    print(f'Instagram "{CANAIS[REDE_FILA][1]}": {len(fila)} post(s) agendado(s) (meta: {META_FILA})')
    for p in fila:
        print(f'  {br(dt(p["dueAt"]))}  post {p["id"]}  {p["status"]}  {p["text"][:60]!r}')
    print('Próximo horário livre:', br(proximo_horario([dt(p['dueAt']) for p in fila if p.get('dueAt')])))


def cmd_status(slug):
    reg = [x for x in le_registro() if x['slug'] == slug]
    if not reg:
        falha(f'nenhum post registrado para o slug "{slug}" em publicados.json')
    for x in reg:
        p = post_por_id(x['post_id'])
        if p is None:
            print(f'{x["rede"]}: post {x["post_id"]} NÃO ENCONTRADO no Buffer (não confirmado)')
            continue
        quando = br(dt(p['dueAt'])) if p.get('dueAt') else '-'
        extra = f'  erro: {p["error"]["message"]}' if p.get('error') else ''
        extra += f'  link: {p["externalLink"]}' if p.get('externalLink') else ''
        print(f'{x["rede"]}: post {p["id"]} {p["status"]}  {quando}{extra}')


def cmd_lista():
    for pasta in (PASTA_PEND, PASTA_ENV):
        objs = r2_lista(pasta)
        print(f'{pasta}  ({len(objs)} arquivo(s))')
        for o in objs:
            print(f'  {o["key"]}  {o.get("size", "?")} bytes  {o.get("last_modified", "")}')


def cmd_arruma():
    reg = le_registro()
    slugs = sorted({x['slug'] for x in reg if (x.get('chave_r2') or '').startswith(PASTA_PEND) and not x.get('cancelado')})
    if not slugs:
        print('Nada em pendentes/ registrado para arrumar.')
    for slug in slugs:
        itens = [x for x in reg if x['slug'] == slug and not x.get('cancelado')]
        estados, faltou = [], False
        for x in itens:
            p = post_por_id(x['post_id'])
            if p is None:
                print(f'AVISO {slug}: {x["rede"]} post {x["post_id"]} não encontrado no Buffer (não confirmado); fica em pendentes/.')
                faltou = True
                continue
            estados.append(p['status'])
            x['status'] = p['status']
        if faltou or not estados or any(s != 'sent' for s in estados):
            if not faltou:
                print(f'{slug}: ainda não saiu em todas as redes ({", ".join(estados)}); fica em pendentes/.')
            continue
        velha = itens[0]['chave_r2']
        nova = PASTA_ENV + velha[len(PASTA_PEND):]
        dados = r2_get(velha)
        r2_put(nova, dados)
        if not any(o['key'] == nova and int(o.get('size', -1)) == len(dados) for o in r2_lista(nova)):
            falha(f'cópia de {velha} para {nova} não confirmada; nada apagado')
        r2_delete(velha)
        for x in itens:
            x['chave_r2'] = nova
            x['link_atual'] = link_publico(nova)
        grava_registro(reg)
        print(f'{slug}: publicado em todas as redes -> movido para {nova}')
    grava_registro(reg)


APAGA = '''mutation($i: PostId!){ deletePost(input:{id:$i}){ __typename ... on DeletePostSuccess { id } ... on VoidMutationError { message } } }'''


def cmd_cancela(slug):
    """Apaga os posts AGENDADOS do vídeo no Buffer, tira o vídeo de pendentes/ e marca 'cancelado' no registro."""
    reg = le_registro()
    itens = [x for x in reg if x['slug'] == slug and not x.get('cancelado')]
    if not itens:
        falha(f'nenhum post ativo registrado para "{slug}"')
    for x in itens:
        p = post_por_id(x['post_id'])
        if p is None:
            print(f'{x["rede"]}: post {x["post_id"]} não encontrado no Buffer (já apagado?)')
        elif p['status'] != 'scheduled':
            falha(f'{x["rede"]}: post {x["post_id"]} está "{p["status"]}" (não agendado); não cancelo post que já saiu')
        else:
            res = gql_ok(APAGA, {'i': x['post_id']})['deletePost']
            if res['__typename'] != 'DeletePostSuccess':
                falha(f'{x["rede"]}: Buffer não apagou o post: {res.get("message")}')
            print(f'{x["rede"]}: post {x["post_id"]} apagado do Buffer')
        x['cancelado'] = True
        x['status'] = 'cancelado'
        grava_registro(reg)
    chave = itens[0].get('chave_r2')
    if chave and chave.startswith(PASTA_PEND) and not any(x['chave_r2'] == chave and not x.get('cancelado') for x in reg):
        if any(o['key'] == chave for o in r2_lista(chave)):
            r2_delete(chave)
            print(f'R2: {chave} apagado')


EDITA = '''mutation($input: EditPostInput!){ editPost(input:$input){
  __typename
  ... on PostActionSuccess { post { id status dueAt channelService } }
  ... on NotFoundError { message } ... on UnauthorizedError { message } ... on UnexpectedError { message }
  ... on RestProxyError { message } ... on LimitReachedError { message } ... on InvalidInputError { message } } }'''


def cmd_reenvia(slug, quando_txt=None):
    """Reenvia SÓ os posts do vídeo que deram erro no Buffer (ex.: falha do TikTok): agora, ou em --quando."""
    reg = le_registro()
    itens = [x for x in reg if x['slug'] == slug and not x.get('cancelado')]
    if not itens:
        falha(f'nenhum post ativo registrado para "{slug}"')
    quando = None
    if quando_txt:
        q = datetime.fromisoformat(quando_txt)
        quando = (q if q.tzinfo else q.replace(tzinfo=TZ)).astimezone(timezone.utc)
        if quando < datetime.now(timezone.utc) + MARGEM:
            falha(f'--quando {quando_txt} não está pelo menos 5 minutos no futuro')
    feitos = 0
    for x in itens:
        p = post_por_id(x['post_id'])
        if p is None or p['status'] != 'error':
            print(f'{x["rede"]}: post {x["post_id"]} está "{p["status"] if p else "não encontrado"}"; não reenviei')
            continue
        # o vídeo precisa continuar no link público (não pode ter ido para enviados/)
        if x.get('link'):
            r = requests.head(x['link'], timeout=60)
            if r.status_code != 200:
                falha(f'{x["rede"]}: o vídeo não está mais no link ({r.status_code}): {x["link"]}')
        texto = gql_ok('query($i: PostId!){ post(input:{id:$i}) { text } }', {'i': x['post_id']})['post']['text']
        meta = {'tiktok': {'tiktok': {'isAiGenerated': False}},
                'instagram': {'instagram': {'type': 'reel', 'shouldShareToFeed': True, 'isAiGenerated': False}}}[x['rede']]
        inp = {'id': x['post_id'], 'mode': 'shareNow' if quando is None else 'customScheduled', 'text': texto,
               'assets': [{'video': {'url': x['link'], 'metadata': {'thumbnailOffset': x.get('capa_ms') or 1200}}}],
               'metadata': meta, 'schedulingType': 'automatic'}
        if quando is not None:
            inp['dueAt'] = quando.strftime('%Y-%m-%dT%H:%M:%S.000Z')
        res = gql_ok(EDITA, {'input': inp})['editPost']
        if res['__typename'] != 'PostActionSuccess':
            falha(f'{x["rede"]}: Buffer recusou o reenvio ({res["__typename"]}): {res.get("message")}')
        x['status'] = res['post'].get('status')
        x['agendado'] = res['post'].get('dueAt') or x['agendado']
        x.setdefault('reenvios', []).append(datetime.now(timezone.utc).isoformat(timespec='seconds'))
        grava_registro(reg)
        feitos += 1
        print(f'{x["rede"]}: post {x["post_id"]} reenviado -> {res["post"].get("status")} '
              f'{"AGORA" if quando is None else br(quando)}')
    if not feitos:
        print('Nenhum post com erro para reenviar.')


def cmd_edita(slug, texto=None, quando_txt=None, geo=None):
    """Edita um post AGENDADO do Instagram: legenda, horário (Brasília) e metadados (1º comentário/localização)."""
    reg = le_registro()
    itens = [x for x in reg if x['slug'] == slug and x['rede'] == 'instagram' and not x.get('cancelado')]
    if not itens:
        falha(f'nenhum post de Instagram ativo para "{slug}"')
    x = itens[0]
    p = post_por_id(x['post_id'])
    if p is None or p['status'] != 'scheduled':
        falha(f'post {x["post_id"]} está "{p["status"] if p else "não encontrado"}"; só edito post agendado')
    if texto is None:
        texto = gql_ok('query($i: PostId!){ post(input:{id:$i}) { text } }', {'i': x['post_id']})['post']['text']
    quando = dt(p['dueAt'])
    if quando_txt:
        q = datetime.fromisoformat(quando_txt)
        quando = (q if q.tzinfo else q.replace(tzinfo=TZ)).astimezone(timezone.utc)
        if quando < datetime.now(timezone.utc) + MARGEM:
            falha(f'--quando {quando_txt} não está pelo menos 5 minutos no futuro')
    meta = meta_instagram(slug)
    if geo:
        meta['geolocation'] = geo
    inp = {'id': x['post_id'], 'mode': 'customScheduled', 'text': texto, 'dueAt': quando.strftime('%Y-%m-%dT%H:%M:%S.000Z'),
           'assets': [{'video': {'url': x['link'], 'metadata': {'thumbnailOffset': x.get('capa_ms') or 1200}}}],
           'metadata': {'instagram': meta}, 'schedulingType': 'automatic'}
    res = gql_ok(EDITA, {'input': inp})['editPost']
    if res['__typename'] != 'PostActionSuccess':
        falha(f'Buffer recusou a edição ({res["__typename"]}): {res.get("message")}')
    x['agendado'] = res['post'].get('dueAt') or x['agendado']
    x.setdefault('edicoes', []).append(datetime.now(timezone.utc).isoformat(timespec='seconds'))
    grava_registro(reg)
    print(f'instagram: post {x["post_id"]} editado -> {res["post"].get("status")} {br(dt(x["agendado"]))}')


def cmd_publicar(a):
    video = Path(a.video)
    if not video.is_file():
        falha(f'vídeo não encontrado: {video}')
    # legenda: --legenda (arquivo .txt ou texto) ou VIDEO.txt ao lado do vídeo
    if a.legenda:
        texto = Path(a.legenda).read_text().strip() if Path(a.legenda).is_file() else a.legenda.strip()
    elif video.with_suffix('.txt').is_file():
        texto = video.with_suffix('.txt').read_text().strip()
    else:
        falha('falta a legenda: passe --legenda ARQUIVO.txt (ou o texto), ou deixe VIDEO.txt ao lado do vídeo')
    if not texto:
        falha('a legenda está vazia')
    redes = [r.strip() for r in a.redes.split(',') if r.strip()]
    for r in redes:
        if r not in REDES_ATIVAS:
            falha(f'rede fora do sistema: {r} (só posto em: {", ".join(REDES_ATIVAS)})')
    capa_ms = int(round(a.capa_s * 1000))
    slug = slug_de(video)
    chave = PASTA_PEND + slug + '.mp4'
    link = link_publico(chave)
    reg = le_registro()
    ja = {x['rede']: x for x in reg if x['slug'] == slug and not x.get('cancelado')}
    faltam = [r for r in redes if r not in ja]
    for r in redes:
        if r in ja:
            print(f'{r}: já existe post {ja[r]["post_id"]} para "{slug}" ({ja[r]["agendado"]}); pulei (sem duplicar).')
    if not faltam:
        return

    ids = canais(faltam)

    # horário
    agora = datetime.now(timezone.utc)
    if a.agora:
        quando = None
    elif a.quando:
        q = datetime.fromisoformat(a.quando)
        quando = (q if q.tzinfo else q.replace(tzinfo=TZ)).astimezone(timezone.utc)
        if quando < agora + MARGEM:
            falha(f'--quando {a.quando} não está pelo menos 5 minutos no futuro')
    else:
        fila = posts_agendados(canais([REDE_FILA])[REDE_FILA])
        quando = proximo_horario([dt(p['dueAt']) for p in fila if p.get('dueAt')])
    print(f'Vídeo: {video}  slug: {slug}  capa: {capa_ms} ms')
    print('Horário:', 'AGORA' if quando is None else br(quando))

    # 1) R2: envia (se ainda não estiver lá inteiro) e confere o link público
    tamanho = video.stat().st_size
    no_r2 = [o for o in r2_lista(chave) if o['key'] == chave]
    if no_r2 and int(no_r2[0].get('size', -1)) == tamanho:
        print(f'R2: {chave} já está lá ({tamanho} bytes); não reenviei.')
    else:
        print(f'R2: enviando {tamanho} bytes para {chave} ...')
        with open(video, 'rb') as f:
            r2_put(chave, f)
    cl = confere_link(link, tamanho)
    print(f'R2: link público OK (HTTP 200, Content-Length {cl} = {tamanho}): {link}')

    # 2) Buffer: um post por rede, mesmo horário/vídeo/legenda/capa
    for r in faltam:
        p = cria_post(r, ids[r], texto, link, capa_ms, quando, slug)
        item = {'slug': slug, 'rede': r, 'post_id': p['id'], 'canal': CANAIS[r][1],
                'agendado': p.get('dueAt') or (quando.isoformat() if quando else agora.isoformat()),
                'link': link, 'chave_r2': chave, 'capa_ms': capa_ms, 'status': p.get('status')}
        reg.append(item)
        grava_registro(reg)  # grava a cada post: se o próximo falhar, este não é duplicado depois
        print(f'{r}: post {p["id"]} {p.get("status")}  {br(dt(item["agendado"]))}')


def le_reserva():
    return json.loads(RESERVA.read_text()) if RESERVA.exists() else []


def cmd_guarda(video, legenda=None):
    """Sobe o vídeo pronto para pendentes/ no R2 e o põe na reserva (reserva.json), sem criar post."""
    video = Path(video)
    txt = Path(legenda) if legenda else video.with_suffix('.txt')
    if not video.is_file() or not txt.is_file():
        falha(f'falta o vídeo ou a legenda: {video} / {txt}')
    slug, texto = slug_de(video), txt.read_text().strip()
    res = le_reserva()
    if any(x['slug'] == slug for x in res) or any(x['slug'] == slug and not x.get('cancelado') for x in le_registro()):
        falha(f'"{slug}" já está na reserva ou já tem post')
    chave, tamanho = PASTA_PEND + slug + '.mp4', video.stat().st_size
    with open(video, 'rb') as f:
        r2_put(chave, f)
    confere_link(link_publico(chave), tamanho)
    res.append({'slug': slug, 'chave_r2': chave, 'link': link_publico(chave), 'bytes': tamanho, 'capa_ms': 1200, 'legenda': texto})
    RESERVA.write_text(json.dumps(res, ensure_ascii=False, indent=2) + '\n')
    print(f'reserva: {slug} guardado ({len(res)} na reserva)')


def tira_da_reserva(quando, ids):
    """Cria o post do 1º vídeo da reserva (quando=None: agora) e o passa para publicados.json."""
    res = le_reserva()
    x = res[0]
    p = cria_post(REDE_FILA, ids[REDE_FILA], x['legenda'], x['link'], x['capa_ms'], quando, x['slug'])
    reg = le_registro()
    reg.append({'slug': x['slug'], 'rede': REDE_FILA, 'post_id': p['id'], 'canal': CANAIS[REDE_FILA][1],
                'agendado': p.get('dueAt') or (quando or datetime.now(timezone.utc)).isoformat(),
                'link': x['link'], 'chave_r2': x['chave_r2'], 'capa_ms': x['capa_ms'], 'status': p.get('status')})
    grava_registro(reg)
    RESERVA.write_text(json.dumps(res[1:], ensure_ascii=False, indent=2) + '\n')
    print(f'{x["slug"]}: post {p["id"]} {p.get("status")}  {"AGORA" if quando is None else br(quando)}')


def cmd_rotina():
    """Rotina automática (tarefa agendada, sem ninguém pedir): confere erros, completa a fila com a reserva e avisa se está acabando.
    Pergunta ao Buffer o que já existe lá: vídeo que já virou post nunca é agendado de novo, mesmo com o reserva.json atrasado no git."""
    ids = canais([REDE_FILA])
    q = '''query($o: OrganizationId!, $c: [ChannelId!]){ posts(first: 100, input:{organizationId:$o, filter:{channelIds:$c,
      status:[scheduled, sending, sent, error]}, sort:[{field:dueAt, direction:desc}]}) { edges { node { %s text assets { source } } } } }''' % POST_CAMPOS
    posts = [e['node'] for e in gql_ok(q, {'o': BUFFER_ORG, 'c': [ids[REDE_FILA]]})['posts']['edges']]
    limite = datetime.now(timezone.utc) - timedelta(days=2)
    for p in posts:
        if p['status'] == 'error' and p.get('dueAt') and dt(p['dueAt']) > limite:
            print(f'ATENÇÃO: post com ERRO {p["id"]} ({br(dt(p["dueAt"]))}): {(p.get("error") or {}).get("message")}')
    # já virou post? (agendado: pelo link do vídeo; publicado: o Instagram troca o link, então vale a legenda, que é única)
    def no_buffer(x):
        return next((p for p in posts if p['text'].strip() == x['legenda'].strip()
                     or any('/' + x['slug'] + '.mp4' in (a.get('source') or '') for a in p.get('assets') or [])), None)
    res, livres, reg = le_reserva(), [], le_registro()
    for x in res:
        p = no_buffer(x)
        if p:  # acerta o registro local (a tarefa agendada não consegue gravar no GitHub)
            if not any(r.get('post_id') == p['id'] for r in reg):
                reg.append({'slug': x['slug'], 'rede': REDE_FILA, 'post_id': p['id'], 'canal': CANAIS[REDE_FILA][1], 'agendado': p.get('dueAt'),
                            'link': x['link'], 'chave_r2': x['chave_r2'], 'capa_ms': x['capa_ms'], 'status': p['status']})
        elif not any(o['key'] == x['chave_r2'] for o in r2_lista(x['chave_r2'])):
            print(f'ATENÇÃO: o vídeo {x["slug"]} da reserva não está mais no R2; pulado.')
        else:
            livres.append(x)
    if len(livres) != len(res):
        print(f'{len(res) - len(livres)} vídeo(s) da reserva já usados ou sem arquivo: retirados.')
        grava_registro(reg)
        RESERVA.write_text(json.dumps(livres, ensure_ascii=False, indent=2) + '\n')
    if livres:
        cmd_completa()
    n, r = len(posts_agendados(ids[REDE_FILA])), len(le_reserva())
    print(f'RESUMO: {n} agendado(s), {r} na reserva; dá para ~{(n + r) / len(HORARIOS):.1f} dias.')
    if r < 2 * len(HORARIOS):
        print('AVISO: reserva acabando, hora de fazer vídeos novos.')


def cmd_completa(agora=False):
    """Enche a fila do Instagram até META_FILA com os vídeos da reserva; com --agora, posta só o 1º imediatamente."""
    ids = canais([REDE_FILA])
    if not le_reserva():
        falha('a reserva está vazia')
    if agora:
        return tira_da_reserva(None, ids)
    fila = posts_agendados(ids[REDE_FILA])
    ocupados, n = [dt(p['dueAt']) for p in fila if p.get('dueAt')], len(fila)
    while n < META_FILA and le_reserva():
        quando = proximo_horario(ocupados)
        tira_da_reserva(quando, ids)
        ocupados.append(quando)
        n += 1
    print(f'Fila: {n} agendado(s) (meta {META_FILA}); reserva: {len(le_reserva())}')


def main():
    ap = argparse.ArgumentParser(description='Publica vídeos prontos: R2 -> Buffer (só Instagram).')
    ap.add_argument('video', nargs='?')
    ap.add_argument('--legenda')
    ap.add_argument('--capa-s', type=float, default=1.2)
    ap.add_argument('--agora', action='store_true')
    ap.add_argument('--quando')
    ap.add_argument('--redes', default=','.join(REDES_ATIVAS))
    ap.add_argument('--fila', action='store_true')
    ap.add_argument('--status')
    ap.add_argument('--lista', action='store_true')
    ap.add_argument('--arruma', action='store_true')
    ap.add_argument('--cancela', metavar='SLUG')
    ap.add_argument('--reenvia', metavar='SLUG')
    ap.add_argument('--edita', metavar='SLUG')
    ap.add_argument('--guarda', metavar='VIDEO', help='sobe para o R2 e guarda na reserva, sem postar')
    ap.add_argument('--rotina', action='store_true', help='tarefa automática: confere erros e completa a fila com a reserva')
    ap.add_argument('--completa', action='store_true', help='enche a fila com a reserva (com --agora: posta 1 já)')
    a = ap.parse_args()
    if a.fila:
        cmd_fila()
    elif a.status:
        cmd_status(a.status)
    elif a.guarda:
        cmd_guarda(a.guarda, a.legenda)
    elif a.rotina:
        cmd_rotina()
    elif a.completa:
        cmd_completa(a.agora)
    elif a.lista:
        cmd_lista()
    elif a.arruma:
        cmd_arruma()
    elif a.cancela:
        cmd_cancela(a.cancela)
    elif a.edita:
        txt = None
        if a.legenda:
            txt = Path(a.legenda).read_text().strip() if Path(a.legenda).is_file() else a.legenda.strip()
        cmd_edita(a.edita, txt, a.quando)
    elif a.reenvia:
        cmd_reenvia(a.reenvia, a.quando)
    elif a.video:
        cmd_publicar(a)
    else:
        ap.print_help()


if __name__ == '__main__':
    main()
