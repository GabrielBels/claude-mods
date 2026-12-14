#!/usr/bin/env bash
# Builds repo/: twelve invented REQs whose main history landed REQ-001 through a squashed PR and REQ-004
# through a merged branch, though REQ-004 is still To do.
set -eu
raiz=$(pwd)
git init -q -b main repo
cd repo
git config user.name dono
git config user.email dono@example.com
git config commit.gpgsign false
em() { GIT_AUTHOR_DATE="$1T12:00:00-03:00" GIT_COMMITTER_DATE="$1T12:00:00-03:00" "${@:2}"; }
echo "# Clinica" > README.md
git add README.md
em 2026-10-01 git commit -q -m "chore: start"
echo "agenda" >> entregas.txt
git add entregas.txt
em 2026-10-20 git commit -q -m "feat(agenda): REQ-001 free slots per day (#15)"
git checkout -q -b feat/req-004-logo-convenio
echo "logo" >> entregas.txt
git add entregas.txt
em 2026-11-06 git commit -q -m "feat(guias): convênio logo in the guia header"
git checkout -q main
em 2026-11-06 git merge -q --no-ff feat/req-004-logo-convenio -m "Merge pull request #21 from dono/feat/req-004-logo-convenio"
git branch -q -D feat/req-004-logo-convenio
mkdir -p docs/breakdowns
cp "$raiz/fixture/requirements.md" requirements.md
cp "$raiz"/fixture/breakdowns/*.md docs/breakdowns/
git add -A
em 2026-11-07 git commit -q -m "docs: requirements and breakdowns"
rm -rf "$raiz/fixture"
