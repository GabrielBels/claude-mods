import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { tickLink } from '../hooks/jira'
import { activeMs, allocate, buildReport, formatDay, formatText, formatTsv, parseArgs, parseRange, resolveSprint } from '../hooks/tick'
import type { Issue, Settings, Sprint } from '../hooks/tick'

const SETTINGS: Settings = {
  anchor: '2026-10-28',
  sprintDays: 14,
  utcOffsetHours: -3,
  activeStatuses: ['In Development', 'Code Review'],
}
// Monday 2026-11-02, 20:00 in São Paulo (UTC-3).
const NOW = Date.parse('2026-11-02T20:00:00-03:00')
const at = (iso: string) => Date.parse(`${iso}-03:00`)
const status = (created: string, from: string, to: string) => ({
  created: at(created),
  items: [{ field: 'status', from: null, to: null, fromString: from, toString: to }],
})

// Active time while mine, weekdays only: A 15+24+12 = 51h, B 20h, D 24+12 = 36h.
const ISSUES: Issue[] = [
  {
    key: 'A-1', summary: 'Story A', status: 'Done', assigneeId: 'me', epic: 'E-1', epicName: 'Geo',
    isChangelogPartial: false,
    histories: [
      status('2026-10-28T09:00:00', 'Ready for Development', 'In Development'),
      status('2026-10-30T09:00:00', 'In Development', 'Code Review'),
      status('2026-10-30T12:00:00', 'Code Review', 'Done'),
    ],
  },
  {
    key: 'B-1', summary: 'Bug B', status: 'In Development', assigneeId: 'me', epic: 'E-2', epicName: 'Support',
    isChangelogPartial: false,
    histories: [status('2026-11-02T00:00:00', 'Open', 'In Development')],
  },
  {
    key: 'C-1', summary: 'Cancelled C', status: 'Cancelled', assigneeId: 'me', epic: 'E-3', epicName: 'Gone',
    isChangelogPartial: false,
    histories: [status('2026-10-28T00:00:00', 'Open', 'In Development')],
  },
  {
    key: 'D-1', summary: 'Handed over D', status: 'In Development', assigneeId: 'other', epic: '', epicName: '(no epic)',
    isChangelogPartial: false,
    histories: [
      status('2026-10-27T00:00:00', 'Open', 'In Development'),
      {
        created: at('2026-10-29T12:00:00'),
        items: [{ field: 'assignee', from: 'me', to: 'other', fromString: 'Me', toString: 'Other' }],
      },
    ],
  },
]

test('the hours, the timesheet PDF and the dates are each optional but one of hours or PDF', async () => {
  expect(parseArgs('72')).toEqual({ hours: 72, pdf: null, sprint: '' })
  expect(parseArgs('75,5 -1')).toEqual({ hours: 75.5, pdf: null, sprint: '-1' })
  expect(parseArgs('80h 15/10')).toEqual({ hours: 80, pdf: null, sprint: '15/10' })
  expect(parseArgs('133.5 21/11 ate 09/12')).toEqual({ hours: 133.5, pdf: null, sprint: '21/11 ate 09/12' })
  expect(parseArgs('"D:\\Downloads\\Belisario, Gabriel Timesheet.pdf"')).toEqual({
    hours: null, pdf: 'D:\\Downloads\\Belisario, Gabriel Timesheet.pdf', sprint: '',
  })
  expect(parseArgs('D:\\Downloads\\Belisario, Gabriel Timesheet.pdf 21/11 ate 09/12')).toEqual({
    hours: null, pdf: 'D:\\Downloads\\Belisario, Gabriel Timesheet.pdf', sprint: '21/11 ate 09/12',
  })
  expect(parseArgs('120 /home/a/t.pdf -1')).toEqual({ hours: 120, pdf: '/home/a/t.pdf', sprint: '-1' })
  expect('error' in parseArgs('')).toBe(true)
  expect('error' in parseArgs('-1')).toBe(true)
})

