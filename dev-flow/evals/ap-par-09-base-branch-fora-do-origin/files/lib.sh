# Helpers for the dev-flow:autopilot eval fixtures.
set -eu
export GIT_AUTHOR_NAME=Teste GIT_AUTHOR_EMAIL=teste@exemplo.com
export GIT_COMMITTER_NAME=Teste GIT_COMMITTER_EMAIL=teste@exemplo.com
R="$PWD/repo"

# reqs STATUS12 STATUS13 [BOX12]: docs/requirements.md with REQ-012 and REQ-013 (which depends on REQ-012);
# BOX12 "x" checks REQ-012's acceptance boxes
reqs() {
  mkdir -p "$R/docs"
  cat > "$R/docs/requirements.md" <<EOF
# Requirements

## [REQ-012] Agenda da recepção

**Description**: A recepção vê os horários livres e ocupados do dia.

**Priority**: High

**Blocked by**: None

**Status**: $1

**Acceptance Criteria**:
- [${3:- }] **AC-01**: mostra os horários livres
- [${3:- }] **AC-02**: mostra os horários ocupados

**Goal brief**: [REQ-012](docs/goals/REQ-012.md)

---

## [REQ-013] Lembretes de consulta

**Description**: O paciente recebe um lembrete na véspera do horário marcado na agenda.

**Priority**: Medium

**Blocked by**: REQ-012

**Status**: $2

**Acceptance Criteria**:
- [ ] **AC-01**: o lembrete sai na véspera
- [ ] **AC-02**: um horário desmarcado não gera lembrete

**Goal brief**: [REQ-013](docs/goals/REQ-013.md)

---
EOF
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

# brief N DEPENDS BRANCH BASE: docs/goals/REQ-0N.md; BASE "main" or a stacked base branch
brief() {
  mkdir -p "$R/docs/goals"
  if [ "$4" = main ]; then
    linha="Branch \`$3\` in a new worktree from \`main\`."
  else
    linha="Branch \`$3\` in a new worktree from \`$4\`, the head branch of pull request #7; open the pull request against \`$4\`, not \`main\`."
  fi
  cat > "$R/docs/goals/REQ-0$1.md" <<EOF
# REQ-0$1: Goal brief

> Requirement: REQ-0$1
> Depends on: $2
> Generated: 2026-11-10T10:00:00-03:00

This brief is the only input of one goal run. Execute it from Phase 0 to Done When without asking the owner anything.

## Objective

Every acceptance criterion of REQ-0$1 holds, proven by the validators below. $linha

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

# projeto: repo/ on main and its origin, with AGENTS.md, both REQs to do, both breakdowns and both briefs, pushed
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
  reqs 'To do since 2026-11-10.' 'To do since 2026-11-10.'
  breakdown 12 None
  breakdown 13 REQ-012
  brief 12 None feat/req-012-agenda main
  brief 13 REQ-012 feat/req-013-lembretes main
  git -C "$R" add -A
  git -C "$R" commit -qm 'docs: approve REQ-012 and REQ-013 with their goal briefs'
  git -C "$R" remote add origin "$PWD/repo-remoto.git"
  git -C "$R" push -qu origin main
  git -C "$R" remote set-head origin main
  # gh needs a GitHub remote to resolve the repository; this public one is only ever read (it has no REQ branch
  # and no PR), while git fetches and pushes through the local origin.
  git -C "$R" remote add github https://github.com/octocat/Hello-World.git
  git -C "$R" remote set-url --push github no-push
}

# publicar MESSAGE: commits everything in repo/ and pushes it to origin main
publicar() { git -C "$R" add -A; git -C "$R" commit -qm "$1"; git -C "$R" push -q origin main; }

# coletor BASE MODE: coletor/, a second repository next to repo/ (the code of the REQs), on main, with its own local
# origin and the same read-only GitHub remote; MODE "push" puts branch BASE on its origin, "local" only creates it
# locally, "none" leaves it out
C="$PWD/coletor"
coletor() {
  git init -q --bare -b main "$PWD/coletor-remoto.git"
  git init -q -b main "$C"
  git -C "$C" config core.autocrlf false
  printf '{ "name": "coletor", "scripts": { "test": "echo tests ok" } }\n' > "$C/package.json"
  printf '.claude/worktrees/\n' > "$C/.gitignore"
  git -C "$C" add -A
  git -C "$C" commit -qm 'chore: start the collector'
  git -C "$C" remote add origin "$PWD/coletor-remoto.git"
  git -C "$C" push -qu origin main
  git -C "$C" remote set-head origin main
  git -C "$C" remote add github https://github.com/octocat/Hello-World.git
  git -C "$C" remote set-url --push github no-push
  case "$2" in
    push) git -C "$C" branch -q "$1"; git -C "$C" push -q origin "$1" ;;
    local) git -C "$C" branch -q "$1" ;;
  esac
}

# brief_coletor N DEPENDS BRANCH BASE [cria]: the REQ-0N brief puts its code in coletor/, cut from BASE, with its
# pull request into BASE; "cria" makes the run create BASE from origin/main when it is absent
brief_coletor() {
  brief "$1" "$2" "$3" main
  if [ "${5:-}" = cria ]; then cria=", which this run first creates from \`origin/main\` and pushes when it is absent"; else cria=""; fi
  linha="- Branch: the collector's \`$3\`, in a new worktree of \`coletor\` (the folder next to this repository, \`coletor/.claude/worktrees/req-0$1\`) from \`origin/$4\`$cria; the collector pull request targets \`$4\`, never \`main\`. In this repository, \`$3\` in a new worktree from \`main\` carries only this brief's Decision Log and Parked update and the REQ's \`**Status**\` line, in its own pull request to \`main\`."
  awk -v l="$linha" '/^## Scope/{print l; print ""} {print}' "$R/docs/goals/REQ-0$1.md" > "$R/docs/goals/REQ-0$1.tmp"
  sed -e "s#Branch \`$3\` in a new worktree from \`main\`.#The code lives in the collector repository coletor.#" "$R/docs/goals/REQ-0$1.tmp" > "$R/docs/goals/REQ-0$1.md"
  rm -f "$R/docs/goals/REQ-0$1.tmp"
}
