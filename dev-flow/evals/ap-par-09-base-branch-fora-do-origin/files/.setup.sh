. ./lib.sh
projeto
git -C "$R" branch -q docs/req-012-013
git -C "$R" rm -rq docs/goals
publicar 'docs(goals): keep the briefs off main until approval'
rm -f lib.sh
