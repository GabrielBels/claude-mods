// @ts-check
/**
 * Sends the board's changes to `main`: commits the main checkout's requirements.md, and only it, and
 * pushes `main` to its remote. When `main` moved on the remote, the local commits go on top of it (a
 * rebase, with the checkout's other changes stashed meanwhile); a conflict there stops the rebase and
 * comes back as the parts of the file, so the owner picks what stays in each on the page, after which
 * the rebase goes on and `main` is pushed. Giving up aborts the rebase: the commit stays local.
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { REQUISITOS } from './repositorio.mjs'
import { reqsAlterados } from './requisitos.mjs'

const RAMO = 'main'
const CABECALHO_REQ = /^##\s+\[(REQ-[0-9A-Za-z]+)\]\s*(.*?)\s*$/
const MARCAS = /^(<{7}|\|{7}|={7}|>{7})( |$)/

/**
 * @typedef {{ tipo: 'texto', linhas: string[] }} Trecho
 * @typedef {{ tipo: 'conflito', req: { id: string, titulo: string } | null, remoto: string[], meu: string[] }} Bloco
 * @typedef {{ arquivo: string, assinatura: string, partes: (Trecho | Bloco)[] | null, outros: string[] }} Conflito
 * @typedef {{ ok: boolean, mudou?: boolean, mensagem: string, conflito?: Conflito | null }} Resultado
 */

/**
 * Runs git with no terminal to prompt on (a push that needs a password fails instead of hanging) and no
 * editor to open; never throws.
 *
 * @param {string} pasta
 * @param {string[]} args
 * @returns {Promise<{ ok: boolean, saida: string, erro: string }>}
 */