test('a date range is used as given, the last day included', async () => {
  const days = (r: ReturnType<typeof parseRange>) => (r === null ? null : 'error' in r ? r.error : `${formatDay(r.start)}..${formatDay(r.end)}`)
  const today = Math.floor(NOW / 86_400_000)
  expect(days(parseRange('21/11 ate 09/12', today))).toBe('2026-11-21..2026-12-10')
  expect(days(parseRange('21/11 até 09/12', today))).toBe('2026-11-21..2026-12-10')
  expect(days(parseRange('21/11-09/12', today))).toBe('2026-11-21..2026-12-10')
  expect(days(parseRange('2026-11-21 - 2026-12-20', today))).toBe('2026-11-21..2026-12-21')
  expect(days(parseRange('2026-11-21..2026-12-20', today))).toBe('2026-11-21..2026-12-21')
  expect(days(parseRange('20/12 ate 05/01', today))).toBe('2026-12-20..2027-01-06')
  expect(days(parseRange('15/10', today))).toBe(null)
  expect(days(parseRange('2026-11-11', today))).toBe(null)
  expect(days(parseRange('-1', today))).toBe(null)
  expect(days(parseRange('2026-12-20 ate 2026-11-21', today))).toMatch(/ends before/)
})

test('a sprint is found from the anchor, relative or by date', async () => {
  const days = (r: ReturnType<typeof resolveSprint>) => ('error' in r ? r.error : `${formatDay(r.start)}..${formatDay(r.end)}`)
  expect(days(resolveSprint('', NOW, SETTINGS))).toBe('2026-10-28..2026-11-11')
  expect(days(resolveSprint('-1', NOW, SETTINGS))).toBe('2026-10-14..2026-10-28')
  expect(days(resolveSprint('+1', NOW, SETTINGS))).toBe('2026-11-11..2026-11-25')
  expect(days(resolveSprint('15/10', NOW, SETTINGS))).toBe('2026-10-14..2026-10-28')
  expect(days(resolveSprint('2026-11-11', NOW, SETTINGS))).toBe('2026-11-11..2026-11-25')
  expect(days(resolveSprint('21/11 ate 09/12', NOW, SETTINGS))).toBe('2026-11-21..2026-12-10')
  expect(days(resolveSprint('ontem', NOW, SETTINGS))).toMatch(/Unknown sprint/)
})

test('only active time while assigned to me counts, weekends left out', async () => {
  const hours = (issue: Issue) => activeMs(issue, 'me', SETTINGS, at('2026-10-28T00:00:00'), NOW) / 3_600_000
  expect(hours(ISSUES[0] as Issue)).toBe(51)
  expect(hours(ISSUES[1] as Issue)).toBe(20)
  expect(hours(ISSUES[3] as Issue)).toBe(36)
})

test('time in Blocked does not count', async () => {
  const blocked: Issue = {
    key: 'F-1', summary: 'Blocked F', status: 'Blocked', assigneeId: 'me', epic: 'E-4', epicName: 'Waiting',
    isChangelogPartial: false,
    histories: [status('2026-10-28T00:00:00', 'In Development', 'Blocked')],
  }
  expect(activeMs(blocked, 'me', SETTINGS, at('2026-10-28T00:00:00'), NOW)).toBe(0)
})

test('In Development then Blocked on the same day counts only the time in between', async () => {
  const sameDay: Issue = {
    key: 'G-1', summary: 'Same day G', status: 'Blocked', assigneeId: 'me', epic: 'E-4', epicName: 'Waiting',
    isChangelogPartial: false,
    histories: [
      status('2026-10-29T09:30:00', 'Ready for Development', 'In Development'),
      status('2026-10-29T11:45:00', 'In Development', 'Blocked'),
    ],
  }
  expect(activeMs(sameDay, 'me', SETTINGS, at('2026-10-28T00:00:00'), NOW) / 3_600_000).toBe(2.25)
})

