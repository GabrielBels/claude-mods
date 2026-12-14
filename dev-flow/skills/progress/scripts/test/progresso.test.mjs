import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lerRequisitos } from '../../../../board/lib/requisitos.mjs'
import {
  bloqueadoresDe,
  calcularOndas,
  corrigirStatus,
  datasPorReq,
  entregasPorReq,
  lerBreakdown,
  marcarCaixasDoBreakdown,
  ordenar,
  problemasDeMarcacao,
  quantosDesbloqueia,
  sobreposicoes,
} from '../lib/progresso.mjs'

const REQUISITOS = [
  '# Requirements',
  '## [REQ-001] Base pronta',
  '**Priority**: High',
  '**Acceptance Criteria**:',
  '- [x] feito',
  '---',
  '## [REQ-002] Concluída fora do formato',
  '**Status**: Done — verified on main.',
  '- [x] feito',
  '---',
  '## [REQ-003] Em curso',
  '**Status**: In progress since 2026-11-01.',
  '- [x] metade',
  '- [ ] resto',
  '---',
  '## [REQ-004] Espera a 3',
  '**Priority**: Low',
  '**Rank**: 10',
  '- [ ] algo',
  '---',
  '## [REQ-005] Livre e alta',
  '**Priority**: High',
  '**Rank**: 30',
  '- [ ] algo',
  '---',
  '## [REQ-006] Livre e média, libera a 7',
  '**Priority**: Medium',
  '**Rank**: 20',
  '- [ ] algo',
  '---',
  '## [REQ-007] Espera a 6',
  '**Blocked by**: REQ-006',
  '- [ ] algo',
  '---',
  '## [REQ-008] Parada fora do board',
  '**Status**: On hold since 2026-10-20, waiting for the clinic.',
  '- [ ] algo',
  '---',
  '## [REQ-009] Espera a 8',
  '**Blocked by**: REQ-008',
  '- [ ] algo',
  '---',
].join('\n')

const reqs = lerRequisitos(REQUISITOS, [])

/** @param {string} proximaAcao @param {string[]} [arquivos] */
function breakdown(proximaAcao, arquivos = []) {
  return lerBreakdown(['# x', '> Status: Approved', `> Next action: ${proximaAcao}`, ...arquivos.map(arquivo => `**Files**: ${arquivo}`)].join('\n'))
}

test('reads the durable header, the Blocked by and Blocks lines, the files and the boxes of a breakdown', () => {
  const lido = lerBreakdown(
    [
      '# REQ-168',
      '> Status: Approved',
      '> Next action: Blocked by REQ-167 and REQ-161; once they are merged, run define-goal',
      '**Blocked by**: REQ-167 (rule) and REQ-161 (convênio). **Blocks**: REQ-166, which extends Task 5. Also REQ-170.',
      '**Files**: `ListarPendencias.cs` (:438-439), `Pages/Index.cshtml:116-126`, a new migration under `src/Migrations/`, `pt-BR.json`.',
      '## Task 1',
      '- [ ] feito no código',
      '- [x] já marcado',
      '## Owner operation (release)',
      '- [ ] rodar o SQL em produção',
      '```',
      '- [ ] dentro de bloco de código',
      '```',
    ].join('\n'),
  )

  assert.equal(lido.status, 'Approved')
  assert.match(lido.proximaAcao ?? '', /^Blocked by REQ-167/)
  assert.equal(lido.bloqueadoPor, 'REQ-167 (rule) and REQ-161 (convênio).')
  assert.deepEqual(lido.bloqueia, ['REQ-166'])
  assert.deepEqual(lido.arquivos, ['ListarPendencias.cs', 'Pages/Index.cshtml', 'src/Migrations/', 'pt-BR.json'])
  assert.equal(lido.migration, true)
  assert.deepEqual([lido.caixasAbertas, lido.caixasFeitas, lido.caixasCorrigiveis], [2, 1, 1])
})

