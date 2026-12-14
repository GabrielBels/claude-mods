import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { desistir, enviar, lerEnvio, operacaoEmCurso, partesDoConflito, resolver } from '../lib/envio.mjs'

const REQUISITOS = [
  '# Requirements',
  '## [REQ-001] Um',
  '**Status**: To do since 2026-11-01.',
  '---',
  '## [REQ-002] Dois',
  '**Status**: To do since 2026-11-01.',
  '---',
  '## [REQ-003] Três',
  '**Status**: To do since 2026-11-01.',
  '---',
  '## [REQ-004] Quatro',
  '**Status**: To do since 2026-11-01.',
  '---',
  '',
].join('\n')

let pasta = ''
let remoto = ''
/** The board's repository: its main checkout is what a send commits and pushes. */
let a = ''
/** Someone else's clone, pushing to the same main. */
let b = ''

/** @param {string} cwd @param {string[]} args */
function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}

/** @param {string} repositorio */
function requisitos(repositorio) {
  return readFileSync(join(repositorio, 'docs', 'requirements.md'), 'utf8')
}

/** @param {string} repositorio @param {string} de @param {string} para */
function trocar(repositorio, de, para) {
  const atual = requisitos(repositorio)
  assert.ok(atual.includes(de), `${de} is in ${repositorio}`)
  writeFileSync(join(repositorio, 'docs', 'requirements.md'), atual.replace(de, para))
}

/** Someone else changes `de` to `para` and pushes it. @param {string} de @param {string} para */
function outroEnvia(de, para) {
  git(b, ['pull', '-q', '--rebase'])
  trocar(b, de, para)
  git(b, ['commit', '-qam', `outro: ${para}`])
  git(b, ['push', '-q'])
}

/** @param {string} cwd */
function configurar(cwd) {
  git(cwd, ['config', 'user.email', 'teste@exemplo.com'])
  git(cwd, ['config', 'user.name', 'Teste'])
  git(cwd, ['config', 'core.autocrlf', 'false'])
}

before(() => {
  pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'dev-flow-envio-'))).replace(/\\/g, '/')
  remoto = `${pasta}/remoto.git`
  a = `${pasta}/a`
  b = `${pasta}/b`
  git(pasta, ['init', '-q', '--bare', '-b', 'main', remoto])
  git(pasta, ['init', '-q', '-b', 'main', a])
  configurar(a)
  mkdirSync(join(a, 'docs'))
  writeFileSync(join(a, 'docs', 'requirements.md'), REQUISITOS)
  writeFileSync(join(a, 'README.md'), 'readme\n')
  git(a, ['add', '.'])
  git(a, ['commit', '-qm', 'inicio'])
  git(a, ['remote', 'add', 'origin', remoto])
  git(a, ['push', '-qu', 'origin', 'main'])
  git(pasta, ['clone', '-q', '-c', 'core.autocrlf=false', remoto, b])
  configurar(b)
  // The owner's own work in the main checkout, which a send must leave alone.
  writeFileSync(join(a, 'README.md'), 'readme, still being written\n')
})

after(() => rmSync(pasta, { recursive: true, force: true }))

test('shows what a send would commit, and commits only requirements.md, leaving the other changes, then pushes main', async () => {
  trocar(a, '## [REQ-002] Dois\n**Status**: To do since 2026-11-01.', '## [REQ-002] Dois\n**Status**: In progress since 2026-11-05.')
  const estado = await lerEnvio(a)
  assert.equal(estado.ramo, 'main')
  assert.equal(estado.upstream, 'origin/main')
  assert.deepEqual(estado.alterados, ['REQ-002'])
  assert.deepEqual(estado.outros, ['README.md'])
  assert.match(estado.diff, /\+\*\*Status\*\*: In progress since 2026-11-05\./)

  assert.equal((await enviar(a, { mensagem: '  ' })).ok, false)
  const enviado = await enviar(a, { mensagem: 'docs(requirements): update REQ-002' })
  assert.equal(enviado.ok, true, enviado.mensagem)
  assert.equal(git(remoto, ['log', '-1', '--format=%s', 'main']).trim(), 'docs(requirements): update REQ-002')
  assert.equal(git(remoto, ['show', '--name-only', '--format=', 'main']).trim(), 'docs/requirements.md')
  assert.match(git(a, ['status', '--porcelain']), /^ M README\.md$/m)
  assert.equal((await enviar(a, { mensagem: 'x' })).mudou, false)
})

