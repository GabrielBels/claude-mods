/**
 * Reads and writes the REQ entries of a dev-flow requirements.md (skills/_shared/requirements-format.md):
 * `## [REQ-XXX] Title` sections with `**Field**: value` lines and `- [ ]` acceptance criteria.
 */

const CABECALHO_REQ = /^##\s+\[(REQ-[0-9A-Za-z]+)\]\s*(.*?)\s*$/
const FIM_DE_SECAO = /^#{1,2}\s/
const CAMPO = /^\*\*([^*]+?)\*\*\s*:\s*(.*?)\s*$/
const PRD = /(?:^|[^A-Za-z0-9])(PRD-\d+[A-Za-z]?)(?![A-Za-z0-9])/gi
const CRITERIO = /^\s*[-*]\s+\[([ xX])\]/
const BREAKDOWN = /^(REQ-\d+[A-Za-z]?)(?:-[^/]*)?-breakdown\.md$/i
const BACKLOG = /^\**\s*backlog\b/i
const CONCLUIDO = /^\**\s*(completed?\b|done\b|resolved\b|delivered\b|conclu)/i
const EM_ANDAMENTO = /^\**\s*(in progress|em andamento|implemented|implementad|partial)/i
const BLOQUEADO = /^\**\s*(blocked|bloquead|on hold|em espera)/i
const CANCELADO = /^\**\s*cancel/i
const A_FAZER = /^\**\s*(to do\b|todo\b|a fazer\b|not started)/i

/** The board's columns, in order. */
export const COLUNAS = /** @type {const} */ (['backlog', 'afazer', 'andamento', 'bloqueado', 'concluido', 'cancelado'])

/** What each column is called on the board. */
export const NOMES = { backlog: 'Backlog', afazer: 'A fazer', andamento: 'Em andamento', bloqueado: 'Bloqueados', concluido: 'Concluídos', cancelado: 'Cancelados' }

/** How the `**Status**` written when a REQ moves to each column starts; each one matches that column's rule. */
const STATUS_DA_COLUNA = {
  backlog: 'Backlog since',
  afazer: 'To do since',
  andamento: 'In progress since',
  bloqueado: 'Blocked since',
  concluido: 'Completed on',
  cancelado: 'Cancelled on',
}

/**
 * @typedef {'backlog' | 'afazer' | 'andamento' | 'bloqueado' | 'concluido' | 'cancelado'} Situacao
 * @typedef {{
 *   id: string, titulo: string, status: string | null, situacao: Situacao,
 *   criteriosFeitos: number, criteriosTotal: number, breakdown: string | null,
 *   prioridade: string | null, prds: string[], bloqueadoPor: string | null, bloqueioPendente: string | null, rank: number | null,
 *   pasta: string | null, ramo: string | null, semCommit: boolean, trabalho: string[],
 *   divergencias: { ramo: string, pasta: string, situacao: Situacao, status: string | null }[],
 * }} Req
 */

/**
 * The REQs of a requirements.md, newest first: the first `**Status**`, `**Priority**`, `**Source**` (the
 * PRDs it cites), `**Blocked by**` and `**Rank**` of each section and its checkboxes, outside code
 * blocks, each linked to its breakdown among `arquivos` (names in `docs/breakdowns`).
 *
 * @param {string} texto
 * @param {string[]} arquivos
 * @returns {Req[]}
 */
