import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { lerRepositorio, mover, ordenar, raizDoRepositorio, secaoDe } from '../lib/repositorio.mjs'

const REQUISITOS = [
  '# Requirements',
  '## [REQ-001] Casa de Rações',
  '**Priority**: High',
  '**Source**: PRD-001 (FR-1)',
  '**Blocked by**: REQ-002',
  '- [ ] vende sem rede',
  '---',
  '## [REQ-002] Em curso',
  '**Status**: In progress since 2026-11-01.',
  '---',
  '## [REQ-003] Terceiro',
  '**Status**: To do since 2026-11-01.',
  '---',
  '## [REQ-004] Quarto',
  '**Status**: To do since 2026-11-01.',
  '---',
  '',
].join('\n')

let pasta = ''
let raiz = ''
let worktree = ''

/** @param {string} cwd @param {string[]} args */
function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}

before(() => {
  // The long path: on Windows the temp folder may come as a short 8.3 name, and git answers with the long one.
  pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'dev-flow-board-')))
  raiz = join(pasta, 'repo').replace(/\\/g, '/')
  mkdirSync(join(raiz, 'docs', 'prds'), { recursive: true })
  git(pasta, ['init', '-q', '-b', 'main', raiz])
  git(raiz, ['config', 'user.email', 'teste@exemplo.com'])
  git(raiz, ['config', 'user.name', 'Teste'])
  git(raiz, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(raiz, 'docs', 'requirements.md'), REQUISITOS)
  writeFileSync(join(raiz, 'docs', 'prds', 'PRD-001-vendas.md'), '# PRD-001: Vendas no balcão\n\n> Status: Approved\n\n## Summary\n\nA loja vende.\n')
  git(raiz, ['add', '.'])
  git(raiz, ['commit', '-q', '-m', 'inicio'])
  // A worktree on a branch that cites REQ-002 and puts it in Blocked.
  worktree = join(pasta, 'wt-req-002').replace(/\\/g, '/')
  git(raiz, ['worktree', 'add', '-q', '-b', 'claude/req-002-x', worktree])
  writeFileSync(join(worktree, 'docs', 'requirements.md'), REQUISITOS.replace('**Status**: In progress since 2026-11-01.', '**Status**: Blocked since 2026-11-02: waiting on the API.'))
})

after(() => rmSync(pasta, { recursive: true, force: true }))

test('reads main as the source of truth of the columns, with what each worktree changed on top and the branch working on it', async () => {
  const repositorio = await lerRepositorio(raiz)

  assert.equal(repositorio.erro, null)
  assert.equal(repositorio.requisitos, 'docs/requirements.md')
  assert.equal(await raizDoRepositorio(worktree), raiz)
  const porId = new Map(repositorio.reqs.map(req => [req.id, req]))
  assert.equal(porId.get('REQ-001')?.situacao, 'afazer')
  assert.equal(porId.get('REQ-001')?.pasta, null)
  // Blocked only in its worktree: the column and the Status stay as on main until it gets there.
  assert.equal(porId.get('REQ-002')?.situacao, 'andamento')
  assert.equal(porId.get('REQ-002')?.status, 'In progress since 2026-11-01.')
  assert.equal(porId.get('REQ-002')?.ramo, 'claude/req-002-x')
  assert.equal(porId.get('REQ-001')?.bloqueioPendente, 'REQ-002')
  assert.deepEqual(repositorio.prds.map(prd => [prd.id, prd.titulo]), [['PRD-001', 'Vendas no balcão']])
  assert.match((await secaoDe(repositorio, 'REQ-002')) ?? '', /waiting on the API/)
})

