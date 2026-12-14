# tick-sprint

**Fill in your timesheet from the work Jira already saw you do.**

You know how many hours you worked in the sprint. You don't remember how they split across epics. `/tick <hours>` works it out from your Jira history: every issue weighs as much as the time it really spent in progress while it was yours, and the hours come back per epic, in quarter hours, adding up to exactly what you gave.

```text
/tick 55

Tick · sprint 28/10–11/11 · 55h

Week 26/10–01/11 · log on Fri 30/10 · 30h
      20h  Offline Mode for the Mobile App (PROJ-1102)
           https://acme.tickspot.com/projects/1/detail
      10h  Support and Bug Fixes (PROJ-1101)
           ⚠ no Tick link in the epic

Week 02/11–08/11 · log on Fri 06/11 · 25h
   ...

Sprint total by epic:
   ...

Epics with no Tick link in the description (ask the PM to add it):
  - PROJ-1101 Support and Bug Fixes

Issues (hours in an active status, the base of the split):
   47.5h  PROJ-1103 Web display of mobile-captured data
   41.2h  PROJ-1107 Localization for offline mode
   ...

• Sprint in progress: the split uses the time so far.
• Left out as cancelled: PROJ-1115.
```

## How the split works
- **Which issues:** every issue assigned to you at some point in the sprint that changed status during it or is in progress now. Cancelled issues are left out.
- **What counts:** the time each issue spent in an active status (`In Development`, `In Progress`, …) *while assigned to you*, inside the sprint, weekends left out. `Blocked`, `Ready for Development`, `Done` and every other status count for nothing.
- **To the minute:** an issue that went from `In Development` to `Blocked` at 11:45 after starting at 09:30 counts 2.25 hours, not the day.
- **Epics:** a subtask counts toward its story's epic; an issue with no epic is listed as `(no epic)`.
- **Weeks:** the sprint is cut into Monday-to-Sunday weeks, because the hours are logged on each week's Friday. Each week splits its own hours across the epics by the time its issues spent in progress during that week.
- **Hours per week:** a timesheet PDF supplies them (its daily rows, summed by calendar week) when they add up to the hours being split. Otherwise the weeks share the hours by their active time in Jira.
- **Tick bucket:** each epic's Tick link is the first `tickspot.com` URL in its description. Epics that received hours and have none are listed at the end so you can pass them to the PM.
- **Rounding:** each epic gets a multiple of 0.25 h in each week, and the parts always add up to the hours you gave.

## Usage
- `/tick 72` splits 72 hours across the current sprint.
- `/tick 75.5 -1` uses the previous sprint (`+1` for the next one). A decimal comma works too: `/tick 75,5 -1`.
- `/tick 80 15/10` or `/tick 80 2026-10-15` uses the sprint that contains that date.
- `/tick 133.5 21/11 ate 09/12` splits the hours across that date range instead of a sprint, the last day included (`to`, `a`, `..` and `-` work in place of `ate`; `YYYY-MM-DD` dates too).
- `/tick "D:\Downloads\Timesheet.pdf"` reads the hours (the report's `Totals` row) and the date range (the period in its header) from a timesheet PDF. Anything you type wins over the PDF: `/tick 120 timesheet.pdf` uses 120 h and `/tick timesheet.pdf 21/11 ate 09/12` uses that range.
- The **Tick · sprint** pane shows the hours per epic, the notes, and a **Copy (TSV)** button that copies `Week<TAB>Friday<TAB>Epic<TAB>Hours<TAB>Tick link` rows for a spreadsheet.

Sprints follow a fixed cadence from an anchor date: with `sprintAnchor` `2026-10-28` and `sprintDays` `14`, a sprint runs from 28/10 to 11/11, the day the next one starts.

## Setup
Reading a timesheet PDF needs `python3` (standard library only); it understands text PDFs of the "Employee Timecards" kind. Without a PDF, nothing besides Jira is needed.

The mod reads Jira's REST API with `~/.config/jira.json`; to create it, follow the [repository README](../README.md#jira-setup). `/tick` asks for it until it exists.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `sprintAnchor` | string | `2026-10-28` | Any date a sprint started on (`YYYY-MM-DD`). |
| `sprintDays` | number | `14` | Calendar days from one sprint's start to the next one's. |
| `utcOffsetHours` | number | `-3` | Where each day starts and ends, in hours from UTC. |
| `activeStatuses` | string | `In Development, In Progress, Ready (In Progress), Code Review, Dev Testing` | Comma-separated statuses whose time counts, spelled as in your Jira workflow. |

Leave `Code Review` and `Dev Testing` out of `activeStatuses` when an issue sits there waiting for other people: otherwise those days weigh as much as days you spent coding.

## How it works
- `/tick` also reads the description of each epic that got hours, to find its Tick link.
- `/tick` runs one JQL search (`/search/jql`: `assignee was currentUser() DURING (…) AND (status changed DURING (…) OR statusCategory = "In Progress")`), then reads each issue's changelog, four at a time.
- The status and assignee timeline of each issue is rebuilt from its changelog and cut to the sprint and to the present.
- Changelogs are read page by page, so long-lived issues are counted in full.
- The pane draws from the session's state; nothing runs in the background.