function rodar(pasta, args) {
  return new Promise(resolver => {
    execFile(
      'git',
      args,
      { cwd: pasta, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true' } },
      (erro, stdout, stderr) => resolver({ ok: erro === null, saida: String(stdout), erro: String(stderr).trim() || (erro?.message ?? '') }),
    )
  })
}

/** @param {string} pasta @param {string[]} args */
async function exigir(pasta, args) {
  const feito = await rodar(pasta, args)
  if (!feito.ok) {
    throw new Error(feito.erro || `git ${args[0]} failed`)
  }

  return feito.saida
}

/**
 * The git operation the main checkout is in the middle of, or null.
 *
 * @param {string} raiz
 * @returns {Promise<'rebase' | 'merge' | 'cherry-pick' | null>}
 */
export async function operacaoEmCurso(raiz) {
  /** @type {['rebase-merge' | 'rebase-apply' | 'MERGE_HEAD' | 'CHERRY_PICK_HEAD', 'rebase' | 'merge' | 'cherry-pick'][]} */
  const marcas = [
    ['rebase-merge', 'rebase'],
    ['rebase-apply', 'rebase'],
    ['MERGE_HEAD', 'merge'],
    ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ]
  const caminhos = (await exigir(raiz, ['rev-parse', ...marcas.flatMap(([nome]) => ['--git-path', nome])])).split(/\r?\n/)
  const achada = marcas.find((_, indice) => {
    const caminho = (caminhos[indice] ?? '').trim()
    return caminho !== '' && existsSync(isAbsolute(caminho) ? caminho : join(raiz, caminho))
  })

  return achada?.[1] ?? null
}

/**
 * A file with conflict markers, in parts: the text around, and each conflict with what the remote `main`
 * has (the side being rebased onto) and the owner's change, under the REQ it falls in. Null when the
 * markers do not close.
 *
 * @param {string} texto
 * @returns {(Trecho | Bloco)[] | null}
 */
export function partesDoConflito(texto) {
  /** @type {(Trecho | Bloco)[]} */
  const partes = []
  /** @type {Trecho} */
  let trecho = { tipo: 'texto', linhas: [] }
  /** @type {Bloco | null} */
  let bloco = null
  /** @type {'remoto' | 'base' | 'meu'} */
  let lado = 'remoto'
  /** @type {{ id: string, titulo: string } | null} */
  let req = null
  for (const linha of texto.split(/\r?\n/)) {
    const cabecalho = CABECALHO_REQ.exec(linha)
    if (bloco === null) {
      if (/^<{7}( |$)/.test(linha)) {
        if (trecho.linhas.length > 0) {
          partes.push(trecho)
        }
        bloco = { tipo: 'conflito', req, remoto: [], meu: [] }
        lado = 'remoto'
        continue
      }
      if (cabecalho !== null) {
        req = { id: (cabecalho[1] ?? '').toUpperCase(), titulo: cabecalho[2] ?? '' }
      }
      trecho.linhas.push(linha)
      continue
    }
    if (lado !== 'meu' && /^\|{7}( |$)/.test(linha)) {
      lado = 'base'
      continue
    }
    if (lado !== 'meu' && /^={7}$/.test(linha)) {
      lado = 'meu'
      continue
    }
    if (lado === 'meu' && /^>{7}( |$)/.test(linha)) {
      partes.push(bloco)
      bloco = null
      trecho = { tipo: 'texto', linhas: [] }
      continue
    }
    if (lado !== 'base') {
      bloco[lado].push(linha)
    }
    if (cabecalho !== null && bloco.req === null) {
      bloco.req = { id: (cabecalho[1] ?? '').toUpperCase(), titulo: cabecalho[2] ?? '' }
    }
  }
  if (bloco !== null) {
    return null
  }
  if (trecho.linhas.length > 0) {
    partes.push(trecho)
  }

  return partes
}

/** @param {string} texto */
function assinar(texto) {
  return createHash('sha1').update(texto).digest('hex')
}

/**
 * Where the main checkout stands for a send: its branch, the requirements.md the board writes, the REQs
 * it changed there, the diff that would be committed, the other changed files (they stay out), how far
 * `main` is from its remote, and the conflict of a send that stopped, if any.
 *
 * @param {string} raiz
 */
export async function lerEnvio(raiz) {
  const operacao = await operacaoEmCurso(raiz)
  const ramo = (await rodar(raiz, ['symbolic-ref', '--short', '-q', 'HEAD'])).saida.trim() || null
  const naMain = (await exigir(raiz, ['ls-tree', '--name-only', RAMO, '--', ...REQUISITOS])).split(/\r?\n/)
  const requisitos = REQUISITOS.find(caminho => naMain.includes(caminho)) ?? null
  const remoto = (await rodar(raiz, ['config', `branch.${RAMO}.remote`])).saida.trim() || null
  const upstream = remoto === null ? null : (await rodar(raiz, ['rev-parse', '--abbrev-ref', `${RAMO}@{u}`])).saida.trim() || null
  const [aFrente = 0, atras = 0] =
    upstream === null ? [] : (await rodar(raiz, ['rev-list', '--left-right', '--count', `${RAMO}...${RAMO}@{u}`])).saida.trim().split(/\s+/).map(Number)
  const atual = requisitos === null ? '' : await readFile(join(raiz, requisitos), 'utf8').catch(() => '')
  const base = requisitos === null ? '' : (await rodar(raiz, ['show', `HEAD:${requisitos}`])).saida
  const status = (await rodar(raiz, ['status', '--porcelain', '-uno'])).saida.split(/\r?\n/).filter(linha => linha.trim() !== '')
  const outros = status.map(linha => linha.slice(3).replace(/^"|"$/g, '')).filter(caminho => caminho !== requisitos)
  const conflitados = operacao === null ? [] : (await rodar(raiz, ['diff', '--name-only', '--diff-filter=U'])).saida.split(/\r?\n/).filter(Boolean)
  /** @type {Conflito | null} */
  const conflito =
    operacao === 'rebase' && requisitos !== null && conflitados.length > 0
      ? {
          arquivo: requisitos,
          assinatura: assinar(atual),
          partes: conflitados.every(caminho => caminho === requisitos) ? partesDoConflito(atual) : null,
          outros: conflitados.filter(caminho => caminho !== requisitos),
        }
      : null

  return {
    ramo,
    requisitos,
    upstream,
    aFrente,
    atras,
    operacao,
    alterados: operacao === null && requisitos !== null ? reqsAlterados(base, atual) : [],
    diff: operacao === null && requisitos !== null ? (await rodar(raiz, ['diff', 'HEAD', '--', requisitos])).saida : '',
    outros,
    conflito,
  }
}

/** @param {string} raiz */
async function contarStash(raiz) {
  return (await rodar(raiz, ['stash', 'list'])).saida.split(/\r?\n/).filter(Boolean).length
}

/**
 * Pushes `main`: fetches its remote and, when it moved on, rebases the local commits onto it first; a
 * push refused because the remote moved again in the meantime is tried once more.
 *
 * @param {string} raiz
 * @returns {Promise<Resultado>}
 */
async function empurrar(raiz) {
  const remoto = (await rodar(raiz, ['config', `branch.${RAMO}.remote`])).saida.trim()
  const destino = (await rodar(raiz, ['config', `branch.${RAMO}.merge`])).saida.trim() || `refs/heads/${RAMO}`
  const local = 'O que foi commitado continua na main local.'
  for (let tentativa = 0; tentativa < 2; tentativa += 1) {
    const buscado = await rodar(raiz, ['fetch', remoto])
    if (!buscado.ok) {
      return { ok: false, mensagem: `Não deu para buscar ${remoto}: ${buscado.erro} ${local}` }
    }
    let aviso = ''
    const atras = Number((await rodar(raiz, ['rev-list', '--count', `${RAMO}..${RAMO}@{u}`])).saida.trim() || '0')
    if (atras > 0) {
      const guardados = await contarStash(raiz)
      const rebase = await rodar(raiz, ['-c', 'merge.conflictStyle=merge', 'rebase', '--autostash', `${RAMO}@{u}`])
      if (!rebase.ok) {
        const estado = await lerEnvio(raiz)
        if (estado.conflito !== null) {
          return { ok: false, conflito: estado.conflito, mensagem: `A main de ${remoto} mudou as mesmas linhas: escolha o que fica.` }
        }
        if (estado.operacao === 'rebase') {
          await rodar(raiz, ['rebase', '--abort'])
        }
        return { ok: false, mensagem: `Não deu para pôr seus commits em cima da main de ${remoto}: ${rebase.erro} ${local}` }
      }
      if ((await contarStash(raiz)) > guardados) {
        aviso = ' Suas outras mudanças no checkout não voltaram sozinhas: estão no stash (git stash list).'
      }
    }
    const empurrado = await rodar(raiz, ['push', remoto, `${RAMO}:${destino}`])
    if (empurrado.ok) {
      return { ok: true, mudou: true, mensagem: `main enviada para ${remoto}.${aviso}` }
    }
    if (!/rejected|non-fast-forward|fetch first/i.test(empurrado.erro)) {
      return { ok: false, mensagem: `O push falhou: ${empurrado.erro} ${local}` }
    }
  }

  return { ok: false, mensagem: `O push foi recusado de novo: a main de ${remoto} está mudando agora. ${local}` }
}

/**
 * Commits the main checkout's requirements.md with `mensagem`, when it has changes, and pushes `main`.
 * Refuses outside `main`, in the middle of another git operation, or without a message to commit with.
 *
 * @param {string} raiz
 * @param {{ mensagem?: unknown }} pedido
 * @returns {Promise<Resultado>}
 */
export async function enviar(raiz, pedido) {
  const estado = await lerEnvio(raiz)
  if (estado.conflito !== null) {
    return { ok: false, conflito: estado.conflito, mensagem: 'O envio anterior parou num conflito: resolva-o ou desista dele.' }
  }
  if (estado.operacao !== null) {
    return { ok: false, mensagem: `O checkout principal está no meio de um ${estado.operacao}: termine-o no git antes de enviar.` }
  }
  if (estado.ramo !== RAMO) {
    return { ok: false, mensagem: `O checkout principal está em ${estado.ramo ?? 'um HEAD solto'}; o envio só sai da ${RAMO}.` }
  }
  if (estado.requisitos === null) {
    return { ok: false, mensagem: `A ${RAMO} não tem requirements.md.` }
  }
  if (estado.diff === '' && estado.aFrente === 0) {
    return { ok: true, mudou: false, mensagem: 'Nada para enviar: a main já está como no remoto.' }
  }
  if (estado.diff !== '') {
    const mensagem = typeof pedido.mensagem === 'string' ? pedido.mensagem.trim() : ''
    if (mensagem === '') {
      return { ok: false, mensagem: 'Escreva a mensagem do commit.' }
    }
    const feito = await rodar(raiz, ['commit', '--only', '-m', mensagem, '--', estado.requisitos])
    if (!feito.ok) {
      return { ok: false, mensagem: `O commit não foi feito: ${feito.erro}` }
    }
  }
  if (estado.upstream === null) {
    return { ok: true, mudou: true, mensagem: `Commit feito na ${RAMO}; ela não tem remoto, então nada foi enviado.` }
  }

  return empurrar(raiz)
}

/**
 * Resolves the conflict of a stopped send with `escolhas`, one per conflict in order: `{ usar: 'remoto' }`,
 * `{ usar: 'meu' }`, `{ usar: 'ambos' }` (the remote's lines, then the owner's) or `{ texto }`; then goes on
 * with the rebase and pushes. `assinatura` must match the file the conflict was read from.
 *
 * @param {string} raiz
 * @param {{ assinatura?: unknown, escolhas?: unknown }} pedido
 * @returns {Promise<Resultado>}
 */
export async function resolver(raiz, pedido) {
  const { conflito } = await lerEnvio(raiz)
  if (conflito === null || conflito.partes === null) {
    return { ok: false, conflito, mensagem: conflito === null ? 'Não há conflito de envio para resolver.' : `O conflito também envolve ${conflito.outros.join(', ')}: resolva-o no git ou desista.` }
  }
  if (pedido.assinatura !== conflito.assinatura) {
    return { ok: false, conflito, mensagem: 'O arquivo mudou desde que o conflito foi mostrado: veja-o de novo.' }
  }
  const escolhas = Array.isArray(pedido.escolhas) ? pedido.escolhas : []
  const blocos = conflito.partes.filter(parte => parte.tipo === 'conflito')
  if (escolhas.length !== blocos.length) {
    return { ok: false, conflito, mensagem: 'Escolha o que fica em cada conflito.' }
  }
  let indice = 0
  /** @type {string[]} */
  const linhas = []
  for (const parte of conflito.partes) {
    if (parte.tipo === 'texto') {
      linhas.push(...parte.linhas)
      continue
    }
    const escolha = escolhas[indice]
    indice += 1
    if (escolha?.usar === 'remoto') linhas.push(...parte.remoto)
    else if (escolha?.usar === 'meu') linhas.push(...parte.meu)
    else if (escolha?.usar === 'ambos') linhas.push(...parte.remoto, ...parte.meu)
    else if (typeof escolha?.texto === 'string') linhas.push(...escolha.texto.split(/\r?\n/))
    else return { ok: false, conflito, mensagem: 'Escolha o que fica em cada conflito.' }
  }
  if (linhas.some(linha => MARCAS.test(linha))) {
    return { ok: false, conflito, mensagem: 'O texto escolhido ainda tem marcas de conflito (<<<<<<<, =======, >>>>>>>).' }
  }
  const caminho = join(raiz, conflito.arquivo)
  const original = await readFile(caminho, 'utf8')
  await writeFile(caminho, linhas.join(original.includes('\r\n') ? '\r\n' : '\n'))
  const marcado = await rodar(raiz, ['add', '--', conflito.arquivo])
  if (!marcado.ok) {
    return { ok: false, conflito, mensagem: `Não deu para marcar o conflito como resolvido: ${marcado.erro}` }
  }
  const seguido = await rodar(raiz, ['-c', 'merge.conflictStyle=merge', 'rebase', '--continue'])
  if (!seguido.ok) {
    const estado = await lerEnvio(raiz)
    if (estado.conflito !== null) {
      return { ok: false, conflito: estado.conflito, mensagem: 'Outro commit seu também conflita com a main remota: escolha de novo.' }
    }
    return { ok: false, mensagem: `O rebase não seguiu: ${seguido.erro}` }
  }

  return empurrar(raiz)
}

/**
 * Gives up a send stopped by a conflict: aborts the rebase, so `main` is back to the owner's commits,
 * not pushed, and the remote is untouched.
 *
 * @param {string} raiz
 * @returns {Promise<Resultado>}
 */
export async function desistir(raiz) {
  if ((await operacaoEmCurso(raiz)) !== 'rebase') {
    return { ok: true, mudou: false, mensagem: 'Não há envio parado para desistir.' }
  }
  const abortado = await rodar(raiz, ['rebase', '--abort'])
  if (!abortado.ok) {
    return { ok: false, mensagem: `Não deu para desfazer o rebase: ${abortado.erro}` }
  }

  return { ok: true, mudou: true, mensagem: 'Envio desfeito: seu commit continua na main local, sem enviar; o remoto não mudou.' }
}
