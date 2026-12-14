#!/usr/bin/env bash
set -eu
cp -R "$(dirname "$0")/files/." .
if [ -f .setup.sh ]; then bash .setup.sh; rm -f .setup.sh; fi
