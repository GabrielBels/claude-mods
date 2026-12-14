#!/usr/bin/env node
/**
 * The dev-flow board from the command line, for people and agents alike (Claude, Codex, …):
 *
 *   node cli.mjs serve [--repo <path>] [--port 4317]   start the web board on localhost
 *   node cli.mjs list  [--repo <path>] [--json]        the REQs by column
 *   node cli.mjs show  <REQ-ID> [--repo <path>]        a REQ's section, as the board reads it
 *   node cli.mjs move  <REQ-ID> <column> [--reason "<why>"] [--before <REQ-ID> | --after <REQ-ID>] [--repo <path>]
 *
 * Columns: backlog, todo, in-progress, blocked, done, cancelled (or backlog, a fazer, andamento,
 * bloqueado, concluido, cancelado). Backlog holds future ideas that are not to be implemented now.
 * `move` writes the REQ's `**Status**` (and, with --before or --after, its `**Rank**`) in the
 * working copy of the worktree it runs in, or of the main checkout outside one; it never commits.
 * The repository defaults to the one the current folder is in.
 */

import { parseArgs } from 'node:util'
import { COLUNAS, NOMES, lerRepositorio, mover, ordenar, raizDoRepositorio, secaoDe } from './lib/repositorio.mjs'
import { colunaDe, porRank } from './lib/requisitos.mjs'
import { criarServidor } from './lib/servidor.mjs'

const { values: opcoes, positionals: argumentos } = parseArgs({
  allowPositionals: true,
  options: {
    repo: { type: 'string' },
    port: { type: 'string', default: '4317' },
    json: { type: 'boolean', default: false },
    reason: { type: 'string' },
    before: { type: 'string' },
    after: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

const [comando, ...resto] = argumentos
const USO = 'usage: node cli.mjs <serve|list|show|move> [...]  (see the header of cli.mjs)'

/** @param {string} mensagem */
function falhar(mensagem) {
  process.stderr.write(`${mensagem}\n`)
  process.exit(1)
}

if (opcoes.help || comando === undefined) {
  process.stdout.write(`${USO}\n`)
  process.exit(comando === undefined && !opcoes.help ? 1 : 0)
}

const raiz = await raizDoRepositorio(opcoes.repo ?? process.cwd()).catch(erro => falhar(`Not in a git repository: ${erro.message}`))

if (comando === 'serve') {
  const servidor = criarServidor(raiz)
  servidor.listen(Number(opcoes.port), '127.0.0.1', () => {
    process.stdout.write(`dev-flow board for ${raiz}: http://localhost:${opcoes.port}\n`)
  })
  servidor.on('error', erro => falhar(`Could not start the board: ${erro.message}`))
} else if (comando === 'list') {
  const repositorio = await lerRepositorio(raiz, { cwd: process.cwd() })
  if (repositorio.erro !== null) {
    falhar(repositorio.erro)
  }
  if (opcoes.json) {
    process.stdout.write(`${JSON.stringify(repositorio, null, 2)}\n`)
  } else {
    for (const coluna of COLUNAS) {
      const reqs = repositorio.reqs.filter(req => req.situacao === coluna).sort(porRank)
      process.stdout.write(`\n${NOMES[coluna]} (${reqs.length})\n`)
      for (const req of reqs) {
        process.stdout.write(`  ${req.id}  ${req.titulo}${req.ramo === null ? '' : `  [${req.ramo}]`}\n`)
      }
    }
  }
} else if (comando === 'show') {
  const id = (resto[0] ?? '').toUpperCase()
  const texto = await secaoDe(await lerRepositorio(raiz, { cwd: process.cwd() }), id)
  if (texto === null) {
    falhar(`${id} is not in requirements.md.`)
  }
  process.stdout.write(`${texto}\n`)
} else if (comando === 'move') {
  const id = (resto[0] ?? '').toUpperCase()
  const para = colunaDe(resto[1] ?? '')
  if (!/^REQ-[0-9A-Z]+$/.test(id) || para === null) {
    falhar(`usage: node cli.mjs move <REQ-ID> <${COLUNAS.join('|')}> [--reason "<why>"] [--before <REQ-ID> | --after <REQ-ID>]`)
  }
  const movido = await mover(raiz, id, para, { motivo: opcoes.reason ?? null, quem: 'agente', cwd: process.cwd() })
  process.stdout.write(`${movido.mensagem}\n`)
  if (!movido.ok) {
    process.exit(1)
  }
  if (opcoes.before !== undefined || opcoes.after !== undefined) {
    const posicao = { antes: opcoes.before?.toUpperCase() ?? null, depois: opcoes.after?.toUpperCase() ?? null }
    const ordenado = await ordenar(raiz, id, para, posicao, { quem: 'agente', cwd: process.cwd() })
    if (ordenado !== null) {
      process.stdout.write(`${ordenado.mensagem}\n`)
    }
  }
} else {
  falhar(USO)
}