test('puts the commit on top of a main that moved elsewhere, without a conflict', async () => {
  outroEnvia('## [REQ-003] Três\n**Status**: To do since 2026-11-01.', '## [REQ-003] Três\n**Status**: Blocked since 2026-11-05: waiting.')
  trocar(a, '## [REQ-001] Um\n**Status**: To do since 2026-11-01.', '## [REQ-001] Um\n**Status**: Completed on 2026-11-05.')
  const enviado = await enviar(a, { mensagem: 'docs(requirements): update REQ-001' })
  assert.equal(enviado.ok, true, enviado.mensagem)
  const final = git(remoto, ['show', 'main:docs/requirements.md'])
  assert.match(final, /REQ-001\] Um\n\*\*Status\*\*: Completed on 2026-11-05\./)
  assert.match(final, /REQ-003\] Três\n\*\*Status\*\*: Blocked since 2026-11-05: waiting\./)
  assert.match(git(a, ['status', '--porcelain']), /^ M README\.md$/m)
})

test('stops at a conflict on the same lines, shows both sides under the REQ, and pushes the side the owner picks', async () => {
  outroEnvia('**Status**: In progress since 2026-11-05.', '**Status**: Completed on 2026-11-06.')
  trocar(a, '**Status**: In progress since 2026-11-05.', '**Status**: Cancelled on 2026-11-06: dropped.')
  const parado = await enviar(a, { mensagem: 'docs(requirements): cancel REQ-002' })
  assert.equal(parado.ok, false)
  const conflito = parado.conflito
  assert.ok(conflito?.partes)
  const blocos = conflito.partes.filter(parte => parte.tipo === 'conflito')
  assert.equal(blocos.length, 1)
  assert.deepEqual(blocos[0], {
    tipo: 'conflito',
    req: { id: 'REQ-002', titulo: 'Dois' },
    remoto: ['**Status**: Completed on 2026-11-06.'],
    meu: ['**Status**: Cancelled on 2026-11-06: dropped.'],
  })
  assert.equal(await operacaoEmCurso(a), 'rebase')
  assert.equal((await enviar(a, { mensagem: 'again' })).ok, false)
  assert.equal((await resolver(a, { assinatura: 'outra', escolhas: [{ usar: 'meu' }] })).ok, false)
  assert.equal((await resolver(a, { assinatura: conflito.assinatura, escolhas: [{ texto: '<<<<<<< HEAD' }] })).ok, false)

  const resolvido = await resolver(a, { assinatura: conflito.assinatura, escolhas: [{ usar: 'meu' }] })
  assert.equal(resolvido.ok, true, resolvido.mensagem)
  assert.equal(await operacaoEmCurso(a), null)
  assert.match(git(remoto, ['show', 'main:docs/requirements.md']), /REQ-002\] Dois\n\*\*Status\*\*: Cancelled on 2026-11-06: dropped\.\n---/)
  assert.deepEqual(git(remoto, ['log', '-2', '--format=%s', 'main']).trim().split('\n'), ['docs(requirements): cancel REQ-002', 'outro: **Status**: Completed on 2026-11-06.'])
  assert.match(git(a, ['status', '--porcelain']), /^ M README\.md$/m)
})

test('gives a stopped send up: the commit stays local, the remote and the other changes as they were', async () => {
  outroEnvia('## [REQ-004] Quatro\n**Status**: To do since 2026-11-01.', '## [REQ-004] Quatro\n**Status**: In progress since 2026-11-07.')
  const remotoAntes = git(remoto, ['rev-parse', 'main']).trim()
  trocar(a, '## [REQ-004] Quatro\n**Status**: To do since 2026-11-01.', '## [REQ-004] Quatro\n**Status**: Blocked since 2026-11-07.')
  assert.ok((await enviar(a, { mensagem: 'docs(requirements): block REQ-004' })).conflito)

  const desistido = await desistir(a)
  assert.equal(desistido.ok, true, desistido.mensagem)
  assert.equal(await operacaoEmCurso(a), null)
  assert.equal(git(a, ['rev-list', '--count', 'origin/main..main']).trim(), '1')
  assert.equal(git(remoto, ['rev-parse', 'main']).trim(), remotoAntes)
  assert.match(requisitos(a), /REQ-004\] Quatro\n\*\*Status\*\*: Blocked since 2026-11-07\./)
  assert.match(git(a, ['status', '--porcelain']), /^ M README\.md$/m)
  assert.equal((await lerEnvio(a)).aFrente, 1)
})

test('reads conflict markers into parts, with or without the base section, and refuses ones that do not close', () => {
  const partes = partesDoConflito(['## [REQ-009] Nove', '<<<<<<< HEAD', 'remoto', '||||||| base', 'antes', '=======', 'meu', '>>>>>>> abc (x)', 'fim'].join('\n'))
  assert.deepEqual(partes, [
    { tipo: 'texto', linhas: ['## [REQ-009] Nove'] },
    { tipo: 'conflito', req: { id: 'REQ-009', titulo: 'Nove' }, remoto: ['remoto'], meu: ['meu'] },
    { tipo: 'texto', linhas: ['fim'] },
  ])
  assert.equal(partesDoConflito('<<<<<<< HEAD\nremoto\n=======\nmeu\n'), null)
})
