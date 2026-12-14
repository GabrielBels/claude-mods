/**
 * The board's view of a repository: the REQs as they are on `main` (the source of truth), with the ones
 * each worktree changed on top, and the writes that move a REQ (its `**Status**`) or reorder it in its
 * column (its `**Rank**`). Nothing is committed: writes stay in the working copies for the owner to review.
 */

import { execFile } from 'node:child_process'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { promisify } from 'node:util'
import { idDoPrd, lerPrd } from './prds.mjs'
import {
  COLUNAS,
  NOMES,
  PRIORIDADES,
  bloqueioPendenteDe,
  escreverPrioridade,
  escreverRank,
  escreverStatus,
  idDoBreakdown,
  lerRequisitos,
  porRank,
  reqsAlterados,
  reqsDaBranch,
  secoes,
  sobrepor,
  textoDoStatus,
} from './requisitos.mjs'

/** Where dev-flow keeps requirements.md, newest layout first. */
export const REQUISITOS = ['docs/requirements.md', 'requirements.md', '.claude/requirements.md']
const BREAKDOWNS = 'docs/breakdowns/'
const PRDS = 'docs/prds/'

const executar = promisify(execFile)

/**
 * Runs git in `pasta` and returns stdout; a non-zero exit becomes an error with git's message.
 *
 * @param {string} pasta
 * @param {string[]} args
 */
export async function git(pasta, args) {
  try {
    const { stdout } = await executar('git', args, { cwd: pasta, maxBuffer: 64 * 1024 * 1024, windowsHide: true })

    return stdout
  } catch (erro) {
    const mensagem = /** @type {{ stderr?: string, message?: string }} */ (erro)
    throw new Error((mensagem.stderr ?? '').trim() || mensagem.message || `git ${args.join(' ')} failed`)
  }
}

/** @param {string} texto */
function linhas(texto) {
  return texto.split(/\r?\n/).filter(linha => linha !== '')
}

/** @param {string} pasta */
function normal(pasta) {
  return pasta.replace(/\\/g, '/').replace(/\/+$/, '')
}

/** @param {string} a @param {string} b */
export function mesmaPasta(a, b) {
  return normal(a).toLowerCase() === normal(b).toLowerCase()
}

/** The main checkout of the repository `pasta` belongs to, the same from any of its worktrees. @param {string} pasta */
export async function raizDoRepositorio(pasta) {
  const comum = await git(pasta, ['rev-parse', '--path-format=absolute', '--git-common-dir'])

  return normal(comum.trim()).replace(/\/\.git$/, '')
}

/** The worktree `pasta` is in (its top folder), or null outside a repository. @param {string} pasta */
async function worktreeDe(pasta) {
  try {
    return normal((await git(pasta, ['rev-parse', '--show-toplevel'])).trim())
  } catch {
    return null
  }
}

/**
 * The repository's worktrees, the main checkout first, without bare ones and ones gone from disk: the
 * folder and the branch or, with none, the folder's name.
 *
 * @param {string} raiz
 */
export async function listarWorktrees(raiz) {
  const listadas = []
  for (const bloco of (await git(raiz, ['worktree', 'list', '--porcelain'])).split(/\r?\n\r?\n/)) {
    const campos = linhas(bloco)
    const pasta = campos.find(campo => campo.startsWith('worktree '))?.slice('worktree '.length)
    if (pasta === undefined || campos.some(campo => campo === 'bare' || campo.startsWith('prunable'))) {
      continue
    }
    const ramo = campos.find(campo => campo.startsWith('branch '))?.slice('branch refs/heads/'.length)
    listadas.push({ pasta: normal(pasta), ramo: ramo ?? basename(pasta) })
  }

  return listadas
}

/**
 * What changes when worktree `pasta` changes: its HEAD and, for each requirements.md or breakdown not
 * yet committed, its git state and when it was saved.
 *
 * @param {string} pasta
 */
async function assinar(pasta) {
  const head = (await git(pasta, ['rev-parse', 'HEAD'])).trim()
  const status = await git(pasta, ['status', '--porcelain', '-z', '--untracked-files=all', '--', ...REQUISITOS, BREAKDOWNS])
  const alterados = await Promise.all(
    status
      .split('\0')
      .filter(entrada => entrada !== '')
      .map(async entrada => `${entrada}@${(await stat(`${pasta}/${entrada.slice(3)}`).catch(() => null))?.mtimeMs ?? 0}`),
  )

  return [head, ...alterados].join('\n')
}

