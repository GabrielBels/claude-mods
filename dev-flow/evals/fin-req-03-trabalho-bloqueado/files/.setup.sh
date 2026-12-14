. ./lib.sh
W=repo/.claude/worktrees/req-012-agenda
repo repo
worktree repo req-012-agenda
concluir $W 'In progress since 2026-11-03: started.' ' ' ' ' 'docs(requirements): start REQ-012'
trabalho $W src/agenda.txt 'horários livres' 'feat(agenda): show the free slots'
publicar $W
rm -f lib.sh
