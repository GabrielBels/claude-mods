. ./lib.sh
W=repo/.claude/worktrees/req-012-agenda
repo repo
printf '{ "name": "agenda", "scripts": { "test": "node --test" } }\n' > repo/package.json
git -C repo add -A && git -C repo commit -qm 'chore: add the test script' && git -C repo push -q
worktree repo req-012-agenda
trabalho $W src/agenda.txt 'horários livres e ocupados' 'feat(agenda): show the day slots'
concluir $W 'Completed on 2026-11-05: verified on /Agenda.' x x 'docs(requirements): complete REQ-012'
publicar $W
mesclar repo req-012-agenda
atualizar repo
rm -f lib.sh
