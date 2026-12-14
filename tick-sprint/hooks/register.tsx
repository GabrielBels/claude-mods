import { atom, read, update } from 'claude-code'
import type { EngineInterface, PluginOptions, Register } from 'claude-code'

import type { TickView } from '../types'
import { loadIssues } from './jira'
import { brDate, buildReport, epicLabel, fmtHours, formatDay, formatText, formatTsv, NO_LINK, parseArgs, parseDay, resolveSprint, USAGE, weekTitle } from './tick'
import type { Settings } from './tick'

const PANE = 'tick-sprint'
const TITLE = 'Tick · sprint'
// Change the tag when TickView's fields change: it declines what an earlier version stored.
const view = atom({ plugin: 'tick-sprint', key: 'view' } as const, { kind: 'empty' } as TickView, {
  shape: 'view-3',
})

const str = (o: PluginOptions, k: string, d: string) => (typeof o[k] === 'string' ? (o[k] as string) : d)
const num = (o: PluginOptions, k: string, d: number) => (typeof o[k] === 'number' ? (o[k] as number) : d)

const settingsOf = (o: PluginOptions): Settings => ({
  anchor: str(o, 'sprintAnchor', '2026-10-28'),
  sprintDays: num(o, 'sprintDays', 14),
  utcOffsetHours: num(o, 'utcOffsetHours', -3),
  activeStatuses: str(o, 'activeStatuses', 'In Development, In Progress, Ready (In Progress), Code Review, Dev Testing').split(','),
})

function show($: EngineInterface, next: TickView) {
  return update($, view, () => next)
}

type Timesheet = { from: string; to: string; hours: number; weeks: { monday: string; hours: number }[] }

/** Hours and period printed on a timesheet PDF, read by scripts/timesheet.py. */
async function readTimesheet($: EngineInterface, path: string): Promise<Timesheet> {
  const run = await $.process.run(['python3', '-I', `${$.plugin.root}/scripts/timesheet.py`, path], { timeoutMs: 20_000 })
  let found: { error?: string } & Partial<Timesheet> = {}
  try {
    found = JSON.parse(run.stdout)
  } catch {
    throw new Error('Could not read the timesheet PDF (is python3 installed?).')
  }
  if (found.error) throw new Error(found.error)
  if (!found.from || !found.to || !(found.hours && found.hours > 0)) throw new Error('The timesheet PDF has no usable hours or dates.')
  return { from: found.from, to: found.to, hours: found.hours, weeks: found.weeks ?? [] }
}

async function run($: EngineInterface, args: string, s: Settings) {
  const parsed = parseArgs(args)
  if ('error' in parsed) throw new Error(parsed.error)
  const sheet = parsed.pdf ? await readTimesheet($, parsed.pdf) : null
  const now = await $.clock.now()
  const from = sheet ? parseDay(sheet.from) : null
  const to = sheet ? parseDay(sheet.to) : null
  const sprint =
    sheet && parsed.sprint === '' && from !== null && to !== null
      ? { start: from, end: to + 1 }
      : resolveSprint(parsed.sprint, now, s)
  if ('error' in sprint) throw new Error(sprint.error)
  const hours = parsed.hours ?? sheet?.hours ?? 0
  const { issues, me, links } = await loadIssues($, formatDay(sprint.start), formatDay(sprint.end), label => show($, { kind: 'loading', label }))
  return buildReport(issues, me, s, sprint, now, hours, links, sheet?.weeks ?? [])
}

export const register: Register = (on, options) => {
  const settings = settingsOf(options)

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'tick',
      description: 'Split your sprint hours across your Jira epics, ready to log in Tick',
      argumentHint: '[<hours>] [timesheet.pdf] [-1 | YYYY-MM-DD | DD/MM | DD/MM ate DD/MM]',
    })
    return next(e)
  })

  on('command.run', { command: 'tick' }, async ($, e) => {
    await show($, { kind: 'loading', label: 'Working out the sprint…' })
    await $.ui.open({ id: PANE, title: TITLE })
    try {
      const report = await run($, e.args, settings)
      await show($, { kind: 'ready', report })
      const text = formatText(report)
      return { text, context: [`Resumo do Tick calculado pelo comando /tick:\n${text}`] }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      await show($, { kind: 'error', message })
      return { text: `/tick failed: ${message}` }
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const v = await read($, view)
    const width = Math.max(20, e.props.bodyColumns)
    const fit = (t: string) => (t.length > width ? `${t.slice(0, width - 1)}…` : t)

    if (v.kind === 'empty') return <Text dimColor>{USAGE}</Text>
    if (v.kind === 'loading') return <Text dimColor>{v.label}</Text>
    if (v.kind === 'error') return <Text color="red">{v.message}</Text>

    const r = v.report
    return (
      <Box flexDirection="column">
        <Text bold>
          Sprint {brDate(r.sprintStart)}–{brDate(r.sprintEnd)} · {fmtHours(r.totalHours)}h
        </Text>
        <Text> </Text>
        {r.weeks.map(w => (
          <Box flexDirection="column">
            <Text bold>{fit(weekTitle(w))}</Text>
            {w.totals.map(t => (
              <Box flexDirection="column">
                <Text>{fit(`${fmtHours(t.hours).padStart(6)}h  ${epicLabel(t)}`)}</Text>
                {t.epic !== '' && (t.link ? <Text dimColor>{fit(`        ${t.link}`)}</Text> : <Text color="yellow">{fit(`        ${NO_LINK}`)}</Text>)}
              </Box>
            ))}
            <Text> </Text>
          </Box>
        ))}
        {r.missingLinks.length > 0 && (
          <Box flexDirection="column">
            <Text color="yellow">Epics with no Tick link (ask the PM):</Text>
            {r.missingLinks.map(m => (
              <Text color="yellow">{fit(`  - ${m}`)}</Text>
            ))}
          </Box>
        )}
        {r.notes.length > 0 && <Text> </Text>}
        {r.notes.map(n => (
          <Text dimColor>• {n}</Text>
        ))}
        <Text> </Text>
        <Button
          key="copy"
          label="Copy (TSV)"
          onPress={() => $.ui.copy({ text: formatTsv(r), surface: e.surface })}
        />
      </Box>
    )
  })
}