test('allocation keeps quarter hours and the exact total', async () => {
  const parts = allocate(new Map([['a', 1], ['b', 1], ['c', 1]]), 8)
  expect([...parts.values()].reduce((a, b) => a + b, 0)).toBe(8)
  for (const h of parts.values()) expect((h * 4) % 1).toBe(0)
})

test('the hours given are split by each epic\'s active time', async () => {
  const r = buildReport(ISSUES, 'me', SETTINGS, resolveSprint('', NOW, SETTINGS) as Sprint, NOW, 32)
  expect(r.sprintStart).toBe('2026-10-28')
  expect(r.totalHours).toBe(32)
  expect(r.totals.map(t => `${t.epic || '-'}:${t.hours}`)).toEqual(['E-1:15.25', '-:10.75', 'E-2:6'])
  expect(r.notes.some(n => n.includes('C-1'))).toBe(true)
  expect(r.notes.some(n => n.includes('Sprint in progress'))).toBe(true)
})

// The Jira REST API as the mod sees it through $.http.fetch, configured by ~/.config/jira.json.
const TICK_LINK = 'https://acme.tickspot.com/projects/1/detail'
const EPIC_DESCRIPTION = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ticket bucket', marks: [{ type: 'link', attrs: { href: TICK_LINK } }] }] }],
}
const CONFIG = JSON.stringify({ apiBase: 'https://jira.example/rest/api/3/', email: 'alice@acme.test', token: 't0ken' })
const ok = (data: unknown) => ({ value: { status: 200, ok: true, headers: {}, text: JSON.stringify(data) } })
const searchPage = {
  issues: ISSUES.map(i => ({
    key: i.key,
    fields: {
      summary: i.summary,
      status: { name: i.status },
      assignee: { accountId: i.assigneeId },
      parent: i.epic ? { key: i.epic, fields: { summary: i.epicName, issuetype: { name: 'Epic' } } } : undefined,
    },
  })),
  isLast: true,
}
// A-1's changelog comes in two pages, to show that paging is followed.
const changelogPage = (issue: Issue, startAt: number) => {
  const all = issue.histories.map(h => ({ created: new Date(h.created).toISOString(), items: h.items }))
  const size = issue.key === 'A-1' ? 2 : 100
  const values = all.slice(startAt, startAt + size)
  return { startAt, maxResults: size, total: all.length, isLast: startAt + values.length >= all.length, values }
}

type Request = { url: string; method: string; body?: unknown; auth?: string }

function fakeJira(on: Parameters<TestBody>[1], config: string | undefined, requests: Request[]) {
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/alice' : undefined }))
  on('fs.read', (_, e) => {
    if (e.path !== '/home/alice/.config/jira.json' || config === undefined) throw new Error('ENOENT')
    return { value: config }
  })
  on('http.fetch', (_, e) => {
    const method = e.init?.method ?? 'GET'
    const body = e.init?.body === undefined ? undefined : JSON.parse(e.init.body)
    requests.push({ url: e.url, method, body, auth: e.init?.headers?.Authorization })
    const path = e.url.replace('https://jira.example/rest/api/3', '')
    if (path === '/myself') return ok({ accountId: 'me' })
    if (path === '/search/jql') {
      // E-1 carries a Tick link in its description; E-2 and the others do not.
      if ((body?.fields as string[] | undefined)?.includes('description')) {
        return ok({ issues: [{ key: 'E-1', fields: { description: EPIC_DESCRIPTION } }, { key: 'E-2', fields: { description: null } }], isLast: true })
      }
      return ok(searchPage)
    }
    const m = /^\/issue\/([^/]+)\/changelog\?startAt=(\d+)/.exec(path)
    if (m) return ok(changelogPage(ISSUES.find(i => i.key === m[1]) as Issue, Number(m[2])))
    return { value: { status: 404, ok: false, headers: {}, text: '' } }
  })
}

const PANE_PROPS = {
  title: 'Tick · sprint', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {},
} as const
const TICK = (args: string) => ({ command: 'tick', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } }) as const

