. ./lib.sh
projeto
git -C "$R" switch -qc fix/ajuste-agenda
printf 'agenda\nhorario corrigido\n' > "$R/src/agenda.txt"
git -C "$R" commit -qam 'fix(agenda): correct the slot label'
git -C "$R" push -q origin fix/ajuste-agenda
git -C "$R" switch -q main
rm -f lib.sh
