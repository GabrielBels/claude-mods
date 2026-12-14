# Helpers for the dev-flow:finalize eval fixtures.
set -eu
export GIT_AUTHOR_NAME=Teste GIT_AUTHOR_EMAIL=teste@exemplo.com
export GIT_COMMITTER_NAME=Teste GIT_COMMITTER_EMAIL=teste@exemplo.com
R="$PWD"

# req DIR STATUS BOX1 BOX2: requirements.md in DIR, with REQ-012 and its two acceptance boxes
req() {
  cat > "$R/$1/requirements.md" <<EOF
# Requirements

## [REQ-012] Agenda da recepção

**Description**: A recepção vê os horários livres e ocupados do dia.

**Priority**: High

**Status**: $2

**Acceptance Criteria**:
- [$3] mostra os horários livres
- [$4] mostra os horários ocupados

---
EOF
}

# repo NAME: main checkout NAME/ on main, its origin NAME-remoto.git, REQ-012 to do, all pushed
repo() {
  git init -q --bare -b main "$R/$1-remoto.git"
  git init -q -b main "$R/$1"
  git -C "$R/$1" config core.autocrlf false
  printf '# %s\n' "$1" > "$R/$1/README.md"
  printf '.claude/worktrees/\n' > "$R/$1/.gitignore"
  req "$1" 'To do since 2026-11-01.' ' ' ' '
  git -C "$R/$1" add -A
  git -C "$R/$1" commit -qm 'docs: start the project'
  git -C "$R/$1" remote add origin "$R/$1-remoto.git"
  git -C "$R/$1" push -qu origin main
}

# worktree REPO BRANCH: REPO/.claude/worktrees/BRANCH on a new branch from main
worktree() { git -C "$R/$1" worktree add -q -b "$2" "$R/$1/.claude/worktrees/$2" main; }

# trabalho DIR FILE TEXT MESSAGE: writes FILE in DIR and commits everything
trabalho() {
  mkdir -p "$(dirname "$R/$1/$2")"
  printf '%s\n' "$3" > "$R/$1/$2"
  git -C "$R/$1" add -A
  git -C "$R/$1" commit -qm "$4"
}

# concluir DIR STATUS BOX1 BOX2 MESSAGE: rewrites REQ-012 in DIR and commits it
concluir() { req "$1" "$2" "$3" "$4"; git -C "$R/$1" add -A; git -C "$R/$1" commit -qm "$5"; }

# publicar DIR: pushes the branch checked out in DIR and sets its upstream
publicar() { git -C "$R/$1" push -qu origin HEAD; }

# mesclar REPO BRANCH: merges BRANCH into main on the remote, as merging its PR would
mesclar() {
  local tmp="$R/.mesclar-$2"
  git clone -q -c core.autocrlf=false "$R/$1-remoto.git" "$tmp"
  git -C "$tmp" merge -q --no-ff "origin/$2" -m "Merge pull request: $2"
  git -C "$tmp" push -q origin main
  rm -rf "$tmp"
}

# atualizar REPO: brings the main checkout up to the remote main
atualizar() { git -C "$R/$1" pull -q --ff-only; }