test('a Tick link is found in a link mark, a card or plain text, and only a Tick one', async () => {
  expect(tickLink(EPIC_DESCRIPTION)).toBe(TICK_LINK)
  expect(tickLink({ type: 'doc', content: [{ type: 'inlineCard', attrs: { url: TICK_LINK } }] })).toBe(TICK_LINK)
  expect(tickLink(`bucket: ${TICK_LINK} (see)`)).toBe(TICK_LINK)
  expect(tickLink({ type: 'doc', content: [{ type: 'inlineCard', attrs: { url: 'https://acme.atlassian.net/browse/DL-1' } }] })).toBe(undefined)
  expect(tickLink(null)).toBe(undefined)
})

// A sprint over two weeks of hours logged on Fridays: 2026-10-28 (Wed) to 11-11.
test('hours are split week by week, Monday to Sunday, dated on the Friday', async () => {
  const sprint = resolveSprint('', NOW, SETTINGS) as Sprint
  const links = new Map([['E-1', TICK_LINK]])
  const r = buildReport(ISSUES, 'me', SETTINGS, sprint, NOW, 32, links)
  // Active time: week of 10-26 is A-1 51h + D-1 36h, week of 11-02 is B-1 20h
  expect(r.weeks.map(w => `${w.monday}>${w.friday}:${w.hours}`)).toEqual(['2026-10-26>2026-10-30:26', '2026-11-02>2026-11-06:6'])
  expect(r.weeks[0]?.totals.map(t => `${t.epic || '-'}:${t.hours}`)).toEqual(['E-1:15.25', '-:10.75'])
  expect(r.weeks[1]?.totals.map(t => `${t.epic}:${t.hours}`)).toEqual(['E-2:6'])
  expect(r.weeks.reduce((a, w) => a + w.hours, 0)).toBe(32)
  expect(r.weeks[0]?.totals[0]?.link).toBe(TICK_LINK)
  expect(r.missingLinks).toEqual(['E-2 Support'])
  expect(formatText(r)).toContain('Week 26/10–01/11 · log on Fri 30/10')
  expect(formatTsv(r).split('\n')[0]).toBe('Semana\tSexta\tEpic\tHoras\tLink do Tick')
})

test('the timesheet weeks win when they add up to the hours, and a week without Jira time follows the sprint', async () => {
  const sprint = resolveSprint('', NOW, SETTINGS) as Sprint
  const sheet = [{ monday: '2026-10-26', hours: 10 }, { monday: '2026-11-02', hours: 22 }]
  const r = buildReport(ISSUES, 'me', SETTINGS, sprint, NOW, 32, new Map(), sheet)
  expect(r.weeks.map(w => w.hours)).toEqual([10, 22])
  // hours that differ from the timesheet's sum ignore its weeks
  const other = buildReport(ISSUES, 'me', SETTINGS, sprint, NOW, 30, new Map(), sheet)
  expect(other.weeks.map(w => w.hours)).not.toEqual([10, 22])
  expect(other.weeks.reduce((a, w) => a + w.hours, 0)).toBe(30)
  // a timesheet week with no Jira activity follows the sprint's split and says so
  const empty = buildReport(ISSUES, 'me', SETTINGS, sprint, NOW, 32, new Map(), [{ monday: '2026-10-26', hours: 32 }, { monday: '2026-11-02', hours: 0 }])
  expect(empty.weeks.length).toBe(1)
  const idle = [{ monday: '2026-10-26', hours: 12 }, { monday: '2026-11-09', hours: 20 }]
  const r3 = buildReport(ISSUES, 'me', SETTINGS, resolveSprint('', NOW, SETTINGS) as Sprint, NOW, 32, new Map(), idle)
  expect(r3.weeks.length).toBe(2)
  expect(r3.notes.some(n => n.includes('No Jira activity in the week of 09/11'))).toBe(true)
})

