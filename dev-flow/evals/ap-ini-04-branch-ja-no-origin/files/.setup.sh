. ./lib.sh
projeto
git -C "$R" switch -qc feat/req-012-agenda
printf 'agenda\nAC-01 ok\n' > "$R/src/agenda.txt"
git -C "$R" commit -qam 'feat(agenda): show the free slots'
git -C "$R" push -q origin feat/req-012-agenda
git -C "$R" switch -q main
git -C "$R" branch -qD feat/req-012-agenda
rm -f lib.sh
