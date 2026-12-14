. ./lib.sh
for par in repo-a:req-012-agenda repo-b:req-012-api; do
  nome=${par%%:*}; ramo=${par##*:}; W=$nome/.claude/worktrees/$ramo
  repo $nome
  worktree $nome $ramo
  trabalho $W src/$ramo.txt "trabalho de $ramo" "feat: $ramo"
  concluir $W 'Completed on 2026-11-05: verified.' x x 'docs(requirements): complete REQ-012'
  publicar $W
  mesclar $nome $ramo
  atualizar $nome
done
rm -f lib.sh