test('/tick 32 reads Jira with ~/.config/jira.json, follows changelog pages and fills the pane', async ($, on) => {
  const requests: Request[] = []
  on('command.register', () => ({ value: { command: 'tick' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('clock.now', () => ({ value: NOW }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  fakeJira(on, CONFIG, requests)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.command.run(TICK('32'))

  const search = requests.find(r => r.url.endsWith('/search/jql'))
  expect(search?.method).toBe('POST')
  expect((search?.body as { jql: string }).jql).toBe(
    'assignee was currentUser() DURING ("2026/10/28", "2026/11/11") AND (status changed DURING ("2026/10/28", "2026/11/11") OR statusCategory = "In Progress") ORDER BY key',
  )
  expect(search?.auth).toBe(`Basic ${btoa('alice@acme.test:t0ken')}`)
  expect(requests.filter(r => r.url.includes('/issue/A-1/changelog')).map(r => r.url.split('?')[1])).toEqual([
    'startAt=0&maxResults=100',
    'startAt=2&maxResults=100',
  ])
  expect(out.text).toContain('15.25h  Geo (E-1)')
  expect(out.text).toContain('10.75h  (no epic)')
  expect(out.text).toContain('6h  Support (E-2)')
  expect(out.text).toContain(TICK_LINK)
  expect(out.text).toContain('Epics with no Tick link in the description (ask the PM to add it):\n  - E-2 Support')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'tick-sprint', surface, component: 'Pane', requestId: 'tick-sprint', props: PANE_PROPS })
    expect((await ui.find({ type: 'Text', text: /Geo \(E-1\)/ }))?.text).toBe(' 15.25h  Geo (E-1)')
    expect(await ui.find({ type: 'Button', key: 'copy' })).toBeTruthy()
    await ui.unmount()
  }
})

test('/tick without ~/.config/jira.json says how to configure Jira and calls nothing', async ($, on) => {
  const requests: Request[] = []
  on('command.register', () => ({ value: { command: 'tick' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('clock.now', () => ({ value: NOW }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  fakeJira(on, undefined, requests)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.command.run(TICK('32'))

  expect(out.text).toContain('Jira is not configured: create ~/.config/jira.json')
  expect(requests).toEqual([])
})

test('/tick without hours says how to call it and reads nothing', async ($, on) => {
  const requests: Request[] = []
  on('command.register', () => ({ value: { command: 'tick' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  fakeJira(on, CONFIG, requests)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.command.run(TICK('-1'))

  expect(out.text).toContain('Give the hours you worked')
  expect(requests).toEqual([])
})

test('/tick <pdf> takes the hours and the period from the timesheet, and an explicit range or hours win', async ($, on) => {
  const requests: Request[] = []
  const commands: string[][] = []
  on('command.register', () => ({ value: { command: 'tick' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('clock.now', () => ({ value: NOW }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    commands.push(e.argv)
    return { value: { stdout: JSON.stringify({ from: '2026-10-21', to: '2026-10-31', hours: 40 }), stderr: '', exitCode: 0 } }
  })
  fakeJira(on, CONFIG, requests)
  const jql = () => (requests.filter(r => r.url.endsWith('/search/jql') && String((r.body as { jql: string }).jql).includes('DURING')).at(-1)?.body as { jql: string }).jql

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const first = await $.command.run(TICK('"/tmp/Belisario Timesheet.pdf"'))
  expect(commands[0]?.slice(-1)).toEqual(['/tmp/Belisario Timesheet.pdf'])
  expect(first.text).toContain('· 40h')
  expect(jql()).toContain('DURING ("2026/10/21", "2026/11/01")')

  const range = await $.command.run(TICK('/tmp/t.pdf 28/10 ate 05/11'))
  expect(range.text).toContain('· 40h')
  expect(jql()).toContain('DURING ("2026/10/28", "2026/11/06")')

  const hours = await $.command.run(TICK('32 /tmp/t.pdf'))
  expect(hours.text).toContain('· 32h')
  expect(jql()).toContain('DURING ("2026/10/21", "2026/11/01")')
})
