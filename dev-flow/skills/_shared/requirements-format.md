# Canonical Requirements Entry Format

This is the authoritative format for entries in `requirements.md`. All dev-flow skills that read or write requirements entries must use this format. Do not embed your own copy — reference this file.

## Format

```markdown
## [REQ-XXX] <Title>

**Description**: <2-4 sentence summary of what is being built>

**Priority**: High | Medium | Low

**Status**: <Backlog since | To do since | In progress since | Blocked since | Completed on | Cancelled on> YYYY-MM-DD[: reason].
**Rank**: <integer — the card's place in its board column>

**Source**: <PRD-NNN (FR-n, ...) — only when the requirement comes from a PRD>

**Acceptance Criteria**:
- [ ] <criterion — specific and testable>
- [ ] <criterion — specific and testable>

**Context/Notes**: <key codebase findings, patterns to follow, boundaries touched, link to design doc>

**UI design**: <links to the screen spec and the HTML prototype — only when the requirement touches the UI>

**Goal brief**: <link to docs/goals/REQ-XXX.md — written by define-goal>

---
```

## Field Guidance

- **REQ-XXX**: Sequential ID (e.g., REQ-001, REQ-002). Read the file to determine the next available number.
- **Description**: What is being built and why — not how. 2–4 sentences.
- **Priority**: High (blocking or time-sensitive), Medium (important but not urgent), Low (nice to have).
- **Status**: Where the REQ stands, which decides its board column. Written by the dev-flow board (`skills/board`) when someone drags the card or an agent runs `board/cli.mjs move`, in the formats `Backlog since 2026-11-05: future idea.`, `To do since 2026-11-05.`, `In progress since 2026-11-05: started phase 1.`, `Blocked since …`, `Completed on …`, `Cancelled on …`. A REQ in Backlog is a future idea that is not to be implemented now: it never counts as to do, and no skill breaks it down, writes its goal, implements it or closes it until the owner moves it out. The previous value moves to a `- Before: …` line right below it. Omit the line on a new entry: with no Status, the board places the REQ by its checkboxes (none checked: to do; some: in progress; all: done).
- **Rank**: The card's order within its board column, lowest first; REQs without one come after the ranked ones. Written by the board when a card is dragged within a column; omit it otherwise.
- **Source**: The PRD and functional requirements this entry delivers, e.g. `PRD-004 (FR-1, FR-3)`. Omit the line when there is no PRD. One PRD may produce several entries, each an independently shippable slice.
- **Acceptance Criteria**: Observable, testable behaviors. Use `- [ ]` checkboxes. These map directly to task acceptance criteria in breakdowns.
- **Context/Notes**: Codebase findings, patterns to follow, Ask First boundaries touched, link to design doc if one exists.
- **UI design**: Links to the screen spec and the prototype of the flow this entry implements, as `ui-ux-design.md` defines, e.g. `[spec](plans/2026-11-14-online-booking-design.md#user-interface-and-experience), [prototype](plans/2026-11-14-online-booking-prototype.html)`. Written by breakdown; omit the line when the requirement does not touch the UI.
- **Goal brief**: One link to the REQ's single goal brief, e.g. `[REQ-004](goals/REQ-004.md)`; a REQ never has more than one goal. Only `dev-flow:define-goal` writes it; omit the line until briefs exist.
- **---**: Always end entries with a horizontal rule separator.