export function lerRequisitos(texto, arquivos) {
  const breakdowns = new Map()
  for (const arquivo of arquivos) {
    const id = idDoBreakdown(arquivo)
    if (id !== null && !breakdowns.has(id)) {
      breakdowns.set(id, arquivo)
    }
  }

  /** @type {Req[]} */
  const reqs = []
  /** @type {Req | null} */
  let atual = null
  let emCodigo = false
  for (const linha of texto.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(linha)) {
      emCodigo = !emCodigo
      continue
    }
    if (emCodigo) {
      continue
    }
    const cabecalho = CABECALHO_REQ.exec(linha)
    if (cabecalho !== null) {
      const id = (cabecalho[1] ?? '').toUpperCase()
      atual = {
        id,
        titulo: cabecalho[2] ?? '',
        status: null,
        situacao: 'afazer',
        criteriosFeitos: 0,
        criteriosTotal: 0,
        breakdown: breakdowns.get(id) ?? null,
        prioridade: null,
        prds: [],
        bloqueadoPor: null,
        bloqueioPendente: null,
        rank: null,
        pasta: null,
        ramo: null,
        semCommit: false,
        trabalho: [],
        divergencias: [],
      }
      reqs.push(atual)
      continue
    }
    if (FIM_DE_SECAO.test(linha)) {
      atual = null
      continue
    }
    if (atual === null) {
      continue
    }
    const campo = CAMPO.exec(linha)
    if (campo !== null) {
      lerCampo(atual, (campo[1] ?? '').trim().toLowerCase(), campo[2] ?? '')
      continue
    }
    const criterio = CRITERIO.exec(linha)
    if (criterio !== null) {
      atual.criteriosTotal += 1
      if (criterio[1] !== ' ') {
        atual.criteriosFeitos += 1
      }
    }
  }
  for (const req of reqs) {
    req.situacao = situacaoDe(req)
  }
  for (const req of reqs) {
    req.bloqueioPendente = bloqueioPendenteDe(req, reqs)
  }

  return reqs.sort(maisNovoPrimeiro)
}

/**
 * What of the `**Blocked by**` of `req` still holds among `reqs`, as the card shows it: the REQs it names
 * that are missing from `reqs` or neither done nor cancelled; the whole text when it names no REQ (a
 * blocker outside the board); null when nothing holds.
 *
 * @param {Req} req
 * @param {Req[]} reqs
 * @returns {string | null}
 */
export function bloqueioPendenteDe(req, reqs) {
  if (req.bloqueadoPor === null) return null
  const citados = idsDeReq(req.bloqueadoPor)
  if (citados.length === 0) return req.bloqueadoPor
  const situacoes = new Map(reqs.map(outro => [outro.id, outro.situacao]))
  const pendentes = citados.filter(id => situacoes.get(id) !== 'concluido' && situacoes.get(id) !== 'cancelado')
  return pendentes.length === 0 ? null : pendentes.join(', ')
}

/** @param {Req} req @param {string} nome @param {string} valor */
function lerCampo(req, nome, valor) {
  switch (nome) {
    case 'status':
      req.status ??= valor === '' ? null : valor
      break
    case 'priority':
    case 'prioridade':
      req.prioridade ??= valor === '' ? null : valor
      break
    case 'source':
    case 'fonte':
    case 'origem':
      for (const citacao of valor.matchAll(PRD)) {
        const id = (citacao[1] ?? '').toUpperCase()
        if (!req.prds.includes(id)) {
          req.prds.push(id)
        }
      }
      break
    case 'blocked by':
    case 'bloqueado por':
      req.bloqueadoPor ??= valor === '' ? null : valor
      break
    case 'rank':
      req.rank ??= /^\s*-?\d+\s*$/.test(valor) ? Number(valor) : null
      break
  }
}

/**
 * Cancelled when the status says so; done when the status says it is finished or, with no status
 * saying otherwise, when every criterion is checked; in the Backlog (a future idea, not to be
 * implemented now) when the status says Backlog; blocked when the status says blocked or on hold;
 * in progress when the status says so or some criteria are checked; to do otherwise.
 *
 * @param {Req} req
 * @returns {Situacao}
 */
function situacaoDe(req) {
  const { status } = req
  if (status !== null && CANCELADO.test(status)) return 'cancelado'
  if (status !== null && CONCLUIDO.test(status)) return 'concluido'
  if (status !== null && BACKLOG.test(status)) return 'backlog'
  if (status !== null && BLOQUEADO.test(status)) return 'bloqueado'
  if (status !== null && EM_ANDAMENTO.test(status)) return 'andamento'
  if (status !== null && A_FAZER.test(status)) return 'afazer'
  if (req.criteriosTotal > 0 && req.criteriosFeitos === req.criteriosTotal) return 'concluido'

  return req.criteriosFeitos > 0 ? 'andamento' : 'afazer'
}