/** A signature of `main` and every worktree, that changes when any of them changes, appears or goes. @param {string} raiz */
export async function assinatura(raiz) {
  const main = (await git(raiz, ['rev-parse', 'main']).catch(() => '')).trim()
  const listadas = await listarWorktrees(raiz).catch(() => [])
  const partes = await Promise.all(listadas.map(async ({ pasta }) => `${pasta}=${await assinar(pasta).catch(() => '?')}`))

  return [main, ...partes].join('\n')
}

/**
 * @typedef {import('./requisitos.mjs').Req} Req
 * @typedef {import('./prds.mjs').Prd} Prd
 * @typedef {{ pasta: string, ramo: string, reqs: string[] }} Copia
 * @typedef {{ raiz: string, commit: string | null, requisitos: string | null, reqs: Req[], prds: Prd[],
 *   copias: Copia[], daSessao: string | null, erro: string | null }} Repositorio
 */

/**
 * Reads one worktree: the REQs it changed since it left `main`'s `commit` (in requirements.md or in a
 * breakdown, committed or not) as they are in its working copy, and the ones its branch name cites.
 *
 * @param {{ pasta: string, ramo: string }} listada
 * @param {string} raiz
 * @param {string} commit
 * @param {string} requisitos
 * @param {Map<string, Promise<string>>} bases
 * @param {boolean} ehDaSessao
 */
async function lerCopia(listada, raiz, commit, requisitos, bases, ehDaSessao) {
  const { pasta, ramo } = listada
  const base = (await git(pasta, ['merge-base', 'HEAD', commit])).trim()
  if (!bases.has(base)) {
    bases.set(base, git(pasta, ['show', `${base}:${requisitos}`]).catch(() => ''))
  }
  const atual = await readFile(`${pasta}/${requisitos}`, 'utf8')
  const breakdownsAlterados = [
    ...linhas(await git(pasta, ['diff', '--name-only', base, '--', BREAKDOWNS])),
    ...linhas(await git(pasta, ['ls-files', '--others', '--exclude-standard', '--', BREAKDOWNS])),
  ]
  const alterados = new Set([
    ...reqsAlterados((await bases.get(base)) ?? '', atual),
    ...breakdownsAlterados.map(caminho => idDoBreakdown(caminho.slice(BREAKDOWNS.length))),
  ])
  const citados = new Set(reqsDaBranch(ramo))
  const nomes = await readdir(`${pasta}/${BREAKDOWNS}`).catch(() => [])
  const daCopia = lerRequisitos(atual, nomes)
  const principal = mesmaPasta(pasta, raiz)
  /** @param {Req} req */
  const comoDaCopia = req => ({ ...req, pasta, ramo, semCommit: principal })
  const salvo = (await stat(`${pasta}/${requisitos}`).catch(() => null))?.mtimeMs ?? 0

  return {
    copia: { pasta, ramo, reqs: daCopia.filter(req => alterados.has(req.id) || citados.has(req.id)).map(req => req.id) },
    reqs: daCopia.filter(req => alterados.has(req.id)).map(comoDaCopia),
    citados: ehDaSessao ? daCopia.filter(req => citados.has(req.id) && !alterados.has(req.id)).map(comoDaCopia) : [],
    daSessao: ehDaSessao,
    principalEmMain: principal && ramo === 'main',
    salvo,
  }
}

/** The PRDs of `docs/prds` as they are on `main`'s `commit`, by number. @param {string} raiz @param {string} commit */
async function lerPrds(raiz, commit) {
  const arquivos = linhas(await git(raiz, ['ls-tree', '--name-only', commit, '--', PRDS])).filter(
    arquivo => idDoPrd(arquivo.slice(PRDS.length)) !== null,
  )
  const prds = await Promise.all(arquivos.map(async arquivo => lerPrd(await git(raiz, ['show', `${commit}:${arquivo}`]), arquivo)))

  return /** @type {Prd[]} */ (prds.filter(prd => prd !== null)).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
}

/**
 * Reads the repository of `raiz`: the REQs on `main` from the first requirements.md it has, with the ones
 * each worktree changed on top (the one saved longest ago first, the one at `cwd` last, so its own work
 * shows), the branches working on each REQ, and the versions other worktrees wrote with another status.
 *
 * @param {string} raiz
 * @param {{ cwd?: string }} [opcoes]
 * @returns {Promise<Repositorio>}
 */
