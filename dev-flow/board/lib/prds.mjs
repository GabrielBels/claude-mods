/** Reads a dev-flow feature PRD (`docs/prds/PRD-NNN-slug.md`): the epic of the REQs that cite it in `**Source**`. */

const ARQUIVO = /^(PRD-\d+[A-Za-z]?)(?![A-Za-z0-9]).*\.md$/i
const ARQUIVO_SEM_ID = /^PRD-\d+[A-Za-z]?-?/i
const TITULO = /^#\s+(?:PRD-\d+[A-Za-z]?\s*[:.—–-]?\s*)?(.*?)\s*$/i
const CITADO = /^>\s*([^:]+?)\s*:\s*(.+?)\s*$/
const NEGRITO = /^\*\*([^*]+?)\*\*\s*:\s*(.+?)\s*$/
const RESUMO = /^##\s+(summary|resumo|overview|visão geral)\s*$/i
const FIM_DE_SECAO = /^#{1,2}\s/

/** A PRD's id by its file name, like `PRD-004` in `PRD-004-misplaced-alerts.md`. @param {string} arquivo */
export function idDoPrd(arquivo) {
  return ARQUIVO.exec(arquivo)?.[1]?.toUpperCase() ?? null
}

/**
 * @typedef {{ id: string, titulo: string, arquivo: string, status: string | null, prioridade: string | null,
 *   proximaAcao: string | null, resumo: string | null }} Prd
 */

/**
 * The title (`# PRD-004: Title`), the header fields (`> Status: …` or `**Status**: …`, with `Priority`
 * and `Next action`) and the `## Summary` section of a PRD; null when the file name is not a PRD's.
 *
 * @param {string} texto
 * @param {string} arquivo
 * @returns {Prd | null}
 */
export function lerPrd(texto, arquivo) {
  const nome = arquivo.slice(Math.max(arquivo.lastIndexOf('/'), arquivo.lastIndexOf('\\')) + 1)
  const id = idDoPrd(nome)
  if (id === null) {
    return null
  }
  /** @type {Prd} */
  const prd = { id, titulo: '', arquivo, status: null, prioridade: null, proximaAcao: null, resumo: null }
  /** @type {string[] | null} */
  let resumo = null
  let noCabecalho = true
  for (const linha of texto.split(/\r?\n/)) {
    if (resumo !== null) {
      if (FIM_DE_SECAO.test(linha)) {
        break
      }
      resumo.push(linha)
      continue
    }
    if (RESUMO.test(linha)) {
      resumo = []
      continue
    }
    if (prd.titulo === '' && /^#\s/.test(linha)) {
      prd.titulo = TITULO.exec(linha)?.[1] ?? ''
      continue
    }
    if (/^##\s/.test(linha)) {
      noCabecalho = false
    }
    const campo = noCabecalho ? (CITADO.exec(linha) ?? NEGRITO.exec(linha)) : null
    if (campo !== null) {
      const valor = campo[2] ?? ''
      switch ((campo[1] ?? '').trim().toLowerCase()) {
        case 'status':
          prd.status ??= valor
          break
        case 'priority':
        case 'prioridade':
          prd.prioridade ??= valor
          break
        case 'next action':
        case 'próxima ação':
          prd.proximaAcao ??= valor
          break
      }
    }
  }
  const textoDoResumo = resumo?.join('\n').trim() ?? ''
  prd.resumo = textoDoResumo === '' ? null : textoDoResumo
  if (prd.titulo === '') {
    prd.titulo = nome.replace(/\.md$/i, '').replace(ARQUIVO_SEM_ID, '').replace(/-/g, ' ')
  }

  return prd
}
