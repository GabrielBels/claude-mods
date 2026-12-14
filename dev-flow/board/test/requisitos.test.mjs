import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COLUNAS, NOMES, camposDaSecao, colunaDe,escreverPrioridade, escreverRank, escreverStatus, bloqueioPendenteDe, lerRequisitos, porRank, textoDoStatus } from '../lib/requisitos.mjs'

const REQUISITOS = [
  '# Requirements',
  '## [REQ-001] Casa de Rações',
  '**Description**: Vende ração no balcão.',
  '**Priority**: High',
  '**Source**: PRD-001 (FR-1)',
  '**Acceptance Criteria**:',
  '- [x] vende sem rede',
  '- [ ] imprime o recibo',
  '---',
  '## [REQ-002] Em curso',
  '**Status**: In progress since 2026-11-01.',
  '**Rank**: 20',
  '## [REQ-003] Parado',
  '**Status**: Blocked since 2026-10-20 by REQ-002.',
  '**Blocked by**: REQ-002 (em curso)',
  '```',
  '## [REQ-999] dentro de um bloco de código',
  '```',
].join('\n')

test('reads each REQ with status, column, criteria, priority, epics, blocker and rank, newest first, outside code blocks', () => {
  const reqs = lerRequisitos(REQUISITOS, ['REQ-001-casa-breakdown.md'])

  assert.deepEqual(
    reqs.map(req => [req.id, req.situacao, `${req.criteriosFeitos}/${req.criteriosTotal}`, req.prioridade, req.prds, req.bloqueadoPor, req.rank, req.breakdown]),
    [
      ['REQ-003', 'bloqueado', '0/0', null, [], 'REQ-002 (em curso)', null, null],
      ['REQ-002', 'andamento', '0/0', null, [], null, 20, null],
      ['REQ-001', 'andamento', '1/2', 'High', ['PRD-001'], null, null, 'REQ-001-casa-breakdown.md'],
    ],
  )
})

test('what still blocks: the named REQs that are missing or neither done nor cancelled, or the text when it names none', () => {
  const reqs = lerRequisitos(
    [
      '## [REQ-1] Feito',
      '**Status**: Completed on 2026-11-01.',
      '## [REQ-2] Cancelado',
      '**Status**: Cancelled on 2026-11-01.',
      '## [REQ-3] Em curso',
      '**Status**: In progress since 2026-11-01.',
      '## [REQ-4] Depois dos encerrados',
      '**Blocked by**: REQ-1, which adds the table; REQ-2 (owner, 2026-11-04)',
      '## [REQ-5] Um ainda em curso',
      '**Blocked by**: REQ-1, REQ-3',
      '## [REQ-6] Fora do quadro',
      '**Blocked by**: aprovação do jurídico',
      '## [REQ-7] REQ que não existe',
      '**Blocked by**: REQ-99',
      '## [REQ-8] Sem bloqueio',
    ].join('\n'),
    [],
  )

  const pendentes = Object.fromEntries(reqs.map(req => [req.id, req.bloqueioPendente]))
  assert.deepEqual(pendentes, {
    'REQ-1': null,
    'REQ-2': null,
    'REQ-3': null,
    'REQ-4': null,
    'REQ-5': 'REQ-3',
    'REQ-6': 'aprovação do jurídico',
    'REQ-7': 'REQ-99',
    'REQ-8': null,
  })
  // The blocker text stays for the REQ's detail even when it no longer holds.
  assert.equal(reqs.find(req => req.id === 'REQ-4')?.bloqueadoPor, 'REQ-1, which adds the table; REQ-2 (owner, 2026-11-04)')
  // Against another set of REQs, as the board does with each worktree's changes on top of main.
  const req5 = reqs.find(req => req.id === 'REQ-5')
  assert.ok(req5 !== undefined)
  assert.equal(bloqueioPendenteDe(req5, reqs.map(req => (req.id === 'REQ-3' ? { ...req, situacao: 'concluido' } : req))), null)
})

test('orders a column by Rank, the unranked after the ranked in the order they came', () => {
  const reqs = lerRequisitos(['## [REQ-3] C', '**Rank**: 20', '## [REQ-2] B', '## [REQ-1] A', '**Rank**: 10', '## [REQ-4] D', '**Rank**: alto'].join('\n'), [])

  assert.deepEqual([...reqs].sort(porRank).map(req => req.id), ['REQ-1', 'REQ-3', 'REQ-4', 'REQ-2'])
})