/** @param {Req} a @param {Req} b */
function maisNovoPrimeiro(a, b) {
  return ordem(b.id).localeCompare(ordem(a.id))
}

/** `REQ-74A` becomes `00074A`, so text order follows the number. @param {string} id */
function ordem(id) {
  const partes = /^REQ-(\d+)(.*)$/i.exec(id)

  return partes === null ? id : `${(partes[1] ?? '').padStart(5, '0')}${(partes[2] ?? '').toUpperCase()}`
}

/**
 * The order of the cards in a column, as in Jira: the ones with a `**Rank**` first, lowest first, then
 * the rest in the order they came. For `Array.sort`, which keeps ties in order.
 *
 * @param {Req} a
 * @param {Req} b
 */
export function porRank(a, b) {
  if (a.rank === null || b.rank === null) {
    return a.rank === null ? (b.rank === null ? 0 : 1) : -1
  }

  return a.rank - b.rank
}

/** The text of each REQ section, from its heading to the next level 1 or 2 heading. @param {string} texto */
export function secoes(texto) {
  /** @type {Map<string, string>} */
  const mapa = new Map()
  let id = null
  let linhas = []
  for (const linha of [...texto.split(/\r?\n/), '# fim']) {
    if (FIM_DE_SECAO.test(linha)) {
      if (id !== null && !mapa.has(id)) {
        mapa.set(id, linhas.join('\n'))
      }
      id = CABECALHO_REQ.exec(linha)?.[1]?.toUpperCase() ?? null
      linhas = []
    }
    linhas.push(linha)
  }

  return mapa
}

/** The REQs whose section changed from `base` to `atual`, including the ones only `atual` has. @param {string} base @param {string} atual */
export function reqsAlterados(base, atual) {
  const antes = secoes(base)

  return [...secoes(atual)].filter(([id, texto]) => antes.get(id) !== texto).map(([id]) => id)
}

/** The REQs a branch name cites, like `REQ-134` in `claude/req-134-fase-2`. @param {string} ramo */
export function reqsDaBranch(ramo) {
  return [...ramo.matchAll(/(?:^|[^A-Za-z0-9])req-(\d+[A-Za-z]?)(?![A-Za-z0-9])/gi)].map(citacao => `REQ-${(citacao[1] ?? '').toUpperCase()}`)
}

/** The REQs of `base` with those of `por cima` in place of the same ids, newest first. @param {Req[]} base @param {Req[]} porCima */
export function sobrepor(base, porCima) {
  const ids = new Set(porCima.map(req => req.id))

  return [...base.filter(req => !ids.has(req.id)), ...porCima].sort(maisNovoPrimeiro)
}

/** A breakdown's REQ by its file name, like `REQ-074A` in `REQ-074A-financial-spine-breakdown.md`. @param {string} arquivo */
export function idDoBreakdown(arquivo) {
  return BREAKDOWN.exec(arquivo)?.[1]?.toUpperCase() ?? null
}

/**
 * The `**Status**` that puts a REQ in column `situacao`, dated `data` (`YYYY-MM-DD`) and, when given,
 * with the reason, like `In progress since 2026-11-04: started phase 1.`
 *
 * @param {Situacao} situacao
 * @param {string} data
 * @param {string | null} [motivo]
 */
export function textoDoStatus(situacao, data, motivo) {
  const limpo = (motivo ?? '').trim().replace(/\s+/g, ' ').replace(/[.]+$/, '')

  return `${STATUS_DA_COLUNA[situacao]} ${data}${limpo === '' ? '' : `: ${limpo}`}.`
}

/**
 * The line index of each field of REQ `id`'s section, outside code blocks, and where the section starts;
 * null when the REQ is not in the file.
 *
 * @param {string[]} linhas
 * @param {string} id
 */
