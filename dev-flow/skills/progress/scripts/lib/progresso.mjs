/**
 * The pure part of dev-flow:progress. From the REQs the board reads (board/lib/requisitos.mjs), their
 * breakdowns and what landed on main, it works out what blocks each open REQ, the waves of REQs that can
 * run in parallel, their order, and the REQs whose marking in requirements.md does not match their real
 * state, with the fixes it can write.
 */

import { escreverStatus, idsDeReq, textoDoStatus } from '../../../../board/lib/requisitos.mjs'

/** @typedef {import('../../../../board/lib/requisitos.mjs').Req} Req */
/** @typedef {import('../../../../board/lib/requisitos.mjs').Situacao} Situacao */

/**
 * @typedef {{
 *   status: string | null, proximaAcao: string | null, bloqueadoPor: string | null, bloqueia: string[],
 *   arquivos: string[], migration: boolean, caixasAbertas: number, caixasFeitas: number, caixasCorrigiveis: number,
 * }} Breakdown
 * @typedef {{ id: string, fonte: string }} Bloqueador
 * @typedef {{ data: string, assunto: string }} Entrega
 */

/** The orders a wave can follow. */
export const ORDENS = /** @type {const} */ (['numero', 'rank', 'prioridade', 'desbloqueio'])

/** A Status the board's way: its column phrase and a date, like `Completed on 2026-11-05.` or `Blocked since 2026-11-05: reason.` */
const STATUS_CANONICO = /^(Backlog since|To do since|In progress since|Blocked since|Completed on|Cancelled on) \d{4}-\d{2}-\d{2}\b/
const STATUS_CONCLUIDO = /^\**\s*(completed?\b|done\b|resolved\b|delivered\b|merged\b|conclu)/i
const DATA = /\b(\d{4}-\d{2}-\d{2})\b/
const CAIXA_ABERTA = /^(\s*[-*]\s+)\[ \]/
const CAIXA = /^\s*[-*]\s+\[([ xX])\]/
const NAO_BLOQUEIA = /\bnot (?:a |an )?block|\bnot blocking|\bnão (?:é )?(?:um )?bloque|\bnão bloqueia/i
/** Breakdown sections whose boxes a fix never checks: they are the owner's, or still open by nature. */
const SECAO_DO_DONO = /owner|dono|release|follow-?up|question|pergunta|pendente|open item/i

/**
 * What progress needs from a breakdown: its durable-state header (`> Status:`, `> Next action:`), the
 * `**Blocked by**` and `**Blocks**` lines, the files its tasks name and its checkboxes, outside code blocks.
 *
 * @param {string} texto
 * @returns {Breakdown}
 */
export function lerBreakdown(texto) {
  /** @type {Breakdown} */
  const breakdown = { status: null, proximaAcao: null, bloqueadoPor: null, bloqueia: [], arquivos: [], migration: false, caixasAbertas: 0, caixasFeitas: 0, caixasCorrigiveis: 0 }
  const arquivos = new Set()
  let secao = ''
  let emCodigo = false
  for (const linha of texto.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(linha)) {
      emCodigo = !emCodigo
      continue
    }
    if (emCodigo) continue
    if (/^#{1,6}\s/.test(linha)) {
      secao = linha
      continue
    }
    const cabecalho = /^>\s*(Status|Next action)\s*:\s*(.+?)\s*$/i.exec(linha)
    if (cabecalho !== null) {
      if (/^status$/i.test(cabecalho[1] ?? '')) breakdown.status ??= cabecalho[2] ?? null
      else breakdown.proximaAcao ??= cabecalho[2] ?? null
      continue
    }
    const [antesDoBloqueia, depoisDoBloqueia] = linha.split(/\*\*Blocks\*\*\s*:/i)
    const bloqueado = /^\s*(?:[-*]\s+)?\*\*Blocked by\*\*\s*:\s*(.+?)\s*$/i.exec(antesDoBloqueia ?? '')
    if (bloqueado !== null) breakdown.bloqueadoPor ??= bloqueado[1] ?? null
    if (depoisDoBloqueia !== undefined) {
      const primeiraFrase = depoisDoBloqueia.split(/[.;](?:\s|$)/)[0] ?? ''
      breakdown.bloqueia.push(...idsDeReq(primeiraFrase).filter(id => !breakdown.bloqueia.includes(id)))
    }
    if (/^\s*(?:[-*]\s+)?\*\*Files\*\*/i.test(linha)) {
      for (const arquivo of arquivosCitados(linha)) arquivos.add(arquivo)
      if (/migration/i.test(linha)) breakdown.migration = true
    }
    const caixa = CAIXA.exec(linha)
    if (caixa !== null) {
      if (caixa[1] === ' ') {
        breakdown.caixasAbertas += 1
        if (!SECAO_DO_DONO.test(secao)) breakdown.caixasCorrigiveis += 1
      } else {
        breakdown.caixasFeitas += 1
      }
    }
  }
  breakdown.arquivos = [...arquivos]

  return breakdown
}