test('blockers come from requirements.md, the Next action and the Blocks of other breakdowns, never from a sentence that says it is not a blocker', () => {
  const breakdowns = new Map([
    ['REQ-007', breakdown('Blocked by REQ-005 and REQ-001; once they are merged, run define-goal')],
    ['REQ-003', breakdown('Run define-goal')],
    ['REQ-004', lerBreakdown('# x\n**Blocked by**: REQ-003 (the screen). REQ-006 rewrites the view and is not a blocker: the second to merge rebases.')],
    ['REQ-005', lerBreakdown('# x\n**Blocks**: REQ-009.')],
  ])
  const porId = new Map(reqs.map(req => [req.id, req]))

  assert.deepEqual(bloqueadoresDe(/** @type {any} */ (porId.get('REQ-007')), breakdowns), [
    { id: 'REQ-006', fonte: 'requirements.md' },
    { id: 'REQ-005', fonte: 'breakdown (Next action)' },
    { id: 'REQ-001', fonte: 'breakdown (Next action)' },
  ])
  assert.deepEqual(bloqueadoresDe(/** @type {any} */ (porId.get('REQ-004')), breakdowns), [{ id: 'REQ-003', fonte: 'breakdown (Blocked by)' }])
  assert.deepEqual(
    bloqueadoresDe(/** @type {any} */ (porId.get('REQ-009')), breakdowns).map(bloqueador => bloqueador.id),
    ['REQ-008', 'REQ-005'],
  )
  assert.deepEqual(bloqueadoresDe(/** @type {any} */ (porId.get('REQ-007')), breakdowns, new Set(['REQ-007:REQ-005'])).map(bloqueador => bloqueador.id), ['REQ-006', 'REQ-001'])
})

test('waves: free REQs and the one in progress make wave 1, what waits for them the next, and an external block takes its dependents out', () => {
  const bloqueadores = new Map([
    ['REQ-004', [{ id: 'REQ-003', fonte: 'x' }]],
    ['REQ-007', [{ id: 'REQ-006', fonte: 'x' }]],
    ['REQ-009', [{ id: 'REQ-008', fonte: 'x' }]],
    ['REQ-005', [{ id: 'REQ-001', fonte: 'x' }]],
  ])
  const { nivel, externos, ciclos } = calcularOndas(reqs, bloqueadores)

  assert.deepEqual(Object.fromEntries(nivel), { 'REQ-003': 1, 'REQ-004': 2, 'REQ-005': 1, 'REQ-006': 1, 'REQ-007': 2 })
  assert.deepEqual(Object.fromEntries(externos), { 'REQ-008': 'On hold since 2026-10-20, waiting for the clinic.', 'REQ-009': 'espera REQ-008' })
  assert.deepEqual(ciclos, [])
})

test('a dependency cycle leaves its members without a wave and is reported once', () => {
  const bloqueadores = new Map([
    ['REQ-005', [{ id: 'REQ-006', fonte: 'x' }]],
    ['REQ-006', [{ id: 'REQ-005', fonte: 'x' }]],
    ['REQ-007', [{ id: 'REQ-006', fonte: 'x' }]],
  ])
  const { nivel, externos, ciclos } = calcularOndas(reqs, bloqueadores)

  assert.equal(ciclos.length, 1)
  assert.deepEqual([...(ciclos[0] ?? [])].sort(), ['REQ-005', 'REQ-006'])
  assert.equal(nivel.has('REQ-005') || nivel.has('REQ-006') || nivel.has('REQ-007'), false)
  assert.equal(externos.get('REQ-007'), 'espera REQ-006')
})

test('a REQ in the Backlog is never queued: no wave, nothing it unblocks counts, and what waits for it has no wave', () => {
  const texto = [
    '## [REQ-1] Base na fila',
    '## [REQ-2] Ideia futura',
    '**Status**: Backlog since 2026-11-28: future idea.',
    '**Blocked by**: REQ-1',
    '- [x] a',
    '- [ ] b',
    '## [REQ-3] Espera a ideia',
    '**Blocked by**: REQ-2',
    '## [REQ-4] Ideia fora do formato',
    '**Status**: Backlog until 2026-11-20, waiting for demand.',
  ].join('\n')
  const todos = lerRequisitos(texto, [])
  const bloqueadores = new Map(todos.map(req => [req.id, bloqueadoresDe(req, new Map())]))
  const { nivel, externos } = calcularOndas(todos, bloqueadores)

  assert.deepEqual([...nivel], [['REQ-1', 1]])
  assert.equal(externos.get('REQ-3'), 'espera REQ-2, no backlog')
  assert.deepEqual(quantosDesbloqueia(todos, bloqueadores).get('REQ-1'), [])
  const problemas = problemasDeMarcacao(todos, new Map(), new Map([['REQ-2', { data: '2026-11-28', assunto: 'docs: REQ-2 (#9)' }]]))
  assert.deepEqual(problemas.talvezConcluido, [])
  assert.deepEqual(problemas.foraDoFormato.map(item => item.id), ['REQ-4'])
  // The fix writes the board format, keeps the reason and stays in the Backlog.
  const corrigido = corrigirStatus(texto, todos, new Set(['REQ-4']), new Map(), '2026-11-28').texto
  assert.match(corrigido, /\*\*Status\*\*: Backlog since 2026-11-20: waiting for demand\.\n- Before: Backlog until/)
  assert.equal(lerRequisitos(corrigido, []).find(req => req.id === 'REQ-4')?.situacao, 'backlog')
})