export async function lerRepositorio(raiz, opcoes = {}) {
  /** @type {Repositorio} */
  const vazio = { raiz, commit: null, requisitos: null, reqs: [], prds: [], copias: [], daSessao: null, erro: null }
  try {
    const commit = (await git(raiz, ['rev-parse', 'main'])).trim()
    const existentes = linhas(await git(raiz, ['ls-tree', '--name-only', commit, '--', ...REQUISITOS]))
    const requisitos = REQUISITOS.find(caminho => existentes.includes(caminho))
    if (requisitos === undefined) {
      return { ...vazio, commit, erro: 'main has no requirements.md in docs/, at the root or in .claude/.' }
    }
    const texto = await git(raiz, ['show', `${commit}:${requisitos}`])
    const breakdowns = linhas(await git(raiz, ['ls-tree', '--name-only', commit, '--', BREAKDOWNS]))
    const deMain = lerRequisitos(texto, breakdowns.map(caminho => caminho.slice(BREAKDOWNS.length)))
    const daSessao = opcoes.cwd === undefined ? null : await worktreeDe(opcoes.cwd)
    const listadas = await listarWorktrees(raiz).catch(() => [])
    const bases = new Map()
    const lidas = (
      await Promise.all(
        listadas.map(listada =>
          lerCopia(listada, raiz, commit, requisitos, bases, daSessao !== null && mesmaPasta(listada.pasta, daSessao)).catch(() => null),
        ),
      )
    )
      .filter(lida => lida !== null)
      .sort((a, b) => Number(a.daSessao) - Number(b.daSessao) || a.salvo - b.salvo)
    /** @type {Map<string, string[]>} */
    const trabalho = new Map()
    for (const lida of lidas.filter(candidata => !candidata.daSessao && !candidata.principalEmMain)) {
      for (const id of lida.copia.reqs) {
        trabalho.set(id, [...(trabalho.get(id) ?? []), lida.copia.ramo])
      }
    }
    const sessao = lidas.find(lida => lida.daSessao)
    const sobrepostos = [
      ...(sessao === undefined ? [] : [sessao.citados]),
      ...lidas.filter(lida => !lida.daSessao).map(lida => lida.reqs),
      ...(sessao === undefined ? [] : [sessao.reqs]),
    ].reduce((atuais, versoes) => sobrepor(atuais, versoes), deMain)
    /** @type {Map<string, Req[]>} */
    const versoes = new Map()
    for (const versao of lidas.flatMap(lida => lida.reqs)) {
      versoes.set(versao.id, [...(versoes.get(versao.id) ?? []), versao])
    }
    // Main is the source of truth of the columns and blockers: its last commit with what the main checkout
    // has not committed yet, for the owner to send. A worktree only takes a REQ from To do to In progress,
    // when it has it in progress, blocked or done: until main has them, those are work in progress. A REQ
    // that main does not have yet and a worktree puts in the Backlog stays there: it is never To do.
    const checkoutDaMain = lidas.find(lida => lida.principalEmMain)
    const daMain = checkoutDaMain === undefined ? deMain : sobrepor(deMain, checkoutDaMain.reqs)
    const naMain = new Map(daMain.map(req => [req.id, req]))
    const emTrabalho = new Set(['andamento', 'bloqueado', 'concluido'])
    const reqs = sobrepostos.map(req => {
      const principal = naMain.get(req.id)
      const situacaoNaMain = principal?.situacao ?? (req.situacao === 'backlog' ? 'backlog' : 'afazer')
      const situacao = situacaoNaMain === 'afazer' && emTrabalho.has(req.situacao) ? 'andamento' : situacaoNaMain

      return {
        ...req,
        situacao,
        status: situacao === req.situacao ? req.status : (principal?.status ?? null),
        bloqueioPendente: bloqueioPendenteDe(req, daMain),
        trabalho: (trabalho.get(req.id) ?? []).filter(ramo => ramo !== req.ramo),
        divergencias: (versoes.get(req.id) ?? [])
          .filter(versao => versao.pasta !== req.pasta && versao.situacao !== req.situacao)
          .map(versao => ({ ramo: versao.ramo ?? '', pasta: versao.pasta ?? '', situacao: versao.situacao, status: versao.status })),
      }
    })

    return {
      raiz,
      commit,
      requisitos,
      reqs,
      prds: await lerPrds(raiz, commit).catch(() => []),
      copias: lidas.map(lida => lida.copia),
      daSessao,
      erro: null,
    }
  } catch (erro) {
    return { ...vazio, erro: `Could not read main: ${erro instanceof Error ? erro.message : String(erro)}` }
  }
}

/**
 * The markdown of REQ `id`'s section, from where the board reads it: the worktree that changed it, or `main`.
 *
 * @param {Repositorio} repositorio
 * @param {string} id
 */
