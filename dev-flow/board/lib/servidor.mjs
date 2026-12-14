/**
 * The board's local server: the page in `web/` and a small JSON API over the dev-flow projects it knows,
 * on 127.0.0.1 only. A page from another site cannot use it: requests must name this host, and writes
 * must be JSON, which a cross-site page cannot send without a preflight this server never answers. It
 * only reads and writes projects in its list (see projetos.mjs), never a path a request makes up.
 */

import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { desistir, enviar, lerEnvio, operacaoEmCurso, resolver } from './envio.mjs'
import { criarProjetos } from './projetos.mjs'
import { COLUNAS, NOMES, PRIORIDADES, assinatura, lerRepositorio, mesmaPasta, mover, ordenar, priorizar, secaoDe } from './repositorio.mjs'

const WEB = fileURLToPath(new URL('../web/', import.meta.url))
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }

/**
 * @param {import('node:http').ServerResponse} resposta
 * @param {number} codigo
 * @param {unknown} corpo
 */
function json(resposta, codigo, corpo) {
  resposta.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(corpo))
}

/** @param {import('node:http').IncomingMessage} pedido */
async function lerCorpo(pedido) {
  const partes = []
  for await (const parte of pedido) {
    partes.push(parte)
    if (partes.reduce((total, atual) => total + atual.length, 0) > 64 * 1024) {
      throw new Error('body too large')
    }
  }

  return JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')
}

/**
 * The board's server, opened on the repository at `raiz`. It answers:
 * - `GET /`: the board page, and its files under `web/`;
 * - `GET /api/projetos`: the projects it knows (the registered ones and their dev-flow siblings) and the
 *   one it was opened on; `POST /api/projetos` `{ pasta }` adds the project `pasta` is in;
 * - `GET /api/quadro?projeto=<folder>`: a project as the board shows it (REQs, PRDs, worktrees, columns);
 * - `GET /api/secao?projeto=<folder>&id=REQ-001`: the markdown of a REQ's section, where the board reads it;
 * - `POST /api/mover` `{ projeto, id, para, antes?, depois?, grupo? }`: moves a REQ to a column and, with
 *   `antes` or `depois`, puts it in that place among the cards of `grupo` (the cell it was dropped in);
 * - `POST /api/prioridade` `{ projeto, id, prioridade }`: sets a REQ's priority (High, Medium or Low);
 * - `GET /api/envio?projeto=<folder>`: what a send to `main` would commit and push, or the conflict it
 *   stopped at; `POST /api/envio` `{ projeto, mensagem }` commits the main checkout's requirements.md and
 *   pushes `main`; `POST /api/envio/resolver` `{ projeto, assinatura, escolhas }` resolves that conflict and
 *   pushes; `POST /api/envio/desistir` `{ projeto }` gives the send up (see envio.mjs). While the main
 *   checkout is in the middle of a git operation, moves and priority changes are refused;
 * - `GET /api/eventos?projeto=<folder>&ritmo=ativo|inativo`: a stream that says `mudou` when the project's
 *   `main` or any of its worktrees changes. The project is checked as often as its most active page asks:
 *   every `intervalo` for a page in use (`ativo`, the default), every `intervaloInativo` for one left idle.
 * Without `projeto`, the project it was opened on.
 *
 * @param {string} raiz
 * @param {{ intervalo?: number, intervaloInativo?: number, registro?: string }} [opcoes]
 */
