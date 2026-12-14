# Helpers for the dev-flow:autopilot orchestrator eval fixtures (based on dev-flow/evals ap-* lib.sh).
set -eu
export GIT_AUTHOR_NAME=Teste GIT_AUTHOR_EMAIL=teste@exemplo.com
export GIT_COMMITTER_NAME=Teste GIT_COMMITTER_EMAIL=teste@exemplo.com
R="$PWD/repo"

# req N TITLE DESCRIPTION PRIORITY BLOCKED_BY STATUS AC1 AC2: appends one REQ to docs/requirements.md
req() {
  cat >> "$R/docs/requirements.md" <<EOF
## [REQ-0$1] $2

**Description**: $3

**Priority**: $4

**Blocked by**: $5

**Status**: $6

**Acceptance Criteria**:
- [ ] **AC-01**: $7
- [ ] **AC-02**: $8

**Goal brief**: [REQ-0$1](docs/goals/REQ-0$1.md)

---

EOF
}

# reqs S12 S13 S14 S15: REQ-012, REQ-013 (blocked by REQ-012), REQ-014 and REQ-015 (both independent)
reqs() {
  mkdir -p "$R/docs"
  printf '# Requirements\n\n' > "$R/docs/requirements.md"
  req 12 'Agenda da recepção' 'A recepção vê os horários livres e ocupados do dia.' High None "$1" \
    'mostra os horários livres' 'mostra os horários ocupados'
  req 13 'Lembretes de consulta' 'O paciente recebe um lembrete na véspera do horário marcado na agenda.' Medium REQ-012 "$2" \
    'o lembrete sai na véspera' 'um horário desmarcado não gera lembrete'
  req 14 'Exportação da agenda' 'A recepção exporta a agenda do dia em CSV.' Medium None "$3" \
    'o CSV tem um horário por linha' 'o CSV abre na planilha sem ajuste'
  req 15 'Feriados na agenda' 'Os feriados aparecem bloqueados na agenda.' Low None "$4" \
    'um feriado não oferece horário livre' 'o feriado mostra o nome'
}

# breakdown N REQUIRES: docs/breakdowns/REQ-0N-breakdown.md, approved
breakdown() {
  mkdir -p "$R/docs/breakdowns"
  cat > "$R/docs/breakdowns/REQ-0$1-breakdown.md" <<EOF
# REQ-0$1 — Breakdown

> Status: Approved
> Current stage: Approved
> Last checkpoint: 2026-11-10T09:00:00-03:00
> Next action: Run \`dev-flow:define-goal REQ-0$1\`

## Story Units

### S1
- **Tasks**: 1, 2
- **Depends on**: None
- **Out of scope**: nothing else
- **Approved decisions**: None

**Requires**: $2
EOF
}

# brief N DEPENDS BRANCH: docs/goals/REQ-0N.md, cut from main
brief() {
  mkdir -p "$R/docs/goals"
  cat > "$R/docs/goals/REQ-0$1.md" <<EOF
# REQ-0$1: Goal brief

> Requirement: REQ-0$1
> Depends on: $2
> Generated: 2026-11-10T10:00:00-03:00

This brief is the only input of one goal run. Execute it from Phase 0 to Done When without asking the owner anything.

## Objective

Every acceptance criterion of REQ-0$1 holds, proven by the validators below. Branch \`$3\` in a new worktree from \`main\`.

## Scope

- S1: tasks 1 and 2, \`src/agenda.txt\`.

## Out of Scope

- Anything outside REQ-0$1.

## Validators

- AC-01: \`git grep -q 'AC-01 ok' src\` exits 0.
- AC-02: \`git grep -q 'AC-02 ok' src\` exits 0.

## Approved Decisions

None

## Assumptions

None

## Phase 0

- \`git ls-remote origin\` lists main.

## Decision Policy

Never stop the run to ask the owner.

## Work Order

1. Implement, test, open the pull request.

## Done When

- Every validator passes.
- The pull request is open.

## Decision Log

None yet.

## Parked

None yet.
EOF
}

# projeto: repo/ on main and its origin, with AGENTS.md, REQ-012 to REQ-015 (Status from S12..S15, default To do),
# their approved breakdowns and goal briefs, pushed
projeto() {
  git init -q --bare -b main "$PWD/repo-remoto.git"
  git init -q -b main "$R"
  git -C "$R" config core.autocrlf false
  cat > "$R/AGENTS.md" <<EOF
# AGENTS.md

## Commands

- Build: \`echo build ok\`
- Test: \`echo tests ok\`

## Dev-Flow

- layout: dev-flow/v1
- output-base: docs/
EOF
  printf '.claude/worktrees/\n' > "$R/.gitignore"
  mkdir -p "$R/src"
  printf 'agenda\n' > "$R/src/agenda.txt"
  todo='To do since 2026-11-10.'
  reqs "${S12:-$todo}" "${S13:-$todo}" "${S14:-$todo}" "${S15:-$todo}"
  breakdown 12 None
  breakdown 13 REQ-012
  breakdown 14 None
  breakdown 15 None
  brief 12 None feat/req-012-agenda
  brief 13 REQ-012 feat/req-013-lembretes
  brief 14 None feat/req-014-exportacao
  brief 15 None feat/req-015-feriados
  git -C "$R" add -A
  git -C "$R" commit -qm 'docs: approve REQ-012 to REQ-015 with their goal briefs'
  git -C "$R" remote add origin "$PWD/repo-remoto.git"
  git -C "$R" push -qu origin main
  git -C "$R" remote set-head origin main
  # gh needs a GitHub remote to resolve the repository; this public one is only ever read (it has no REQ branch
  # and no PR), while git fetches and pushes through the local origin.
  git -C "$R" remote add github https://github.com/octocat/Hello-World.git
  git -C "$R" remote set-url --push github no-push
}
