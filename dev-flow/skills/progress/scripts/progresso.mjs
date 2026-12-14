#!/usr/bin/env node
/**
 * dev-flow:progress from the command line. Reads main (and its worktrees) the way the board does.
 *
 *   node progresso.mjs [relatorio] [--repo <path>] [--ordem numero|rank|prioridade|desbloqueio] [--ignorar REQ-A:REQ-B ...]
 *       JSON with the open REQs (not the ones in the Backlog, which are only counted), what blocks each
 *       one, the waves that can run in parallel (in the order asked; numero when none), the file overlaps
 *       inside each wave and the REQs whose marking in requirements.md does not match their state. Writes
 *       nothing.
 *   node progresso.mjs corrigir --pasta <worktree> [--tipos sem-status,fora-do-formato,breakdown] [--ids REQ-1,REQ-2]
 *       Writes the fixes in that worktree's working copy (never on a main or master branch) and prints
 *       what changed. Commits nothing.
 */

import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { git, lerRepositorio, raizDoRepositorio } from '../../../board/lib/repositorio.mjs'
import { COLUNAS, lerRequisitos } from '../../../board/lib/requisitos.mjs'
import {
  ORDENS,
  TIPOS_DE_CORRECAO,
  aprovado,
  bloqueadoresDe,
  calcularOndas,
  corrigirStatus,
  datasPorReq,
  entregasPorReq,
  lerBreakdown,
  marcarCaixasDoBreakdown,
  naFila,
  ordenar,
  problemasDeMarcacao,
  quantosDesbloqueia,
  sobreposicoes,
} from './lib/progresso.mjs'

const BREAKDOWNS = 'docs/breakdowns/'

const { values: opcoes, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    repo: { type: 'string' },
    pasta: { type: 'string' },
    ordem: { type: 'string', default: 'numero' },
    ignorar: { type: 'string', multiple: true, default: [] },
    tipos: { type: 'string', default: TIPOS_DE_CORRECAO.join(',') },
    ids: { type: 'string' },
  },
})

/** @param {string} mensagem */
function falhar(mensagem) {
  process.stderr.write(`${mensagem}\n`)
  process.exit(1)
}

/** Today in local time, as `YYYY-MM-DD`. */
function hoje() {
  const data = new Date()
  const dois = (/** @type {number} */ numero) => String(numero).padStart(2, '0')

  return `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`
}

/**
 * Everything the report and the fixes need: the board's view of the REQs (main plus its worktrees), the
 * breakdowns (from the worktree it runs in, like the board's requirements, else from main), and main's
 * history.
 *
 * @param {string} raiz
 * @param {string} cwd
 */
async function lerFatos(raiz, cwd) {
  const repositorio = await lerRepositorio(raiz, { cwd })
  if (repositorio.erro !== null || repositorio.commit === null) falhar(repositorio.erro ?? 'Could not read main.')
  const commit = repositorio.commit ?? ''
  /** @type {Map<string, import('./lib/progresso.mjs').Breakdown>} */
  const breakdowns = new Map()
  /** @type {Map<string, string>} */
  const arquivosDeBreakdown = new Map()
  for (const req of repositorio.reqs.filter(candidato => candidato.breakdown !== null)) {
    const caminho = `${BREAKDOWNS}${req.breakdown}`
    const daSessao = repositorio.daSessao === null ? null : await readFile(`${repositorio.daSessao}/${caminho}`, 'utf8').catch(() => null)
    const texto = daSessao ?? (await git(raiz, ['show', `${commit}:${caminho}`]).catch(() => null))
    if (texto !== null) {
      breakdowns.set(req.id, lerBreakdown(texto))
      arquivosDeBreakdown.set(req.id, caminho)
    }
  }
  // The whole history of main, not only its first parents: a PR merge can sit on a second-parent side
  // (main merged into a branch that then fast-forwarded main) and still be on main.
  const historico = await git(raiz, ['log', commit, '--format=%as%x09%s'])

  return { repositorio, breakdowns, arquivosDeBreakdown, datas: datasPorReq(historico), entregas: entregasPorReq(historico) }
}

const raiz = await raizDoRepositorio(opcoes.pasta ?? opcoes.repo ?? process.cwd()).catch(erro => falhar(`Not in a git repository: ${erro.message}`))
const comando = positionals[0] ?? 'relatorio'