test('a blocker missing from requirements.md keeps the REQ out of the waves', () => {
  const { nivel, externos } = calcularOndas(reqs, new Map([['REQ-005', [{ id: 'REQ-404', fonte: 'x' }]]]))

  assert.equal(nivel.has('REQ-005'), false)
  assert.equal(externos.get('REQ-404'), 'não está no requirements.md')
  assert.equal(externos.get('REQ-005'), 'espera REQ-404')
})

test('the four orders sort a wave, every tie ending in the number', () => {
  const onda = reqs.filter(req => ['REQ-004', 'REQ-005', 'REQ-006', 'REQ-007'].includes(req.id))
  const bloqueadores = new Map([['REQ-007', [{ id: 'REQ-006', fonte: 'x' }]]])
  const desbloqueia = quantosDesbloqueia(reqs, bloqueadores)
  const ids = (/** @type {any} */ ordem) => ordenar(onda, ordem, desbloqueia).map(req => req.id)

  assert.deepEqual(ids('numero'), ['REQ-004', 'REQ-005', 'REQ-006', 'REQ-007'])
  assert.deepEqual(ids('rank'), ['REQ-004', 'REQ-006', 'REQ-005', 'REQ-007'])
  assert.deepEqual(ids('prioridade'), ['REQ-005', 'REQ-006', 'REQ-004', 'REQ-007'])
  assert.deepEqual(ids('desbloqueio'), ['REQ-006', 'REQ-004', 'REQ-005', 'REQ-007'])
  assert.deepEqual(desbloqueia.get('REQ-006'), ['REQ-007'])
})

test('overlaps inside a wave: the same file, a folder-qualified one matching its longer path, and two migrations', () => {
  const breakdowns = new Map([
    ['REQ-005', breakdown('x', ['`src/Web/Pages/Index.cshtml` and `pt-BR.json`, a new migration'])],
    ['REQ-006', breakdown('x', ['`Pages/Index.cshtml:12`, `Analise/Index.cshtml` and a migration'])],
    ['REQ-007', breakdown('x', ['`Index.cshtml` only'])],
  ])

  assert.deepEqual(sobreposicoes(['REQ-005', 'REQ-006', 'REQ-007'], breakdowns), [
    { a: 'REQ-005', b: 'REQ-006', arquivos: ['src/Web/Pages/Index.cshtml'], migrations: true },
  ])
})

test('history: the newest date that cites each REQ, and what landed on main through a merge from its branch or a squashed PR, never a breakdown branch or a sync into a REQ branch', () => {
  const log = ['2026-11-10\tMerge pull request #108 from dono/feat/req-005-tela', '2026-11-08\tfeat(x): REQ-005 tela (#107)', '2026-11-09\tdocs: REQ-006 breakdown'].join('\n')
  const principal = [
    '2026-11-10\tMerge pull request #108 from dono/feat/req-005-tela',
    '2026-11-09\tMerge pull request #99 from dono/claude/breakdown-req-006',
    "2026-11-08\tMerge branch 'main' into feat/req-008-sync",
    "2026-11-08\tMerge remote-tracking branch 'origin/main' into feat/req-009-sync",
    '2026-11-07\tfeat(y): REQ-007 parte 1 (#90)',
    '2026-11-06\tdocs(breakdown): REQ-004 aprovado',
  ].join('\n')

  assert.deepEqual(Object.fromEntries(datasPorReq(log)), { 'REQ-005': '2026-11-10', 'REQ-006': '2026-11-09' })
  assert.deepEqual(Object.fromEntries(entregasPorReq(principal)), {
    'REQ-005': { data: '2026-11-10', assunto: 'Merge pull request #108 from dono/feat/req-005-tela' },
    'REQ-007': { data: '2026-11-07', assunto: 'feat(y): REQ-007 parte 1 (#90)' },
  })
})

