#!/usr/bin/env node
/**
 * Creates a throwaway dev-flow repository with invented REQs, PRDs and a worktree, to try the board
 * without touching a real project: `node test/exemplo.mjs <empty folder>` and then
 * `node cli.mjs serve --repo <folder>/repo`.
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const destino = process.argv[2]
if (destino === undefined) {
  process.stderr.write('usage: node test/exemplo.mjs <empty folder>\n')
  process.exit(1)
}

const raiz = join(destino, 'repo')
const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
mkdirSync(join(raiz, 'docs', 'prds'), { recursive: true })
mkdirSync(join(raiz, 'docs', 'breakdowns'), { recursive: true })

/** @type {[string, string, string, string, string | null, string | null, string[]][]} */
const reqs = [
  ['REQ-001', 'Agenda da recepção com horários livres e ocupados', 'High', 'PRD-001 (FR-1)', 'Completed on 2026-10-30.', null, ['x', 'x', 'x']],
  ['REQ-002', 'Importar planilhas diárias da recepção em lote', 'High', 'PRD-001 (FR-2)', 'In progress since 2026-11-02: começou a fase 2.', null, ['x', ' ', ' ']],
  ['REQ-003', 'Atendimento sem guia vira pendência no dia seguinte', 'Medium', 'PRD-001 (FR-3)', 'To do since 2026-11-01.', 'REQ-002 (o lote precisa existir)', [' ', ' ']],
  ['REQ-004', 'Faltas por profissional e por convênio', 'Low', 'PRD-001 (FR-4)', 'To do since 2026-11-01.', null, [' ', ' ', ' ', ' ']],
  ['REQ-005', 'Validade da coparticipação por unidade', 'High', 'PRD-002 (FR-1)', 'Blocked since 2026-11-03: aguardando a tabela do convênio.', 'REQ-002', [' ']],
  ['REQ-006', 'Forma de envio do faturamento por unidade', 'Medium', 'PRD-002 (FR-2)', 'To do since 2026-11-01.', null, [' ', ' ']],
  ['REQ-007', 'Alertas de guias esquecidas no balcão', 'Medium', 'PRD-003 (FR-1)', 'To do since 2026-11-01.', null, [' ']],
  ['REQ-008', 'Exportar o relatório mensal em PDF', 'Low', null, null, null, []],
  ['REQ-009', 'Remover o login antigo por senha fixa', 'Low', null, 'Cancelled on 2026-10-15: substituído pelo SSO.', null, []],
]
const texto = [
  '# Requirements',
  '',
  ...reqs.flatMap(([id, titulo, prioridade, fonte, status, bloqueio, criterios]) => [
    `## [${id}] ${titulo}`,
    '',
    `**Description**: ${titulo}, como a clínica pediu no piloto. Texto de exemplo para o quadro.`,
    '',
    `**Priority**: ${prioridade}`,
    ...(status === null ? [] : ['', `**Status**: ${status}`]),
    ...(fonte === null ? [] : ['', `**Source**: ${fonte}`]),
    ...(bloqueio === null ? [] : ['', `**Blocked by**: ${bloqueio}`]),
    '',
    '**Acceptance Criteria**:',
    ...criterios.map((feito, indice) => `- [${feito}] critério ${indice + 1} de ${titulo.toLowerCase()}`),
    '',
    '---',
    '',
  ]),
].join('\n')
writeFileSync(join(raiz, 'docs', 'requirements.md'), texto)
for (const [id, titulo] of [['PRD-001', 'Agenda e atendimentos'], ['PRD-002', 'Condições do convênio por unidade'], ['PRD-003', 'Guias sem retorno']]) {
  writeFileSync(join(raiz, 'docs', 'prds', `${id}-exemplo.md`), `# ${id}: ${titulo}\n\n> Status: Approved\n> Priority: High\n\n## Summary\n\n${titulo}: resumo de exemplo.\n`)
}
writeFileSync(join(raiz, 'docs', 'breakdowns', 'REQ-002-importar-breakdown.md'), '# REQ-002 breakdown\n')
git(destino, 'init', '-q', '-b', 'main', raiz)
git(raiz, 'config', 'user.email', 'exemplo@exemplo.com')
git(raiz, 'config', 'user.name', 'Exemplo')
git(raiz, 'config', 'core.autocrlf', 'false')
git(raiz, 'add', '.')
git(raiz, 'commit', '-q', '-m', 'Exemplo de quadro dev-flow')
// A worktree working on REQ-006, which it already put in progress.
const worktree = join(destino, 'wt-req-006')
git(raiz, 'worktree', 'add', '-q', '-b', 'claude/req-006-envio', worktree)
writeFileSync(join(worktree, 'docs', 'requirements.md'), texto.replace(/(## \[REQ-006\][\s\S]*?\*\*Status\*\*: )To do since 2026-11-01\./, '$1In progress since 2026-11-04: começou o envio.'))
process.stdout.write(`${raiz}\n`)