if (comando === 'relatorio') {
  const ordem = /** @type {typeof ORDENS[number]} */ (opcoes.ordem)
  if (!ORDENS.includes(ordem)) falhar(`--ordem takes ${ORDENS.join(', ')}.`)
  const { repositorio, breakdowns, entregas } = await lerFatos(raiz, process.cwd())
  const { reqs } = repositorio
  const ignorar = new Set(opcoes.ignorar.map(par => par.toUpperCase()))
  const bloqueadores = new Map(reqs.map(req => [req.id, bloqueadoresDe(req, breakdowns, ignorar)]))
  const { nivel, externos, ciclos } = calcularOndas(reqs, bloqueadores)
  const desbloqueia = quantosDesbloqueia(reqs, bloqueadores)
  const situacao = new Map(reqs.map(req => [req.id, req.situacao]))
  const abertos = reqs.filter(naFila)

  const cartao = (/** @type {import('./lib/progresso.mjs').Req} */ req) => {
    const breakdown = breakdowns.get(req.id) ?? null
    return {
      id: req.id,
      titulo: req.titulo,
      situacao: req.situacao,
      status: req.status,
      prioridade: req.prioridade,
      rank: req.rank,
      criterios: `${req.criteriosFeitos}/${req.criteriosTotal}`,
      breakdown: req.breakdown === null ? null : { arquivo: `${BREAKDOWNS}${req.breakdown}`, status: breakdown?.status ?? null, proximaAcao: breakdown?.proximaAcao ?? null },
      pronto: aprovado(breakdown),
      bloqueadores: (bloqueadores.get(req.id) ?? []).map(bloqueador => ({ ...bloqueador, situacao: situacao.get(bloqueador.id) ?? 'fora do requirements.md' })),
      desbloqueia: desbloqueia.get(req.id) ?? [],
      ramo: req.ramo,
      trabalho: req.trabalho,
    }
  }

  const ondas = []
  const maiorOnda = Math.max(0, ...nivel.values())
  for (let numero = 1; numero <= maiorOnda; numero += 1) {
    const daOnda = abertos.filter(req => nivel.get(req.id) === numero)
    const aComecar = ordenar(daOnda.filter(req => req.situacao !== 'andamento'), ordem, desbloqueia)
    const emAndamento = daOnda.filter(req => req.situacao === 'andamento')
    ondas.push({
      numero,
      emAndamento: emAndamento.map(req => req.id),
      reqs: aComecar.map(cartao),
      sobreposicoes: sobreposicoes([...emAndamento, ...aComecar].map(req => req.id), breakdowns),
    })
  }
  const primeira = ondas[0]?.reqs ?? []

  const relatorio = {
    repositorio: raiz,
    commit: repositorio.commit,
    requisitos: repositorio.requisitos,
    ordem,
    totais: Object.fromEntries(COLUNAS.map(coluna => [coluna, reqs.filter(req => req.situacao === coluna).length])),
    emAndamento: abertos.filter(req => req.situacao === 'andamento').map(req => ({ ...cartao(req), onda: nivel.get(req.id) ?? null })),
    proximos: primeira.filter(req => req.pronto).map(req => req.id),
    precisamDeBreakdownAprovado: abertos.filter(req => !aprovado(breakdowns.get(req.id) ?? null) && req.situacao !== 'andamento').map(req => req.id),
    ondas,
    semOnda: abertos.filter(req => externos.has(req.id)).map(req => ({ ...cartao(req), motivo: externos.get(req.id) })),
    ciclos,
    marcacao: problemasDeMarcacao(reqs, breakdowns, entregas),
  }
  process.stdout.write(`${JSON.stringify(relatorio, null, 2)}\n`)
} else if (comando === 'corrigir') {
  if (opcoes.pasta === undefined) falhar('corrigir needs --pasta <worktree>: the fixes go in a worktree, never in the main checkout.')
  const pasta = opcoes.pasta ?? ''
  const ramo = (await git(pasta, ['branch', '--show-current'])).trim()
  if (ramo === '' || ramo === 'main' || ramo === 'master') falhar(`${pasta} is on "${ramo || 'a detached HEAD'}": run corrigir in a worktree on its own branch.`)
  const tipos = new Set(opcoes.tipos.split(',').map(tipo => tipo.trim()).filter(tipo => tipo !== ''))
  const desconhecidos = [...tipos].filter(tipo => !TIPOS_DE_CORRECAO.includes(/** @type {any} */ (tipo)))
  if (desconhecidos.length > 0) falhar(`--tipos takes ${TIPOS_DE_CORRECAO.join(', ')}.`)
  const filtro = opcoes.ids === undefined ? null : new Set(opcoes.ids.split(',').map(id => id.trim().toUpperCase()))

  const { repositorio, breakdowns, arquivosDeBreakdown, datas, entregas } = await lerFatos(raiz, pasta)
  const caminho = `${pasta}/${repositorio.requisitos}`
  const texto = await readFile(caminho, 'utf8')
  const naCopia = lerRequisitos(texto, [])
  const problemas = problemasDeMarcacao(naCopia, breakdowns, entregas)
  const escolhido = (/** @type {string} */ id) => filtro === null || filtro.has(id)
  const ids = new Set([
    ...(tipos.has('sem-status') ? problemas.semStatus : []),
    ...(tipos.has('fora-do-formato') ? problemas.foraDoFormato.map(item => item.id) : []),
  ].filter(escolhido))
  const { texto: novo, mudancas } = corrigirStatus(texto, naCopia, ids, datas, hoje())
  if (novo !== texto) await writeFile(caminho, novo, 'utf8')

  if (tipos.has('breakdown')) {
    for (const item of problemas.breakdownComCaixasAbertas.filter(candidato => escolhido(candidato.id))) {
      const arquivo = `${pasta}/${arquivosDeBreakdown.get(item.id)}`
      const marcado = marcarCaixasDoBreakdown(await readFile(arquivo, 'utf8'))
      if (marcado.marcadas > 0) {
        await writeFile(arquivo, marcado.texto, 'utf8')
        mudancas.push(`${item.id}: ${marcado.marcadas} box(es) checked in ${arquivosDeBreakdown.get(item.id)}`)
      }
    }
  }
  process.stdout.write(mudancas.length === 0 ? 'Nothing to fix.\n' : `${mudancas.join('\n')}\n`)
} else {
  falhar('usage: node progresso.mjs [relatorio|corrigir] [...]  (see the header of progresso.mjs)')
}