export async function secaoDe(repositorio, id) {
  const req = repositorio.reqs.find(candidato => candidato.id === id)
  if (req === undefined || repositorio.requisitos === null || repositorio.commit === null) {
    return null
  }
  const texto =
    req.pasta === null
      ? await git(repositorio.raiz, ['show', `${repositorio.commit}:${repositorio.requisitos}`])
      : await readFile(`${req.pasta}/${repositorio.requisitos}`, 'utf8')

  return secoes(texto).get(id) ?? null
}

/** Today in local time, as `YYYY-MM-DD`. */
function hoje() {
  const data = new Date()
  const dois = (/** @type {number} */ numero) => String(numero).padStart(2, '0')

  return `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`
}

/**
 * Where a write about `req` goes. From the board (`quem: 'quadro'`), where the REQ is being worked: the
 * worktree it was read from, or the main checkout. From an agent (`quem: 'agente'`), the worktree the
 * agent runs in, so the change travels with its branch; outside one, as the board.
 *
 * @param {Repositorio} repositorio
 * @param {Req} req
 * @param {'quadro' | 'agente'} quem
 */
function pastaDaEscrita(repositorio, req, quem) {
  return (quem === 'agente' ? (repositorio.daSessao ?? req.pasta) : req.pasta) ?? repositorio.raiz
}

/**
 * Moves REQ `id` to column `para` by writing its `**Status**` (with `motivo`, when given), without
 * committing. From the board, in main's working copy (the main checkout, for the owner to send), the
 * worktree the REQ is read from and the worktrees that disagree with it, so none keeps it in another
 * column; from an agent, in its worktree. A copy already in `para` is left as is. Rereads the repository
 * first.
 *
 * @param {string} raiz
 * @param {string} id
 * @param {import('./requisitos.mjs').Situacao} para
 * @param {{ motivo?: string | null, quem?: 'quadro' | 'agente', cwd?: string }} [opcoes]
 */
export async function mover(raiz, id, para, opcoes = {}) {
  const quem = opcoes.quem ?? 'quadro'
  const repositorio = await lerRepositorio(raiz, { cwd: opcoes.cwd })
  if (repositorio.erro !== null || repositorio.requisitos === null) {
    return { ok: false, mensagem: `Did not move ${id}: ${repositorio.erro ?? 'no requirements.md on main.'}` }
  }
  const req = repositorio.reqs.find(candidato => candidato.id === id)
  if (req === undefined) {
    return { ok: false, mensagem: `Did not move ${id}: it is not in requirements.md.` }
  }
  const pastas = (
    quem === 'quadro'
      ? [repositorio.raiz, ...(req.pasta === null ? [] : [req.pasta]), ...req.divergencias.map(versao => versao.pasta)]
      : [pastaDaEscrita(repositorio, req, quem)]
  ).filter((pasta, indice, todas) => todas.findIndex(outra => mesmaPasta(outra, pasta)) === indice)
  const status = textoDoStatus(para, hoje(), opcoes.motivo)
  const escritas = []
  for (const pasta of pastas) {
    const caminho = `${pasta}/${repositorio.requisitos}`
    const texto = await readFile(caminho, 'utf8')
    const naCopia = lerRequisitos(texto, []).find(candidato => candidato.id === id)
    // From the board, a copy without the REQ (main, for a REQ only a worktree has) is skipped.
    if (naCopia === undefined && quem === 'quadro') continue
    if (naCopia?.situacao === para) continue
    const novo = escreverStatus(texto, id, status)
    if (novo === null) {
      return { ok: false, mensagem: `Did not move ${id}: its section is not in ${caminho}.` }
    }
    escritas.push({ caminho, texto: novo })
  }
  if (escritas.length === 0) {
    return { ok: true, mudou: false, mensagem: `${id} is already in ${NOMES[para]}.` }
  }
  for (const escrita of escritas) {
    await writeFile(escrita.caminho, escrita.texto)
  }
  const caminhos = escritas.map(escrita => escrita.caminho).join(' and ')

  return {
    ok: true,
    mudou: true,
    mensagem:
      req.situacao === para
        ? `${id} stays in ${NOMES[para]} in every worktree; wrote ${caminhos}, not committed.`
        : `${id} moved from ${NOMES[req.situacao]} to ${NOMES[para]} in ${caminhos}, not committed.`,
  }
}

/**
 * Puts REQ `id` at `posicao` in column `para` by `**Rank**`, as Jira ranks a board: the column's cards in
 * board order, with it in the new place, get Ranks 10 apart from the first to the last that needs one
 * (it, or the last already ranked after it), and only the ones that change are written, each where a
 * move would write its Status. Unranked cards after the new place stay as they are: they already come
 * after every ranked one. With `grupo` (the cards of the board cell it was dropped in, such as an epic's
 * lane), only those cards are ranked, so the cards of other lanes keep their order and their files.
 * Returns null when the order does not change.
 *
 * @param {string} raiz
 * @param {string} id
 * @param {import('./requisitos.mjs').Situacao} para
 * @param {{ antes: string | null, depois: string | null, grupo?: string[] }} posicao
 * @param {{ quem?: 'quadro' | 'agente', cwd?: string }} [opcoes]
 */
