. ./lib.sh
W=repo/.claude/worktrees/req-012-agenda
repo repo
worktree repo req-012-agenda
worktree repo req-020-relatorio
trabalho repo/.claude/worktrees/req-020-relatorio src/relatorio.txt 'relatório mensal' 'feat(relatorio): monthly report'
trabalho $W src/agenda.txt 'horários livres e ocupados' 'feat(agenda): show the day slots'
concluir $W 'Completed on 2026-11-05: verified on /Agenda.' x x 'docs(requirements): complete REQ-012'
publicar $W
mesclar repo req-012-agenda
atualizar repo
rm -f lib.sh
