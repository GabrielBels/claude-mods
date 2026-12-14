. ./lib.sh
W=repo/.claude/worktrees/req-012-agenda
repo repo
worktree repo req-012-agenda
concluir $W 'In progress since 2026-11-03: started.' ' ' ' ' 'docs(requirements): start REQ-012'
trabalho $W src/agenda.txt 'horários livres e ocupados' 'feat(agenda): show the day slots'
publicar $W
mesclar repo req-012-agenda
atualizar repo
rm -f lib.sh
