. ./lib.sh
projeto
git -C "$R" rm -q docs/goals/REQ-013.md
publicar 'docs(goals): withdraw the REQ-013 brief'
brief 13 REQ-012 feat/req-013-lembretes main
git -C "$R" add -A
git -C "$R" commit -qm 'docs(goals): add the REQ-013 brief'
rm -f lib.sh
