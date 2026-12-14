// Pure sprint/time math: no `$`, so the tests drive it directly.
import type { EpicHours, IssueTime, TickReport, WeekHours } from '../types'

export type Settings = {
  anchor: string
  sprintDays: number
  utcOffsetHours: number
  activeStatuses: string[]
}

export type ChangeItem = {
  field: string
  from: string | null
  to: string | null
  fromString: string | null
  toString: string | null
}

export type History = { created: number; items: ChangeItem[] }

export type Issue = {
  key: string
  summary: string
  status: string
  assigneeId: string | null
  epic: string
  epicName: string
  histories: History[]
  /** the changelog came back cut and its oldest entry falls inside the sprint */
  isChangelogPartial: boolean
}

export type Sprint = { start: number; end: number }

/** Hours of one calendar week (Monday `YYYY-MM-DD`) as printed on a timesheet. */
export type SheetWeek = { monday: string; hours: number }

const DAY = 86_400_000
const HOUR = 3_600_000
const STEP = 0.25

/** Day number (days since 1970-01-01) of `AAAA-MM-DD`, or null. */
export const parseDay = (text: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim())
  if (!m) return null
  const [, y = '', mo = '', d = ''] = m
  return Math.floor(Date.UTC(+y, +mo - 1, +d) / DAY)
}

export const formatDay = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10)

const dayOf = (ms: number, offset: number): number => Math.floor((ms + offset * HOUR) / DAY)
export const dayStart = (day: number, offset: number): number => day * DAY - offset * HOUR
const isWeekday = (day: number): boolean => {
  const w = new Date(day * DAY).getUTCDay()
  return w >= 1 && w <= 5
}

export const USAGE =
  'Use /tick [<hours>] [timesheet.pdf] [-1 | +1 | YYYY-MM-DD | DD/MM | DD/MM ate DD/MM], e.g. /tick 72, /tick 75.5 -1 or /tick "C:\\timesheet.pdf". The PDF supplies the hours and the dates when you leave them out.'

const PDF = /"[^"]+\.pdf"|'[^']+\.pdf'|(?:[A-Za-z]:[\\/]|[\\/~])[^"']*?\.pdf/i

