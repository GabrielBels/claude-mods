. ./lib.sh
W=repo/.claude/worktrees/req-012-agenda
repo repo
worktree repo req-012-agenda
concluir $W 'Blocked since 2026-11-05: falta a credencial do convênio.' ' ' ' ' 'docs(requirements): block REQ-012'
trabalho $W src/agenda.txt 'horários livres' 'feat(agenda): show the free slots'
publicar $W
rm -f lib.sh