export function criarServidor(raiz, opcoes = {}) {
  const ritmos = { ativo: opcoes.intervalo ?? 5000, inativo: opcoes.intervaloInativo ?? 60000 }
  // How often the loop looks for a project whose check is due; the checks themselves follow the ritmos.
  const passo = Math.min(1000, ritmos.ativo)
  const projetos = criarProjetos({ arquivo: opcoes.registro, iniciais: [raiz] })
  /**
   * The projects a page is watching: their last signature, the open streams with the interval each asks
   * for, and when the next check is due.
   * @type {Map<string, { ultima: string, ouvintes: Map<import('node:http').ServerResponse, number>, proxima: number }>}
   */
  const vigiados = new Map()
  let relogio = /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  let parado = false
  /** @type {Promise<void>} */
  let emCurso = Promise.resolve()
  // Sends run one at a time: two commits, rebases or pushes at once would trip over each other.
  /** @type {Promise<unknown>} */
  let filaDeEnvio = Promise.resolve()
  const naFila = (/** @type {() => Promise<unknown>} */ tarefa) => {
    const vez = filaDeEnvio.then(tarefa)
    filaDeEnvio = vez.catch(() => undefined)
    return vez
  }

  /** Checks the projects whose check is due, or all of them right after a write (`todos`). */
  const vigiar = async (todos = false) => {
    for (const [pasta, vigiado] of vigiados) {
      const agora = Date.now()
      if (!todos && agora < vigiado.proxima) {
        continue
      }
      vigiado.proxima = agora + Math.min(...vigiado.ouvintes.values())
      const atual = await assinatura(pasta).catch(() => vigiado.ultima)
      if (atual !== vigiado.ultima) {
        const primeira = vigiado.ultima === ''
        vigiado.ultima = atual
        if (!primeira) {
          for (const ouvinte of vigiado.ouvintes.keys()) {
            ouvinte.write('data: mudou\n\n')
          }
        }
      }
    }
  }

  /** The known project a request names (its `projeto`), or the one the server was opened on. */
  const projetoDe = async (/** @type {unknown} */ pedido) => {
    if (typeof pedido !== 'string' || pedido === '') {
      return raiz
    }
    return (await projetos.achar(pedido))?.pasta ?? null
  }

  const servidor = createServer(async (pedido, resposta) => {
    try {
      const endereco = servidor.address()
      const porta = typeof endereco === 'object' && endereco !== null ? endereco.port : 0
      const host = (pedido.headers.host ?? '').toLowerCase()
      if (host !== `127.0.0.1:${porta}` && host !== `localhost:${porta}`) {
        json(resposta, 403, { erro: 'This board only answers on localhost.' })
        return
      }
      const url = new URL(pedido.url ?? '/', `http://${host}`)
      const naApi = url.pathname.startsWith('/api/')
      if (pedido.method === 'POST' && naApi && !(pedido.headers['content-type'] ?? '').startsWith('application/json')) {
        json(resposta, 415, { erro: 'Send JSON.' })
        return
      }
      const corpo = pedido.method === 'POST' && naApi ? await lerCorpo(pedido) : {}

      if (pedido.method === 'GET' && url.pathname === '/api/projetos') {
        const lista = await projetos.listar({ recarregar: url.searchParams.has('recarregar') })
        json(resposta, 200, { projetos: lista, inicial: raiz })
        return
      }
      if (pedido.method === 'POST' && url.pathname === '/api/projetos') {
        try {
          const registrado = await projetos.registrar(String(corpo.pasta ?? '').trim())
          json(resposta, 200, { projetos: await projetos.listar(), registrado })
        } catch (erro) {
          json(resposta, 400, { erro: erro instanceof Error ? erro.message : String(erro) })
        }
        return
      }

      const projeto = await projetoDe(naApi ? (pedido.method === 'POST' ? corpo.projeto : url.searchParams.get('projeto')) : undefined)
      if (naApi && projeto === null) {
        json(resposta, 404, { erro: 'Unknown project: add it first.' })
        return
      }
      const pasta = /** @type {string} */ (projeto)

      if (pedido.method === 'GET' && url.pathname === '/api/quadro') {
        const repositorio = await lerRepositorio(pasta)
        json(resposta, 200, { ...repositorio, colunas: COLUNAS.map(id => ({ id, nome: NOMES[id] })) })
        return
      }
      if (pedido.method === 'GET' && url.pathname === '/api/secao') {
        const repositorio = await lerRepositorio(pasta)
        json(resposta, 200, { texto: await secaoDe(repositorio, (url.searchParams.get('id') ?? '').toUpperCase()) })
        return
      }
      if (pedido.method === 'POST' && (url.pathname === '/api/mover' || url.pathname === '/api/prioridade')) {
        // A write into a file in the middle of a rebase would mix with its conflict.
        const operacao = await operacaoEmCurso(pasta).catch(() => null)
        if (operacao !== null) {
          json(resposta, 409, { ok: false, mensagens: [`O checkout principal está no meio de um ${operacao}: resolva o envio (ou desista dele) antes de mudar REQs.`] })
          return
        }
      }
      if (pedido.method === 'GET' && url.pathname === '/api/envio') {
        try {
          json(resposta, 200, await lerEnvio(pasta))
        } catch (erro) {
          json(resposta, 200, { erro: erro instanceof Error ? erro.message : String(erro) })
        }
        return
      }
      if (pedido.method === 'POST' && url.pathname.startsWith('/api/envio')) {
        const acoes = {
          '/api/envio': () => enviar(pasta, { mensagem: corpo.mensagem }),
          '/api/envio/resolver': () => resolver(pasta, { assinatura: corpo.assinatura, escolhas: corpo.escolhas }),
          '/api/envio/desistir': () => desistir(pasta),
        }
        const acao = acoes[/** @type {keyof typeof acoes} */ (url.pathname)]
        if (acao !== undefined) {
          const resultado = await naFila(acao)
          await vigiar(true)
          json(resposta, 200, resultado)
          return
        }
      }
      if (pedido.method === 'POST' && url.pathname === '/api/mover') {
        const id = String(corpo.id ?? '').toUpperCase()
        const para = COLUNAS.find(coluna => coluna === corpo.para)
        if (!/^REQ-[0-9A-Z]+$/.test(id) || para === undefined) {
          json(resposta, 400, { erro: `id must be a REQ id and para one of ${COLUNAS.join(', ')}.` })
          return
        }
        const mensagens = []
        const movido = await mover(pasta, id, para, { motivo: typeof corpo.motivo === 'string' ? corpo.motivo : null })
        const reordenando = 'antes' in corpo || 'depois' in corpo
        // Dropped in its own column, only the order changes: "already in" would just be noise.
        if (!(reordenando && movido.ok && movido.mudou === false)) {
          mensagens.push(movido.mensagem)
        }
        if (movido.ok && reordenando) {
          const vizinho = (/** @type {unknown} */ valor) => (typeof valor === 'string' ? valor.toUpperCase() : null)
          const grupo = Array.isArray(corpo.grupo) ? corpo.grupo.filter((/** @type {unknown} */ item) => typeof item === 'string').map((/** @type {string} */ item) => item.toUpperCase()) : undefined
          const ordenado = await ordenar(pasta, id, para, { antes: vizinho(corpo.antes), depois: vizinho(corpo.depois), grupo })
          if (ordenado !== null) {
            mensagens.push(ordenado.mensagem)
          }
        }
        await vigiar(true)
        json(resposta, movido.ok ? 200 : 409, { ok: movido.ok, mensagens })
        return
      }
      if (pedido.method === 'POST' && url.pathname === '/api/prioridade') {
        const id = String(corpo.id ?? '').toUpperCase()
        const prioridade = PRIORIDADES.find(valor => valor.toLowerCase() === String(corpo.prioridade ?? '').toLowerCase())
        if (!/^REQ-[0-9A-Z]+$/.test(id) || prioridade === undefined) {
          json(resposta, 400, { erro: `id must be a REQ id and prioridade one of ${PRIORIDADES.join(', ')}.` })
          return
        }
        const priorizado = await priorizar(pasta, id, prioridade)
        await vigiar(true)
        json(resposta, priorizado.ok ? 200 : 409, { ok: priorizado.ok, mensagens: [priorizado.mensagem] })
        return
      }
      if (pedido.method === 'GET' && url.pathname === '/api/eventos') {
        resposta.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
        resposta.write(': ok\n\n')
        const chave = [...vigiados.keys()].find(outra => mesmaPasta(outra, pasta)) ?? pasta
        const vigiado = vigiados.get(chave) ?? { ultima: '', ouvintes: new Map(), proxima: 0 }
        const ritmo = url.searchParams.get('ritmo') === 'inativo' ? ritmos.inativo : ritmos.ativo
        vigiado.ouvintes.set(resposta, ritmo)
        // A page that becomes active brings the next check forward to its own interval.
        vigiado.proxima = Math.min(vigiado.proxima, Date.now() + ritmo)
        vigiados.set(chave, vigiado)
        pedido.on('close', () => {
          vigiado.ouvintes.delete(resposta)
          if (vigiado.ouvintes.size === 0) {
            vigiados.delete(chave)
          }
        })
        return
      }
      if (pedido.method === 'GET' && !naApi) {
        const caminho = normalize(join(WEB, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)))
        if (!caminho.startsWith(normalize(WEB))) {
          json(resposta, 404, { erro: 'Not found.' })
          return
        }
        const arquivo = await readFile(caminho).catch(() => null)
        if (arquivo === null) {
          json(resposta, 404, { erro: 'Not found.' })
          return
        }
        resposta.writeHead(200, { 'content-type': TIPOS[/** @type {keyof typeof TIPOS} */ (extname(caminho))] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(arquivo)
        return
      }
      json(resposta, 405, { erro: 'Method not allowed.' })
    } catch (erro) {
      json(resposta, 500, { erro: erro instanceof Error ? erro.message : String(erro) })
    }
  })

  // One check at a time: the next one is scheduled only when this one ends, so a slow repository never
  // piles up git runs, and none starts after the server closes.
  const ciclo = () => {
    if (parado) {
      return
    }
    emCurso = vigiar().finally(() => {
      if (!parado) {
        relogio = setTimeout(ciclo, passo)
      }
    })
  }
  servidor.on('listening', ciclo)
  servidor.on('close', () => {
    parado = true
    if (relogio !== null) {
      clearTimeout(relogio)
    }
    for (const vigiado of vigiados.values()) {
      for (const ouvinte of vigiado.ouvintes.keys()) {
        ouvinte.end()
      }
    }
  })

  return Object.assign(servidor, {
    /** Resolves when the change check running now, if any, ends. */
    vigiando: () => emCurso,
  })
}