/** `[horas] [timesheet.pdf] [sprint ou período]`: the hours, the timesheet to read them from, then which dates. */
export const parseArgs = (
  args: string,
): { hours: number | null; pdf: string | null; sprint: string } | { error: string } => {
  let text = args.trim()
  const found = PDF.exec(text)
  const pdf = found ? found[0].replace(/^["']|["']$/g, '') : null
  if (found) text = `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`.trim()

  const [first = '', ...rest] = text.split(/\s+/)
  const m = /^(\d+(?:[.,]\d+)?)h?$/i.exec(first)
  const hours = m ? Number((m[1] ?? '').replace(',', '.')) : null
  if (hours !== null && !(hours > 0)) return { error: `Give the hours you worked. ${USAGE}` }
  if (hours === null && !pdf) return { error: `Give the hours you worked in the sprint, or a timesheet PDF. ${USAGE}` }
  return { hours, pdf, sprint: (hours === null ? text : rest.join(' ')).trim() }
}

const toDay = (text: string, year: number): number | null => {
  const br = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text)
  if (!br) return parseDay(text)
  const [, dd = '', mm = '', yyyy = String(year)] = br
  return parseDay(`${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`)
}

/** `DD/MM ate DD/MM` (also `to`, `a`, `..`, `-`): a date range, the last day included; null when `text` is not one. */
export const parseRange = (text: string, todayDay: number): Sprint | { error: string } | null => {
  const t = text.trim()
  const parts = t.split(/\s+(?:ate|até|a|to|-|–|—)\s+|\.\./i)
  const compact = /^(\d{1,2}\/\d{1,2}(?:\/\d{4})?)-(\d{1,2}\/\d{1,2}(?:\/\d{4})?)$/.exec(t)
  const m = parts.length === 2 ? parts : compact ? [compact[1], compact[2]] : null
  if (!m) return null
  const year = new Date(todayDay * DAY).getUTCFullYear()
  const from = toDay(m[0] ?? '', year)
  let to = toDay(m[1] ?? '', year)
  if (from === null || to === null) return null
  // `20/12 ate 05/01` with no year spans the new year
  if (to < from && !/\d{4}/.test(m[1] ?? '')) to = toDay(m[1] ?? '', year + 1) ?? to
  if (to < from) return { error: `The range ends before it starts: "${text.trim()}".` }
  return { start: from, end: to + 1 }
}

/**
 * The sprint an argument names: empty for the current one, `-1`/`+1` relative
 * to it, a date inside it (`AAAA-MM-DD`, `DD/MM` or `DD/MM/AAAA`) or a date
 * range (`DD/MM ate DD/MM`), which is used as given.
 */
export const resolveSprint = (arg: string, nowMs: number, s: Settings): Sprint | { error: string } => {
  const anchor = parseDay(s.anchor)
  if (anchor === null) return { error: `Invalid sprint anchor: "${s.anchor}" (use YYYY-MM-DD).` }
  if (!(s.sprintDays > 0)) return { error: `Invalid sprint length: ${s.sprintDays}.` }

  const today = dayOf(nowMs, s.utcOffsetHours)
  const text = arg.trim()
  let target = today
  let shift = 0

  const range = parseRange(text, today)
  if (range) return range

  if (/^[+-]\d{1,3}$/.test(text) || text === '0') {
    shift = Number(text)
  } else if (text !== '') {
    const day = toDay(text, new Date(today * DAY).getUTCFullYear())
    if (day === null) return { error: `Unknown sprint "${text}". ${USAGE}` }
    target = day
  }

  const k = Math.floor((target - anchor) / s.sprintDays) + shift
  const start = anchor + k * s.sprintDays
  return { start, end: start + s.sprintDays }
}

/**
 * Milliseconds the issue spent in an active status while assigned to `me`,
 * inside [fromMs, toMs), weekends left out.
 */
export const activeMs = (issue: Issue, me: string, s: Settings, fromMs: number, toMs: number): number => {
  const active = new Set(s.activeStatuses.map(x => x.trim().toLowerCase()).filter(Boolean))
  const hs = [...issue.histories].sort((a, b) => a.created - b.created)
  const first = (field: string): ChangeItem | undefined => {
    for (const h of hs) for (const it of h.items) if (it.field === field) return it
    return undefined
  }
  const firstStatus = first('status')
  const firstAssignee = first('assignee')
  let status: string | null = firstStatus ? firstStatus.fromString : issue.status
  let assignee: string | null = firstAssignee ? firstAssignee.from : issue.assigneeId
  let total = 0

  const add = (a: number, b: number) => {
    if (assignee !== me || status === null || !active.has(status.toLowerCase())) return
    let t = Math.max(a, fromMs)
    const hi = Math.min(b, toMs)
    while (t < hi) {
      const d = dayOf(t, s.utcOffsetHours)
      const next = Math.min(hi, dayStart(d + 1, s.utcOffsetHours))
      if (isWeekday(d)) total += next - t
      t = next
    }
  }

  let cursor = -Infinity
  for (const h of hs) {
    add(cursor, h.created)
    for (const it of h.items) {
      if (it.field === 'status') status = it.toString ?? status
      if (it.field === 'assignee') assignee = it.to
    }
    cursor = h.created
  }
  add(cursor, Infinity)
  return total
}

/** Splits `total` hours by weight in steps of 0.25h, the parts summing to `total` rounded to 0.25h. */
export const allocate = (weights: Map<string, number>, total: number): Map<string, number> => {
  const entries = [...weights].filter(([, w]) => w > 0)
  const sum = entries.reduce((a, [, w]) => a + w, 0)
  const out = new Map<string, number>()
  if (sum <= 0) return out
  const units = Math.round(total / STEP)
  const parts = entries.map(([k, w]) => {
    const exact = (w / sum) * units
    return { k, base: Math.floor(exact), rest: exact - Math.floor(exact) }
  })
  let left = units - parts.reduce((a, p) => a + p.base, 0)
  for (const p of [...parts].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break
    p.base += 1
    left -= 1
  }
  for (const p of parts) if (p.base > 0) out.set(p.k, p.base * STEP)
  return out
}

const byHoursDesc = (a: EpicHours, b: EpicHours) => b.hours - a.hours || a.name.localeCompare(b.name)

const mondayOf = (day: number): number => day - ((new Date(day * DAY).getUTCDay() + 6) % 7)

/** The Monday-to-Sunday weeks that overlap the sprint, each cut to the sprint. */
export const weekWindows = (sprint: Sprint): { monday: number; start: number; end: number }[] => {
  const out: { monday: number; start: number; end: number }[] = []
  for (let m = mondayOf(sprint.start); m < sprint.end; m += 7) {
    out.push({ monday: m, start: Math.max(m, sprint.start), end: Math.min(m + 7, sprint.end) })
  }
  return out
}

const addTo = (map: Map<string, number>, key: string, n: number) => map.set(key, (map.get(key) ?? 0) + n)

export const buildReport = (
  issues: Issue[],
  me: string,
  s: Settings,
  sprint: Sprint,
  nowMs: number,
  totalHours: number,
  links: Map<string, string> = new Map(),
  sheetWeeks: SheetWeek[] = [],
): TickReport => {
  const off = s.utcOffsetHours
  const windows = weekWindows(sprint)
  const names = new Map<string, string>()
  const weekWeights: Map<string, number>[] = windows.map(() => new Map())
  const sprintWeights = new Map<string, number>()
  const issueTimes: IssueTime[] = []
  const notes: string[] = []
  const cancelled: string[] = []
  const partial: string[] = []

  for (const issue of issues) {
    if (/cancel/i.test(issue.status)) {
      cancelled.push(issue.key)
      continue
    }
    if (issue.isChangelogPartial) partial.push(issue.key)
    let issueMs = 0
    windows.forEach((w, i) => {
      const ms = activeMs(issue, me, s, dayStart(w.start, off), Math.min(dayStart(w.end, off), nowMs))
      if (ms <= 0) return
      issueMs += ms
      addTo(weekWeights[i] as Map<string, number>, issue.epic, ms)
      addTo(sprintWeights, issue.epic, ms)
    })
    if (issueMs <= 0) continue
    names.set(issue.epic, issue.epicName)
    issueTimes.push({ key: issue.key, summary: issue.summary, epic: issue.epic, activeHours: round2(issueMs / HOUR) })
  }

  // The timesheet's own hours per week when they add up to the hours being split; otherwise the weeks
  // share the hours by their active time in Jira.
  const sheetTotal = sheetWeeks.reduce((a, w) => a + w.hours, 0)
  const sheetByMonday = new Map(sheetWeeks.map(w => [w.monday, w.hours]))
  const fitsSheet =
    sheetWeeks.length > 0 &&
    Math.abs(sheetTotal - totalHours) < 0.01 &&
    sheetWeeks.every(w => windows.some(x => formatDay(x.monday) === w.monday))
  const shares = fitsSheet
    ? null
    : allocate(new Map(windows.map((_, i) => [String(i), sum(weekWeights[i] as Map<string, number>)])), totalHours)
  const weekHours = windows.map((w, i) => (shares ? (shares.get(String(i)) ?? 0) : (sheetByMonday.get(formatDay(w.monday)) ?? 0)))

  const sprintTotals = new Map<string, number>()
  const weeks: WeekHours[] = []
  windows.forEach((w, i) => {
    const hours = weekHours[i] ?? 0
    if (hours <= 0) return
    let weights = weekWeights[i] as Map<string, number>
    if (weights.size === 0) {
      weights = sprintWeights
      notes.push(`No Jira activity in the week of ${brDate(formatDay(w.monday))}: its ${fmtHours(hours)}h follow the sprint's split.`)
    }
    const totals = [...allocate(weights, hours)]
      .map(([epic, h]) => {
        addTo(sprintTotals, epic, h)
        return withLink({ epic, name: names.get(epic) ?? epic, hours: h }, links)
      })
      .sort(byHoursDesc)
    weeks.push({ monday: formatDay(w.monday), friday: formatDay(w.monday + 4), hours, totals })
  })

  const totals = [...sprintTotals]
    .map(([epic, hours]) => withLink({ epic, name: names.get(epic) ?? epic, hours }, links))
    .sort(byHoursDesc)
  const missingLinks = totals.filter(e => e.epic !== '' && !e.link).map(e => `${e.epic} ${e.name}`)

  if (totals.length === 0) notes.push('None of your issues was in an active status in this sprint; nothing to split.')
  if (sprint.end > dayOf(nowMs, off) + 1) notes.push('Sprint in progress: the split uses the time so far.')
  if (totals.some(e => e.epic === '')) notes.push('Issues without an epic have no Tick bucket: ask the PM to put them under one.')
  if (cancelled.length > 0) notes.push(`Left out as cancelled: ${cancelled.join(', ')}.`)
  if (partial.length > 0) notes.push(`Changelog cut short (time may be too low): ${partial.join(', ')}.`)

  return {
    sprintStart: formatDay(sprint.start),
    sprintEnd: formatDay(sprint.end),
    totalHours,
    totals,
    weeks,
    missingLinks,
    issues: issueTimes.sort((a, b) => b.activeHours - a.activeHours),
    notes,
  }
}

const sum = (m: Map<string, number>): number => [...m.values()].reduce((a, n) => a + n, 0)

const withLink = (e: EpicHours, links: Map<string, string>): EpicHours => {
  const link = links.get(e.epic)
  return link ? { ...e, link } : e
}

const round2 = (n: number) => Math.round(n * 100) / 100

export const fmtHours = (h: number): string => h.toFixed(2).replace(/\.?0+$/, '')

export const brDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

export const epicLabel = (e: EpicHours): string => (e.epic === '' ? e.name : `${e.name} (${e.epic})`)

export const weekTitle = (w: WeekHours): string =>
  `Week ${brDate(w.monday)}–${brDate(formatDay((parseDay(w.monday) ?? 0) + 6))} · log on Fri ${brDate(w.friday)} · ${fmtHours(w.hours)}h`

export const NO_LINK = '⚠ no Tick link in the epic'

/** The report as plain text for the transcript. */
export const formatText = (r: TickReport): string => {
  const lines = [`Tick · sprint ${brDate(r.sprintStart)}–${brDate(r.sprintEnd)} · ${fmtHours(r.totalHours)}h`]
  for (const w of r.weeks) {
    lines.push('', weekTitle(w))
    for (const e of w.totals) {
      lines.push(`  ${fmtHours(e.hours).padStart(6)}h  ${epicLabel(e)}`)
      if (e.epic !== '') lines.push(`          ${e.link ?? NO_LINK}`)
    }
  }
  if (r.totals.length > 0) {
    lines.push('', 'Sprint total by epic:')
    for (const e of r.totals) lines.push(`  ${fmtHours(e.hours).padStart(6)}h  ${epicLabel(e)}`)
    lines.push('', 'Issues (hours in an active status, the base of the split):')
    for (const i of r.issues) lines.push(`  ${fmtHours(i.activeHours).padStart(6)}h  ${i.key} ${i.summary}`)
  }
  if (r.missingLinks.length > 0) {
    lines.push('', 'Epics with no Tick link in the description (ask the PM to add it):', ...r.missingLinks.map(m => `  - ${m}`))
  }
  if (r.notes.length > 0) lines.push('', ...r.notes.map(n => `• ${n}`))
  return lines.join('\n')
}

/** One row per week and epic, tab-separated, to paste into a spreadsheet. */
export const formatTsv = (r: TickReport): string =>
  [
    'Semana\tSexta\tEpic\tHoras\tLink do Tick',
    ...r.weeks.flatMap(w => w.totals.map(e => `${brDate(w.monday)}\t${brDate(w.friday)}\t${epicLabel(e)}\t${fmtHours(e.hours)}\t${e.link ?? ''}`)),
  ].join('\n')
