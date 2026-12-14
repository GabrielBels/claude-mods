/** `link` is the Tick bucket URL found in the epic's description; absent when the epic has none. */
export type EpicHours = { epic: string; name: string; hours: number; link?: string }

/** A Monday-to-Sunday week; its hours are logged on `friday`. */
export type WeekHours = { monday: string; friday: string; hours: number; totals: EpicHours[] }

export type IssueTime = {
  key: string
  summary: string
  epic: string
  activeHours: number
}

export type TickReport = {
  sprintStart: string
  sprintEnd: string
  totalHours: number
  /** the sprint's hours per epic, the sum of the weeks */
  totals: EpicHours[]
  weeks: WeekHours[]
  /** epics with hours and no Tick link in their description */
  missingLinks: string[]
  issues: IssueTime[]
  notes: string[]
}

export type TickView =
  | { kind: 'empty' }
  | { kind: 'loading'; label: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; report: TickReport }

declare module 'claude-code' {
  interface PluginState {
    'tick-sprint': { view: Shaped<TickView> }
  }
}