export async function ordenar(raiz, id, para, posicao, opcoes = {}) {
  const repositorio = await lerRepositorio(raiz, { cwd: opcoes.cwd })
  if (repositorio.erro !== null || repositorio.requisitos === null) {
    return null
  }
  const noGrupo = posicao.grupo === undefined ? null : new Set([...posicao.grupo, id])
  const coluna = repositorio.reqs.filter(req => req.situacao === para && (noGrupo === null || noGrupo.has(req.id))).sort(porRank)
  const movido = coluna.find(req => req.id === id)
  if (movido === undefined) {
    return null
  }
  const outros = coluna.filter(req => req.id !== id)
  const depois = posicao.depois === null ? -1 : outros.findIndex(req => req.id === posicao.depois)
  const antes = posicao.antes === null ? -1 : outros.findIndex(req => req.id === posicao.antes)
  const lugar = depois >= 0 ? depois + 1 : antes >= 0 ? antes : outros.length
  const ordem = [...outros.slice(0, lugar), movido, ...outros.slice(lugar)]
  if (ordem.every((req, indice) => req === coluna[indice])) {
    return null
  }
  const ultimoComRank = ordem.reduce((ultimo, req, indice) => (req.rank === null ? ultimo : indice), -1)
  /** @type {Map<string, { id: string, rank: number }[]>} */
  const porArquivo = new Map()
  ordem.slice(0, Math.max(lugar, ultimoComRank) + 1).forEach((req, indice) => {
    const rank = (indice + 1) * 10
    if (req.rank !== rank) {
      const caminho = `${pastaDaEscrita(repositorio, req, opcoes.quem ?? 'quadro')}/${repositorio.requisitos}`
      porArquivo.set(caminho, [...(porArquivo.get(caminho) ?? []), { id: req.id, rank }])
    }
  })
  for (const [caminho, mudancas] of porArquivo) {
    let texto = await readFile(caminho, 'utf8')
    for (const { id: alvo, rank } of mudancas) {
      const novo = escreverRank(texto, alvo, rank)
      if (novo === null) {
        return { ok: false, mensagem: `Did not reorder ${id}: ${alvo}'s section is not in ${caminho}.` }
      }
      texto = novo
    }
    await writeFile(caminho, texto)
  }

  return {
    ok: true,
    mensagem: `${id} is now ${lugar + 1} of ${ordem.length} in ${NOMES[para]}; Rank written to ${[...porArquivo.keys()].join(' and ')}, not committed.`,
  }
}

/**
 * Sets REQ `id`'s `**Priority**` to `prioridade`, in its working copy (where a move would write its
 * Status), without committing. Rereads the repository first.
 *
 * @param {string} raiz
 * @param {string} id
 * @param {string} prioridade
 * @param {{ quem?: 'quadro' | 'agente', cwd?: string }} [opcoes]
 */
export async function priorizar(raiz, id, prioridade, opcoes = {}) {
  const repositorio = await lerRepositorio(raiz, { cwd: opcoes.cwd })
  if (repositorio.erro !== null || repositorio.requisitos === null) {
    return { ok: false, mensagem: `Did not change ${id}'s priority: ${repositorio.erro ?? 'no requirements.md on main.'}` }
  }
  const req = repositorio.reqs.find(candidato => candidato.id === id)
  if (req === undefined) {
    return { ok: false, mensagem: `Did not change ${id}'s priority: it is not in requirements.md.` }
  }
  if ((req.prioridade ?? '').trim().toLowerCase() === prioridade.toLowerCase()) {
    return { ok: true, mudou: false, mensagem: `${id} is already ${prioridade}.` }
  }
  const caminho = `${pastaDaEscrita(repositorio, req, opcoes.quem ?? 'quadro')}/${repositorio.requisitos}`
  const novo = escreverPrioridade(await readFile(caminho, 'utf8'), id, prioridade)
  if (novo === null) {
    return { ok: false, mensagem: `Did not change ${id}'s priority: its section is not in ${caminho}.` }
  }
  await writeFile(caminho, novo)

  return { ok: true, mudou: true, mensagem: `${id}'s priority went from ${req.prioridade ?? 'none'} to ${prioridade} in ${caminho}, not committed.` }
}

export { COLUNAS, NOMES, PRIORIDADES }