test('marking problems: no Status, Status out of format, done with open boxes, all boxes with an open Status, open breakdown boxes, landed but open', () => {
  const texto = [
    REQUISITOS,
    '## [REQ-010] Diz concluída, caixa aberta',
    '**Status**: Completed on 2026-11-02.',
    '- [x] a',
    '- [ ] b',
    '---',
    '## [REQ-011] Caixas todas, Status em andamento',
    '**Status**: In progress since 2026-11-03.',
    '- [x] a',
    '---',
  ].join('\n')
  const todos = lerRequisitos(texto, [])
  const breakdowns = new Map([
    ['REQ-001', lerBreakdown('# x\n## Task 1\n- [ ] a\n## Owner operation\n- [ ] b')],
    ['REQ-002', lerBreakdown('# x\n## Owner operation (release)\n- [ ] only the owner')],
  ])
  const entregas = new Map([['REQ-005', { data: '2026-11-10', assunto: 'Merge pull request #108 from dono/feat/req-005-tela' }]])
  const problemas = problemasDeMarcacao(todos, breakdowns, entregas)

  assert.deepEqual(problemas.semStatus, ['REQ-001'])
  assert.deepEqual(problemas.foraDoFormato.map(item => item.id).sort(), ['REQ-002', 'REQ-008'])
  assert.deepEqual(problemas.concluidoComCaixasAbertas, [{ id: 'REQ-010', criterios: '1/2' }])
  assert.deepEqual(problemas.caixasCompletasStatusAberto, [{ id: 'REQ-011', status: 'In progress since 2026-11-03.' }])
  assert.deepEqual(problemas.breakdownComCaixasAbertas, [{ id: 'REQ-001', abertas: 2, corrigiveis: 1 }])
  assert.deepEqual(problemas.talvezConcluido, [{ id: 'REQ-005', situacao: 'afazer', data: '2026-11-10', assunto: 'Merge pull request #108 from dono/feat/req-005-tela' }])
})

test('a Status in the board format with a reason that does not start with a colon is not out of format', () => {
  const problemas = problemasDeMarcacao(lerRequisitos('## [REQ-001] x\n**Status**: Cancelled on 2026-11-04 by owner decision.\n- [ ] a', []), new Map(), new Map())

  assert.deepEqual(problemas.foraDoFormato, [])
})

test('fixing Status: done by boxes gets Completed on with the history date, an old Status keeps its date and stays below as Before, an unknown date says so', () => {
  const ids = new Set(['REQ-001', 'REQ-002', 'REQ-008'])
  const { texto, mudancas } = corrigirStatus(REQUISITOS, reqs, ids, new Map([['REQ-001', '2026-07-01']]), '2026-11-12')

  assert.match(texto, /## \[REQ-001\] Base pronta\n\*\*Priority\*\*: High\n\n\*\*Status\*\*: Completed on 2026-07-01: date of the last commit on main that cites it\.\n/)
  assert.match(texto, /\*\*Status\*\*: Completed on 2026-11-12: completion date unknown, recorded on 2026-11-12\.\n- Before: Done — verified on main\./)
  assert.match(texto, /\*\*Status\*\*: Blocked since 2026-10-20: waiting for the clinic\.\n- Before: On hold since 2026-10-20, waiting for the clinic\./)
  assert.equal(mudancas.length, 3)
  assert.deepEqual(problemasDeMarcacao(lerRequisitos(texto, []), new Map(), new Map()).foraDoFormato, [])
})

test('checking breakdown boxes skips the owner sections and code blocks, and keeps CRLF', () => {
  const { texto, marcadas } = marcarCaixasDoBreakdown(['## Task 1', '- [ ] a', '  * [ ] b', '## Owner operation (release)', '- [ ] c', '## Task 2', '```', '- [ ] d', '```'].join('\r\n'))

  assert.equal(marcadas, 2)
  assert.equal(texto, ['## Task 1', '- [x] a', '  * [x] b', '## Owner operation (release)', '- [ ] c', '## Task 2', '```', '- [ ] d', '```'].join('\r\n'))
})