test('from the board, a move writes main and the worktrees that have the REQ; from an agent, its worktree, which only puts a REQ in progress', async () => {
  const daWorktree = join(worktree, 'docs', 'requirements.md')
  const bloqueado = readFileSync(daWorktree, 'utf8')
  // Done only in their worktree, not on main yet: REQ-002 keeps main's column and still blocks REQ-001;
  // REQ-004, To do on main, shows in progress.
  writeFileSync(
    daWorktree,
    bloqueado
      .replace('**Status**: Blocked since 2026-11-02: waiting on the API.', '**Status**: Completed on 2026-11-02.')
      .replace('## [REQ-004] Quarto\n**Status**: To do since 2026-11-01.', '## [REQ-004] Quarto\n**Status**: Completed on 2026-11-02.'),
  )
  const soNaWorktree = new Map((await lerRepositorio(raiz)).reqs.map(req => [req.id, req]))
  assert.equal(soNaWorktree.get('REQ-002')?.situacao, 'andamento')
  assert.equal(soNaWorktree.get('REQ-001')?.bloqueioPendente, 'REQ-002')
  assert.equal(soNaWorktree.get('REQ-004')?.situacao, 'andamento')
  writeFileSync(daWorktree, bloqueado)

  const doQuadro = await mover(raiz, 'REQ-002', 'concluido')
  assert.equal(doQuadro.ok, true)
  assert.match(readFileSync(daWorktree, 'utf8'), /\*\*Status\*\*: Completed on \d{4}-\d{2}-\d{2}\.\n- Before: Blocked since 2026-11-02: waiting on the API\./)
  assert.match(readFileSync(join(raiz, 'docs', 'requirements.md'), 'utf8'), /\*\*Status\*\*: Completed on \d{4}-\d{2}-\d{2}\.\n- Before: In progress since 2026-11-01\./)
  // The main checkout counts as main: the move shows, and REQ-001 is no longer blocked.
  const movido = new Map((await lerRepositorio(raiz)).reqs.map(req => [req.id, req]))
  assert.equal(movido.get('REQ-002')?.situacao, 'concluido')
  assert.equal(movido.get('REQ-001')?.bloqueioPendente, null)

  const doAgente = await mover(raiz, 'REQ-001', 'andamento', { quem: 'agente', cwd: worktree, motivo: 'started phase 1' })
  assert.equal(doAgente.ok, true)
  assert.match(readFileSync(daWorktree, 'utf8'), /## \[REQ-001\] Casa de Rações\n\*\*Priority\*\*: High\n\n\*\*Status\*\*: In progress since \d{4}-\d{2}-\d{2}: started phase 1\./)
  assert.equal((await lerRepositorio(raiz)).reqs.find(req => req.id === 'REQ-001')?.situacao, 'andamento')
  assert.equal((await mover(raiz, 'REQ-404', 'andamento')).ok, false)
})

test('a REQ in Backlog on main stays there whatever a worktree says, and a new one only a worktree has never shows as To do', async () => {
  const outro = join(pasta, 'repo-backlog').replace(/\\/g, '/')
  mkdirSync(join(outro, 'docs'), { recursive: true })
  git(pasta, ['init', '-q', '-b', 'main', outro])
  git(outro, ['config', 'user.email', 'teste@exemplo.com'])
  git(outro, ['config', 'user.name', 'Teste'])
  git(outro, ['config', 'core.autocrlf', 'false'])
  const naMain = '## [REQ-001] Ideia\n**Status**: Backlog since 2026-11-28: future idea.\n---\n## [REQ-002] Fila\n**Status**: To do since 2026-11-01.\n---\n'
  writeFileSync(join(outro, 'docs', 'requirements.md'), naMain)
  git(outro, ['add', '.'])
  git(outro, ['commit', '-q', '-m', 'inicio'])
  const copia = join(pasta, 'wt-backlog').replace(/\\/g, '/')
  git(outro, ['worktree', 'add', '-q', '-b', 'claude/req-001-ideia', copia])
  writeFileSync(
    join(copia, 'docs', 'requirements.md'),
    `${naMain.replace('Backlog since 2026-11-28: future idea.', 'In progress since 2026-11-28.')}## [REQ-003] Nova ideia\n**Status**: Backlog since 2026-11-28: future idea.\n---\n`,
  )

  const situacoes = Object.fromEntries((await lerRepositorio(outro)).reqs.map(req => [req.id, req.situacao]))
  assert.deepEqual(situacoes, { 'REQ-003': 'backlog', 'REQ-002': 'afazer', 'REQ-001': 'backlog' })

  // An agent moves a REQ to the Backlog from its worktree; main keeps its column until the change gets there.
  const movido = await mover(outro, 'REQ-002', 'backlog', { quem: 'agente', cwd: copia, motivo: 'future idea' })
  assert.match(movido.mensagem, /REQ-002 moved from A fazer to Backlog/)
  assert.match(readFileSync(join(copia, 'docs', 'requirements.md'), 'utf8'), /\*\*Status\*\*: Backlog since \d{4}-\d{2}-\d{2}: future idea\.\n- Before: To do since 2026-11-01\./)
  assert.equal(readFileSync(join(outro, 'docs', 'requirements.md'), 'utf8'), naMain)
})

test('reordering within a group (a lane of the board) ranks only that group', async () => {
  const antes = readFileSync(join(raiz, 'docs', 'requirements.md'), 'utf8')
  // REQ-003 and REQ-004 are in To do; with the group of REQ-004 alone, REQ-003 is not ranked.
  const ordenado = await ordenar(raiz, 'REQ-004', 'afazer', { antes: null, depois: null, grupo: [] })
  assert.equal(ordenado, null)
  assert.equal(readFileSync(join(raiz, 'docs', 'requirements.md'), 'utf8'), antes)
})

test('reordering writes the Rank of only the cards that need one, and nothing when the order stays', async () => {
  const antes = await lerRepositorio(raiz)
  assert.deepEqual(antes.reqs.filter(req => req.situacao === 'afazer').map(req => req.id), ['REQ-004', 'REQ-003'])

  assert.equal(await ordenar(raiz, 'REQ-004', 'afazer', { antes: 'REQ-003', depois: null }), null)
  const ordenado = await ordenar(raiz, 'REQ-003', 'afazer', { antes: 'REQ-004', depois: null })
  assert.equal(ordenado?.ok, true)
  const texto = readFileSync(join(raiz, 'docs', 'requirements.md'), 'utf8')
  assert.match(texto, /## \[REQ-003\] Terceiro\n\*\*Status\*\*: To do since 2026-11-01\.\n\*\*Rank\*\*: 10\n/)
  assert.doesNotMatch(texto, /## \[REQ-004\] Quarto\n\*\*Status\*\*: To do since 2026-11-01\.\n\*\*Rank\*\*/)
})
