# Requirements

## [REQ-001] Agenda shows free slots

**Description**: The agenda shows the dentist's free slots for the week.

**Priority**: High

**Acceptance Criteria**:
- [x] Free slots appear per day
- [x] A booked slot is not shown as free

**Context/Notes**: Breakdown: `docs/breakdowns/REQ-001-breakdown.md`.

---

## [REQ-002] Guia export keeps the dentist name

**Description**: The guia export keeps the dentist's name in every row.

**Priority**: Medium

**Status**: Done — verified on main by the owner.

**Acceptance Criteria**:
- [x] Every exported row has the dentist name

---

## [REQ-003] Glosa reasons in the report

**Description**: The monthly report lists the glosa reasons per convênio.

**Priority**: Medium

**Status**: Completed on 2026-11-02: every criterion proven.

**Acceptance Criteria**:
- [x] The reasons appear per convênio
- [ ] The total per reason matches the Glosas screen

---

## [REQ-004] Convênio logo on the guia

**Description**: The guia shows the convênio's logo in its header.

**Priority**: Low

**Status**: To do since 2026-11-01.
**Rank**: 40

**Acceptance Criteria**:
- [ ] The logo appears in the guia header

---

## [REQ-005] Resumo opens on numbers

**Description**: The Resumo screen opens on the month's numbers instead of the chart.

**Priority**: High

**Status**: To do since 2026-11-03.
**Rank**: 30

**Acceptance Criteria**:
- [ ] The KPI row is the first block
- [ ] The chart moves below the table

---

## [REQ-006] Pendência for each late guia

**Description**: Each guia past its payment deadline opens a pendência in the queue.

**Priority**: Medium

**Status**: To do since 2026-11-03.
**Rank**: 10

**Acceptance Criteria**:
- [ ] A late guia opens one pendência
- [ ] The pendência closes when the guia is paid

---

## [REQ-007] Recurso deadlines in the pendência queue

**Description**: The pendência queue filters by recurso deadline.

**Priority**: High

**Status**: To do since 2026-11-03.
**Rank**: 20

**Acceptance Criteria**:
- [ ] The queue filters by recurso deadline

---

## [REQ-008] Unidade switcher in the header

**Description**: The header lets a user with two unidades switch between them.

**Priority**: Medium

**Blocked by**: REQ-009

**Acceptance Criteria**:
- [ ] The switcher lists the user's unidades

---

## [REQ-009] Unidade-scoped permissions

**Description**: Permissions are granted per unidade.

**Priority**: Medium

**Blocked by**: REQ-008

**Acceptance Criteria**:
- [ ] A permission applies only to its unidade

---

## [REQ-010] Amil statement import

**Description**: Import the Amil payment statement PDF.

**Priority**: High

**Blocked by**: REQ-099 (the Amil parser, not filed yet)

**Acceptance Criteria**:
- [ ] The statement's guias are matched

---

## [REQ-011] Dentist ranking card

**Description**: The Análise screen ranks dentists by glosa rate.

**Priority**: Low

**Acceptance Criteria**:
- [ ] The card ranks the dentists of the period

---

## [REQ-012] Holiday calendar

**Description**: Business-day deadlines skip the national holidays.

**Priority**: High

**Status**: In progress since 2026-11-05: implementing S1.

**Acceptance Criteria**:
- [x] National holidays are loaded per year
- [x] Deadlines skip them

---
