import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'progresso.mjs')

/** @param {string} cwd @param {string[]} args */
function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}

let pasta = ''

before(() => {
  pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'dev-flow-progress-')))
  git(pasta, ['init', '-q', '-b', 'main'])
  git(pasta, ['config', 'user.name', 'dono'])
  git(pasta, ['config', 'user.email', 'dono@example.com'])
  git(pasta, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(
    join(pasta, 'requirements.md'),
    ['# Requirements', '## [REQ-001] Seeds', '**Status**: To do since 2026-11-01.', '- [ ] seeds insert only', '---', '## [REQ-002] Outra', '- [ ] algo', '---', ''].join('\n'),
  )
  git(pasta, ['add', '-A'])
  git(pasta, ['commit', '-q', '-m', 'docs: requirements'])
  // A branch forks from main before REQ-001's PR merges.
  git(pasta, ['checkout', '-q', '-b', 'feat/req-002-outra'])
  writeFileSync(join(pasta, 'outra.txt'), 'outra\n')
  git(pasta, ['add', '-A'])
  git(pasta, ['commit', '-q', '-m', 'feat: outra'])
  // REQ-001's PR merges into main.
  git(pasta, ['checkout', '-q', 'main'])
  git(pasta, ['checkout', '-q', '-b', 'feat/req-001-seeds'])
  writeFileSync(join(pasta, 'seeds.txt'), 'seeds\n')
  git(pasta, ['add', '-A'])
  git(pasta, ['commit', '-q', '-m', 'feat: seeds'])
  git(pasta, ['checkout', '-q', 'main'])
  git(pasta, ['merge', '-q', '--no-ff', 'feat/req-001-seeds', '-m', 'Merge pull request #83 from dono/feat/req-001-seeds'])
  // The other branch merges main in, and main fast-forwards to it: PR #83 is now off main's first-parent line.
  git(pasta, ['checkout', '-q', 'feat/req-002-outra'])
  git(pasta, ['merge', '-q', '--no-ff', 'main', '-m', "Merge branch 'main' into feat/req-002-outra"])
  git(pasta, ['checkout', '-q', 'main'])
  git(pasta, ['merge', '-q', '--ff-only', 'feat/req-002-outra'])
})

after(() => rmSync(pasta, { recursive: true, force: true }))

test('a PR merge outside main first-parent line still counts as landed on main', () => {
  assert.doesNotMatch(git(pasta, ['log', 'main', '--first-parent', '--format=%s']), /#83/)
  const relatorio = JSON.parse(execFileSync('node', [SCRIPT, '--repo', pasta], { cwd: pasta, encoding: 'utf8' }))

  assert.deepEqual(
    relatorio.marcacao.talvezConcluido.map((/** @type {{ id: string, assunto: string }} */ item) => [item.id, item.assunto]),
    [['REQ-001', 'Merge pull request #83 from dono/feat/req-001-seeds']],
  )
})