/**
 * The file paths a `**Files**` line names in backticks, without line numbers or notes: `Index.cshtml` from
 * `` `Index.cshtml:76-86` ``, and `Pages/Index.cshtml` from `` `Pages/Index.cshtml` (`:116-126`) ``.
 *
 * @param {string} linha
 */
export function arquivosCitados(linha) {
  return [...linha.matchAll(/`([^`]+)`/g)]
    .map(citacao => (citacao[1] ?? '').trim().replace(/:\d.*$/, '').replace(/\(.*$/, '').replace(/[.,;]+$/, ''))
    .filter(caminho => /^[\w@~./-]+$/.test(caminho) && /\.[A-Za-z0-9]+$|\/$/.test(caminho) && !/^\.?\//.test(caminho))
}

/** True when an approved breakdown header says so (`> Status: Approved`). @param {Breakdown | null} breakdown */
export function aprovado(breakdown) {
  return breakdown !== null && /^approved|^aprovad/i.test(breakdown.status ?? '')
}

/**
 * The REQs that block `req`, each with where that came from: its `**Blocked by**` in requirements.md, the
 * `Blocked by …` of its breakdown's `Next action` (or, when the breakdown has no durable-state header,
 * the sentences of its `**Blocked by**` line that do not say the REQ is not a blocker), and the other
 * breakdowns whose `**Blocks**` names it. `ignorar` holds the pairs `REQ-A:REQ-B` the owner ruled out.
 *
 * @param {Req} req
 * @param {Map<string, Breakdown>} breakdowns
 * @param {Set<string>} [ignorar]
 * @returns {Bloqueador[]}
 */
export function bloqueadoresDe(req, breakdowns, ignorar = new Set()) {
  /** @type {Bloqueador[]} */
  const bloqueadores = []
  const somar = (/** @type {string[]} */ ids, /** @type {string} */ fonte) => {
    for (const id of ids) {
      if (id !== req.id && !ignorar.has(`${req.id}:${id}`) && !bloqueadores.some(outro => outro.id === id)) bloqueadores.push({ id, fonte })
    }
  }
  somar(idsDeReq(req.bloqueadoPor ?? ''), 'requirements.md')
  const proprio = breakdowns.get(req.id) ?? null
  if (proprio !== null) {
    if (proprio.proximaAcao !== null) {
      const bloqueio = /blocked by\s+(.+?)(?:[;.](?:\s|$)|$)/i.exec(proprio.proximaAcao)
      somar(idsDeReq(bloqueio?.[1] ?? ''), 'breakdown (Next action)')
    } else if (proprio.bloqueadoPor !== null) {
      const frases = proprio.bloqueadoPor.split(/(?<=[.;])\s+/).filter(frase => !NAO_BLOQUEIA.test(frase))
      somar(frases.flatMap(frase => idsDeReq(frase)), 'breakdown (Blocked by)')
    }
  }
  for (const [id, outro] of breakdowns) {
    if (id !== req.id && outro.bloqueia.includes(req.id)) somar([id], `breakdown de ${id} (Blocks)`)
  }

  return bloqueadores
}

/** @param {Req} req */
const fechado = req => req.situacao === 'concluido' || req.situacao === 'cancelado'

/** A REQ to implement now or being implemented: neither closed nor in the Backlog, which holds future ideas. @param {Req} req */
export const naFila = req => !fechado(req) && req.situacao !== 'backlog'

/**
 * The waves of the queued REQs (see `naFila`): wave 1 can start now (every blocker done or cancelled), wave n waits only for
 * REQs of earlier waves. A REQ in progress takes its wave too, so what it blocks lands in the next one. A
 * REQ blocked outside the board (Status blocked with no open REQ to wait for, or a blocker missing from
 * requirements.md), and whatever waits for it, has no wave; neither has a REQ in a dependency cycle, a
 * REQ in the Backlog or whatever waits for one.
 *
 * @param {Req[]} reqs
 * @param {Map<string, Bloqueador[]>} bloqueadores
 * @returns {{ nivel: Map<string, number>, externos: Map<string, string>, ciclos: string[][] }}
 */
export function calcularOndas(reqs, bloqueadores) {
  const porId = new Map(reqs.map(req => [req.id, req]))
  /** @type {Map<string, number>} */
  const nivel = new Map()
  /** @type {Map<string, string>} */
  const externos = new Map()
  /** @type {string[][]} */
  const ciclos = []
  /** @type {Set<string>} */
  const visitando = new Set()

  /** @param {string} id @param {string[]} caminho @returns {number | null} */
  const visitar = (id, caminho) => {
    if (nivel.has(id)) return nivel.get(id) ?? null
    if (externos.has(id)) return null
    if (visitando.has(id)) {
      const ciclo = caminho.slice(caminho.indexOf(id))
      if (!ciclos.some(outro => outro.length === ciclo.length && outro.every(membro => ciclo.includes(membro)))) ciclos.push(ciclo)
      return null
    }
    const req = porId.get(id)
    if (req === undefined) {
      externos.set(id, 'não está no requirements.md')
      return null
    }
    const abertos = (bloqueadores.get(id) ?? []).filter(bloqueador => {
      const outro = porId.get(bloqueador.id)
      return outro === undefined || !fechado(outro)
    })
    if (req.situacao === 'backlog') {
      externos.set(id, 'no backlog')
      return null
    }
    if (req.situacao === 'bloqueado' && abertos.length === 0) {
      externos.set(id, req.status ?? 'bloqueado fora do board')
      return null
    }
    visitando.add(id)
    let maior = 0
    let semOnda = null
    for (const bloqueador of abertos) {
      const dele = visitar(bloqueador.id, [...caminho, id])
      if (dele === null) {
        semOnda ??= bloqueador.id
      } else {
        maior = Math.max(maior, dele)
      }
    }
    visitando.delete(id)
    if (semOnda !== null) {
      const noBacklog = porId.get(semOnda)?.situacao === 'backlog' ? ', no backlog' : ''
      if (!ciclos.some(ciclo => ciclo.includes(id))) externos.set(id, `espera ${semOnda}${noBacklog}`)
      return null
    }
    nivel.set(id, maior + 1)

    return maior + 1
  }

  for (const req of reqs.filter(naFila)) visitar(req.id, [])

  return { nivel, externos, ciclos }
}

/**
 * How many queued REQs wait, directly or not, for each queued REQ.
 *
 * @param {Req[]} reqs
 * @param {Map<string, Bloqueador[]>} bloqueadores
 */
export function quantosDesbloqueia(reqs, bloqueadores) {
  const abertos = reqs.filter(naFila).map(req => req.id)
  /** @type {Map<string, string[]>} */
  const esperam = new Map()
  for (const id of abertos) {
    for (const bloqueador of bloqueadores.get(id) ?? []) esperam.set(bloqueador.id, [...(esperam.get(bloqueador.id) ?? []), id])
  }
  /** @type {Map<string, string[]>} */
  const resultado = new Map()
  for (const id of abertos) {
    const vistos = new Set()
    const fila = [...(esperam.get(id) ?? [])]
    while (fila.length > 0) {
      const proximo = fila.shift() ?? ''
      if (proximo === id || vistos.has(proximo)) continue
      vistos.add(proximo)
      fila.push(...(esperam.get(proximo) ?? []))
    }
    resultado.set(id, [...vistos])
  }

  return resultado
}

/** `REQ-074A` → [74, 'A']. @param {string} id @returns {[number, string]} */
function numeroDe(id) {
  const partes = /^REQ-(\d+)(.*)$/i.exec(id)

  return [Number(partes?.[1] ?? Number.MAX_SAFE_INTEGER), (partes?.[2] ?? '').toUpperCase()]
}

/** @param {string} a @param {string} b */
function porNumero(a, b) {
  const [na, sa] = numeroDe(a)
  const [nb, sb] = numeroDe(b)

  return na - nb || sa.localeCompare(sb)
}

/** @param {string | null} prioridade */
function pesoDaPrioridade(prioridade) {
  if (/^\s*(high|alta|critical|crítica)/i.test(prioridade ?? '')) return 0
  if (/^\s*(medium|média|media)/i.test(prioridade ?? '')) return 1
  if (/^\s*(low|baixa)/i.test(prioridade ?? '')) return 2

  return 3
}

/** @param {number | null} rank */
const pesoDoRank = rank => rank ?? Number.MAX_SAFE_INTEGER

/**
 * Sorts REQs by one of the four orders: `numero` (ascending ID), `rank` (the board's Rank, then priority),
 * `prioridade` (High to Low, then Rank) or `desbloqueio` (the most open REQs waiting for it, then Rank);
 * every tie ends in the ID.
 *
 * @param {Req[]} reqs
 * @param {typeof ORDENS[number]} ordem
 * @param {Map<string, string[]>} desbloqueia
 */
export function ordenar(reqs, ordem, desbloqueia) {
  const criterios = {
    numero: [],
    rank: [(/** @type {Req} */ a, /** @type {Req} */ b) => pesoDoRank(a.rank) - pesoDoRank(b.rank), (/** @type {Req} */ a, /** @type {Req} */ b) => pesoDaPrioridade(a.prioridade) - pesoDaPrioridade(b.prioridade)],
    prioridade: [(/** @type {Req} */ a, /** @type {Req} */ b) => pesoDaPrioridade(a.prioridade) - pesoDaPrioridade(b.prioridade), (/** @type {Req} */ a, /** @type {Req} */ b) => pesoDoRank(a.rank) - pesoDoRank(b.rank)],
    desbloqueio: [
      (/** @type {Req} */ a, /** @type {Req} */ b) => (desbloqueia.get(b.id)?.length ?? 0) - (desbloqueia.get(a.id)?.length ?? 0),
      (/** @type {Req} */ a, /** @type {Req} */ b) => pesoDoRank(a.rank) - pesoDoRank(b.rank),
    ],
  }[ordem]

  return [...reqs].sort((a, b) => {
    for (const criterio of criterios) {
      const diferenca = criterio(a, b)
      if (diferenca !== 0) return diferenca
    }
    return porNumero(a.id, b.id)
  })
}

/** True when two cited paths are the same file: equal, or the longer ends in the shorter, when the shorter has a folder. @param {string} a @param {string} b */
function mesmoArquivo(a, b) {
  const [curto, longo] = a.length <= b.length ? [a, b] : [b, a]

  return curto === longo || (curto.includes('/') && longo.endsWith(`/${curto}`))
}

/**
 * The pairs of REQs of one wave whose breakdowns name the same files, or that both add a migration. Only a
 * warning: REQs of one wave run in parallel and the second to merge rebases.
 *
 * @param {string[]} ids
 * @param {Map<string, Breakdown>} breakdowns
 */
export function sobreposicoes(ids, breakdowns) {
  /** @type {{ a: string, b: string, arquivos: string[], migrations: boolean }[]} */
  const pares = []
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const a = breakdowns.get(ids[i] ?? '')
      const b = breakdowns.get(ids[j] ?? '')
      if (a === undefined || b === undefined) continue
      const arquivos = a.arquivos.filter(arquivo => b.arquivos.some(outro => mesmoArquivo(arquivo, outro)))
      const migrations = a.migration && b.migration
      if (arquivos.length > 0 || migrations) pares.push({ a: ids[i] ?? '', b: ids[j] ?? '', arquivos, migrations })
    }
  }

  return pares
}

/**
 * The latest date each REQ shows up in main's history, from `git log --format=%as%x09%s` lines: the date
 * of the newest commit whose subject cites it.
 *
 * @param {string} log
 */
export function datasPorReq(log) {
  /** @type {Map<string, string>} */
  const datas = new Map()
  for (const linha of log.split(/\r?\n/)) {
    const [data, assunto] = linha.split('\t')
    if (data === undefined || assunto === undefined) continue
    for (const id of [...idsDeReq(assunto), ...idsDeRamo(assunto)]) {
      if ((datas.get(id) ?? '') < data) datas.set(id, data)
    }
  }

  return datas
}

/**
 * What landed on main for each REQ, from `git log --format=%as%x09%s` lines of main's whole history: merges
 * whose source branch cites it and squashed PRs (`(#123)`) that cite it, outside breakdown branches; the
 * newest one per REQ. A merge's target (`… into feat/req-7`) is a sync, not a delivery.
 *
 * @param {string} log
 */
export function entregasPorReq(log) {
  /** @type {Map<string, Entrega>} */
  const entregas = new Map()
  for (const linha of log.split(/\r?\n/)) {
    const [data, assunto] = linha.split('\t')
    if (data === undefined || assunto === undefined || /breakdown/i.test(assunto)) continue
    const origem = /^Merge pull request #\d+ from (\S+)/i.exec(assunto)?.[1] ?? /^Merge (?:remote-tracking )?branch '([^']+)'/i.exec(assunto)?.[1] ?? null
    const ids = origem !== null ? idsDeRamo(origem) : /^Merge /i.test(assunto) ? [] : /\(#\d+\)\s*$/.test(assunto) ? idsDeReq(assunto) : []
    for (const id of ids) {
      if ((entregas.get(id)?.data ?? '') < data) entregas.set(id, { data, assunto })
    }
  }

  return entregas
}

/** The REQs a branch name in a merge subject cites, like `REQ-186` in `from x/feat/req-186-visual`. @param {string} texto */
function idsDeRamo(texto) {
  return [...texto.matchAll(/(?:^|[^A-Za-z0-9])req-?(\d+[A-Za-z]?)(?![A-Za-z0-9])/gi)].map(citacao => `REQ-${(citacao[1] ?? '').toUpperCase()}`)
}

/**
 * The REQs whose marking in requirements.md does not match their state, by kind:
 * - `semStatus`: every box checked and no `**Status**` line;
 * - `foraDoFormato`: a Status the board reads, but not in the format it writes (`Done`, `Merged on …`, `Open on …`);
 * - `concluidoComCaixasAbertas`: the Status says done and some boxes are open;
 * - `caixasCompletasStatusAberto`: every box checked and the Status says to do, in progress or blocked;
 * - `breakdownComCaixasAbertas`: done, and its breakdown still has open boxes outside the owner's sections;
 * - `talvezConcluido`: queued, but a merge or PR that cites it landed on main;
 * - `divergencias`: a worktree has it in another column.
 *
 * @param {Req[]} reqs
 * @param {Map<string, Breakdown>} breakdowns
 * @param {Map<string, Entrega>} entregas
 */
export function problemasDeMarcacao(reqs, breakdowns, entregas) {
  const tudoMarcado = (/** @type {Req} */ req) => req.criteriosTotal > 0 && req.criteriosFeitos === req.criteriosTotal

  return {
    semStatus: reqs.filter(req => req.status === null && req.situacao === 'concluido').map(req => req.id),
    foraDoFormato: reqs.filter(req => req.status !== null && !STATUS_CANONICO.test(req.status)).map(req => ({ id: req.id, situacao: req.situacao, status: resumir(req.status ?? '') })),
    concluidoComCaixasAbertas: reqs
      .filter(req => req.status !== null && STATUS_CONCLUIDO.test(req.status) && req.criteriosFeitos < req.criteriosTotal)
      .map(req => ({ id: req.id, criterios: `${req.criteriosFeitos}/${req.criteriosTotal}` })),
    caixasCompletasStatusAberto: reqs
      .filter(req => tudoMarcado(req) && req.status !== null && ['afazer', 'andamento', 'bloqueado'].includes(req.situacao))
      .map(req => ({ id: req.id, status: resumir(req.status ?? '') })),
    breakdownComCaixasAbertas: reqs
      .filter(req => req.situacao === 'concluido' && (breakdowns.get(req.id)?.caixasCorrigiveis ?? 0) > 0)
      .map(req => ({ id: req.id, abertas: breakdowns.get(req.id)?.caixasAbertas ?? 0, corrigiveis: breakdowns.get(req.id)?.caixasCorrigiveis ?? 0 })),
    talvezConcluido: reqs.filter(req => naFila(req) && entregas.has(req.id)).map(req => ({ id: req.id, situacao: req.situacao, ...entregas.get(req.id) })),
    divergencias: reqs
      .filter(req => req.divergencias.length > 0)
      .map(req => ({ id: req.id, naMain: req.situacao, copias: req.divergencias.map(copia => `${copia.ramo}: ${copia.situacao}`) })),
  }
}

/** @param {string} texto */
function resumir(texto) {
  const limpo = texto.replace(/\s+/g, ' ').trim()

  return limpo.length > 80 ? `${limpo.slice(0, 77)}...` : limpo
}

/** The fix kinds `corrigir` applies, by the name the CLI takes. */
export const TIPOS_DE_CORRECAO = /** @type {const} */ (['sem-status', 'fora-do-formato', 'breakdown'])

/**
 * The requirements.md with the Status of each REQ in `ids` written in the board's format: `Completed on`
 * for a REQ done by its boxes with no Status, and the same column in canonical form for a Status out of
 * format (the old text stays below as `- Before: …`). The date comes from the old Status, else from main's
 * history (`datas`), else today, saying so. Returns the new text and one line per change.
 *
 * @param {string} texto
 * @param {Req[]} reqs
 * @param {Set<string>} ids
 * @param {Map<string, string>} datas
 * @param {string} hoje
 */
export function corrigirStatus(texto, reqs, ids, datas, hoje) {
  const mudancas = []
  let novo = texto
  for (const req of reqs.filter(candidato => ids.has(candidato.id))) {
    const daAntiga = DATA.exec(req.status ?? '')?.[1] ?? null
    const doHistorico = datas.get(req.id) ?? null
    const data = daAntiga ?? doHistorico ?? hoje
    let motivo = null
    if (daAntiga === null && doHistorico === null) {
      motivo = `completion date unknown, recorded on ${hoje}`
    } else if (req.status === null) {
      motivo = 'date of the last commit on main that cites it'
    } else if (['backlog', 'andamento', 'bloqueado'].includes(req.situacao)) {
      const resto = (req.status ?? '').split(DATA)[2] ?? ''
      motivo = resto.replace(/^[\s,;:.)-]+/, '').trim() || null
    }
    const status = textoDoStatus(req.situacao, data, motivo)
    const escrito = escreverStatus(novo, req.id, status)
    if (escrito !== null && escrito !== novo) {
      novo = escrito
      mudancas.push(`${req.id}: **Status**: ${status}`)
    }
  }

  return { texto: novo, mudancas }
}

/**
 * A breakdown with its open boxes checked, except those in sections that are the owner's (owner
 * operations, release, follow-ups, open questions), outside code blocks.
 *
 * @param {string} texto
 */
export function marcarCaixasDoBreakdown(texto) {
  const fim = texto.includes('\r\n') ? '\r\n' : '\n'
  let secao = ''
  let emCodigo = false
  let marcadas = 0
  const linhas = texto.split(/\r?\n/).map(linha => {
    if (/^\s*(```|~~~)/.test(linha)) emCodigo = !emCodigo
    if (emCodigo) return linha
    if (/^#{1,6}\s/.test(linha)) secao = linha
    if (CAIXA_ABERTA.test(linha) && !SECAO_DO_DONO.test(secao)) {
      marcadas += 1
      return linha.replace(CAIXA_ABERTA, '$1[x]')
    }
    return linha
  })

  return { texto: linhas.join(fim), marcadas }
}