test('writes the Status keeping the old one as history, or after Priority, in the file line endings', () => {
  const crlf = REQUISITOS.replace(/\n/g, '\r\n')
  const movido = escreverStatus(crlf, 'REQ-002', textoDoStatus('concluido', '2026-11-05', 'merged.'))

  assert.ok(movido?.includes('**Status**: Completed on 2026-11-05: merged.\r\n- Before: In progress since 2026-11-01.\r\n'))
  assert.ok(escreverStatus(REQUISITOS, 'REQ-001', 'To do since 2026-11-05.')?.includes('**Priority**: High\n\n**Status**: To do since 2026-11-05.'))
  assert.equal(escreverStatus(REQUISITOS, 'REQ-404', 'x'), null)
})

test('writes the Rank in place, or after the Status and its history', () => {
  assert.ok(escreverRank(REQUISITOS, 'REQ-002', 10)?.includes('**Status**: In progress since 2026-11-01.\n**Rank**: 10\n'))
  const comHistorico = escreverStatus(REQUISITOS, 'REQ-003', 'To do since 2026-11-05.') ?? ''
  assert.ok(escreverRank(comHistorico, 'REQ-003', 30)?.includes('- Before: Blocked since 2026-10-20 by REQ-002.\n**Rank**: 30\n'))
  assert.ok(escreverRank(REQUISITOS, 'REQ-001', 10)?.includes('**Priority**: High\n**Rank**: 10\n'))
})

test('writes the Priority in place, or where the format puts it: after the Description, before the Status, after the heading', () => {
  assert.ok(escreverPrioridade(REQUISITOS.replace(/\n/g, '\r\n'), 'REQ-001', 'Low')?.includes('**Description**: Vende ração no balcão.\r\n**Priority**: Low\r\n'))
  const semPrioridade = REQUISITOS.replace('**Priority**: High\n', '')
  assert.ok(escreverPrioridade(semPrioridade, 'REQ-001', 'Medium')?.includes('**Description**: Vende ração no balcão.\n\n**Priority**: Medium\n**Source**'))
  assert.ok(escreverPrioridade(REQUISITOS, 'REQ-002', 'High')?.includes('## [REQ-002] Em curso\n**Priority**: High\n\n**Status**: In progress'))
  assert.ok(escreverPrioridade('## [REQ-010] Só o título\n', 'REQ-010', 'Low')?.startsWith('## [REQ-010] Só o título\n\n**Priority**: Low\n'))
  assert.equal(escreverPrioridade(REQUISITOS, 'REQ-404', 'Low'), null)
})

test('splits a section into its fields and names columns in English or Portuguese', () => {
  const campos = camposDaSecao(['## [REQ-001] A', '**Description**: Vende.', 'mais texto', '**Acceptance Criteria**:', '- [ ] x', '---'].join('\n'))

  assert.deepEqual(campos, [
    { nome: 'Description', texto: 'Vende.\nmais texto' },
    { nome: 'Acceptance Criteria', texto: '- [ ] x' },
  ])
  assert.deepEqual(['in-progress', 'Done', 'a fazer', 'bloqueados', 'x'].map(colunaDe), ['andamento', 'concluido', 'afazer', 'bloqueado', null])
})

test('Backlog is its own column, before To do: a Status saying so keeps the REQ out of To do and In progress, whatever its boxes', () => {
  assert.deepEqual(COLUNAS.slice(0, 2), ['backlog', 'afazer'])
  assert.equal(NOMES.backlog, 'Backlog')
  assert.equal(colunaDe('Backlog'), 'backlog')
  const reqs = lerRequisitos(
    [
      '## [REQ-3] Ideia futura',
      '**Status**: Backlog since 2026-11-28: future idea.',
      '- [ ] a',
      '## [REQ-2] Ideia parcialmente feita',
      '**Status**: Backlog since 2026-11-28.',
      '- [x] a',
      '- [ ] b',
      '## [REQ-1] Depende da ideia',
      '**Blocked by**: REQ-3',
    ].join('\n'),
    [],
  )

  assert.deepEqual(reqs.map(req => [req.id, req.situacao]), [['REQ-3', 'backlog'], ['REQ-2', 'backlog'], ['REQ-1', 'afazer']])
  assert.equal(reqs[2]?.bloqueioPendente, 'REQ-3')
})

test('a move to Backlog writes `Backlog since <date>: <reason>.`, which reads back as Backlog and keeps the old Status', () => {
  const status = textoDoStatus('backlog', '2026-11-28', 'future idea, not to be implemented yet')
  assert.equal(status, 'Backlog since 2026-11-28: future idea, not to be implemented yet.')

  const movido = escreverStatus(REQUISITOS, 'REQ-002', status) ?? ''
  assert.ok(movido.includes(`**Status**: ${status}\n- Before: In progress since 2026-11-01.\n`))
  assert.equal(lerRequisitos(movido, []).find(req => req.id === 'REQ-002')?.situacao, 'backlog')
})