function camposDaEntrada(linhas, id) {
  const inicio = linhas.findIndex(linha => CABECALHO_REQ.exec(linha)?.[1]?.toUpperCase() === id.toUpperCase())
  if (inicio < 0) {
    return null
  }
  /** @type {Map<string, number>} */
  const campos = new Map()
  let emCodigo = false
  for (let indice = inicio + 1; indice < linhas.length; indice += 1) {
    const linha = linhas[indice] ?? ''
    if (/^\s*(```|~~~)/.test(linha)) {
      emCodigo = !emCodigo
      continue
    }
    if (emCodigo) {
      continue
    }
    if (FIM_DE_SECAO.test(linha)) {
      break
    }
    const nome = CAMPO.exec(linha)?.[1]?.trim().toLowerCase()
    if (nome !== undefined && !campos.has(nome)) {
      campos.set(nome, indice)
    }
  }

  return { inicio, campos }
}

/**
 * The requirements.md with REQ `id`'s `**Status**` replaced by `status`: the old value moves to a
 * `- Before: …` line right below, so a move never erases what the Status said; with no Status, the line
 * goes after `**Priority**` or, without it, after the heading. Keeps the file's line endings; null when
 * the REQ is not in it.
 *
 * @param {string} texto
 * @param {string} id
 * @param {string} status
 */
export function escreverStatus(texto, id, status) {
  const fim = texto.includes('\r\n') ? '\r\n' : '\n'
  const linhas = texto.split(/\r?\n/)
  const entrada = camposDaEntrada(linhas, id)
  if (entrada === null) {
    return null
  }
  const indice = entrada.campos.get('status')
  if (indice !== undefined) {
    const antes = (CAMPO.exec(linhas[indice] ?? '')?.[2] ?? '').trim()
    linhas.splice(indice, 1, `**Status**: ${status}`, ...(antes === '' || antes === status ? [] : [`- Before: ${antes}`]))

    return linhas.join(fim)
  }
  const depois = entrada.campos.get('priority') ?? entrada.campos.get('prioridade') ?? entrada.inicio
  linhas.splice(depois + 1, 0, '', `**Status**: ${status}`)

  return linhas.join(fim)
}

/**
 * The requirements.md with REQ `id`'s `**Rank**` replaced by `rank`; with none, the line goes right after
 * `**Status**` and its history (`- Before: …`), `**Priority**` or the heading. Keeps the file's line
 * endings; null when the REQ is not in it.
 *
 * @param {string} texto
 * @param {string} id
 * @param {number} rank
 */
export function escreverRank(texto, id, rank) {
  const fim = texto.includes('\r\n') ? '\r\n' : '\n'
  const linhas = texto.split(/\r?\n/)
  const entrada = camposDaEntrada(linhas, id)
  if (entrada === null) {
    return null
  }
  const atual = entrada.campos.get('rank')
  if (atual !== undefined) {
    linhas.splice(atual, 1, `**Rank**: ${rank}`)

    return linhas.join(fim)
  }
  const status = entrada.campos.get('status')
  let depois = (status ?? entrada.campos.get('priority') ?? entrada.campos.get('prioridade') ?? entrada.inicio) + 1
  while (status !== undefined && /^- (Before|Antes): /.test(linhas[depois] ?? '')) {
    depois += 1
  }
  linhas.splice(depois, 0, `**Rank**: ${rank}`)

  return linhas.join(fim)
}

/** The priorities a REQ takes (`skills/_shared/requirements-format.md`), highest first. */
export const PRIORIDADES = /** @type {const} */ (['High', 'Medium', 'Low'])

/**
 * The requirements.md with REQ `id`'s `**Priority**` replaced by `prioridade`; with none, the line goes
 * where the format puts it: after the `**Description**` paragraph, before `**Status**`, or after the
 * heading. Keeps the file's line endings; null when the REQ is not in it.
 *
 * @param {string} texto
 * @param {string} id
 * @param {string} prioridade
 */
export function escreverPrioridade(texto, id, prioridade) {
  const fim = texto.includes('\r\n') ? '\r\n' : '\n'
  const linhas = texto.split(/\r?\n/)
  const entrada = camposDaEntrada(linhas, id)
  if (entrada === null) {
    return null
  }
  const atual = entrada.campos.get('priority') ?? entrada.campos.get('prioridade')
  if (atual !== undefined) {
    const nome = CAMPO.exec(linhas[atual] ?? '')?.[1] ?? 'Priority'
    linhas.splice(atual, 1, `**${nome}**: ${prioridade}`)

    return linhas.join(fim)
  }
  const descricao = entrada.campos.get('description') ?? entrada.campos.get('descrição') ?? entrada.campos.get('descricao')
  const status = entrada.campos.get('status')
  if (descricao !== undefined) {
    let depois = descricao + 1
    while (depois < linhas.length && (linhas[depois] ?? '').trim() !== '' && !CAMPO.test(linhas[depois] ?? '') && !FIM_DE_SECAO.test(linhas[depois] ?? '')) {
      depois += 1
    }
    linhas.splice(depois, 0, '', `**Priority**: ${prioridade}`)
  } else if (status !== undefined) {
    linhas.splice(status, 0, `**Priority**: ${prioridade}`, '')
  } else {
    linhas.splice(entrada.inicio + 1, 0, '', `**Priority**: ${prioridade}`)
  }

  return linhas.join(fim)
}

/**
 * The fields of a REQ section, in order: each `**Name**: text` line outside lists and code blocks opens
 * one, which takes the lines after it. What comes before the first, without the heading, is a field
 * with an empty name.
 *
 * @param {string} secao
 * @returns {{ nome: string, texto: string }[]}
 */
export function camposDaSecao(secao) {
  const campos = []
  let atual = { nome: '', linhas: /** @type {string[]} */ ([]) }
  let emCodigo = false
  const fechar = () => {
    const texto = atual.linhas.join('\n').trim()
    if (texto !== '' || atual.nome !== '') {
      campos.push({ nome: atual.nome, texto })
    }
  }
  for (const linha of secao.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(linha)) {
      emCodigo = !emCodigo
    }
    if (CABECALHO_REQ.test(linha) || (!emCodigo && /^---\s*$/.test(linha))) {
      continue
    }
    const campo = emCodigo ? null : CAMPO.exec(linha)
    if (campo !== null) {
      fechar()
      atual = { nome: (campo[1] ?? '').trim(), linhas: campo[2] === '' ? [] : [campo[2] ?? ''] }
      continue
    }
    atual.linhas.push(linha)
  }
  fechar()

  return campos
}

/** The REQ ids a text cites, like the ones in `**Blocked by**`. @param {string} texto */
export function idsDeReq(texto) {
  return [...new Set([...texto.matchAll(/REQ-\d+[A-Za-z]?/gi)].map(citacao => citacao[0].toUpperCase()))]
}

/** Maps a column name in English or Portuguese (`in-progress`, `andamento`, `done`…) to the board's id. @param {string} nome */
export function colunaDe(nome) {
  const limpo = nome.trim().toLowerCase().replace(/[\s_]+/g, '-')
  /** @type {Record<string, Situacao>} */
  const nomes = {
    backlog: 'backlog',
    todo: 'afazer',
    'to-do': 'afazer',
    afazer: 'afazer',
    'a-fazer': 'afazer',
    'in-progress': 'andamento',
    progress: 'andamento',
    andamento: 'andamento',
    'em-andamento': 'andamento',
    blocked: 'bloqueado',
    bloqueado: 'bloqueado',
    bloqueados: 'bloqueado',
    done: 'concluido',
    completed: 'concluido',
    concluido: 'concluido',
    'concluído': 'concluido',
    cancelled: 'cancelado',
    canceled: 'cancelado',
    cancelado: 'cancelado',
  }

  return nomes[limpo] ?? null
}
