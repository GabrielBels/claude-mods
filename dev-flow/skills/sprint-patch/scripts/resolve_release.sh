#!/usr/bin/env bash
# Resolve a sprint-close reference (version, run number or commit) to its release and commit.
# Usage: resolve_release.sh <version | run-number | commit-ish>
# Run from inside the project's clone after `git fetch origin`.
# Configuration, from the project's "Release patches" facts:
#   PATCH_REPO              owner/repo passed to gh -R (required)
#   PATCH_RELEASE_WORKFLOW  workflow file whose run number is the release number (required)
#   PATCH_VERSION_TEMPLATE  release version, e.g. 1.0.{run}.{attempt} (default {run}.{attempt})
#   PATCH_BASE_TEMPLATE     base branch name, e.g. patch/{version}-base-branch (default that)
#   PATCH_MAIN              default branch (default main)
set -euo pipefail

REPO="${PATCH_REPO:?set PATCH_REPO to owner/repo}"
WF="${PATCH_RELEASE_WORKFLOW:?set PATCH_RELEASE_WORKFLOW to the release workflow file}"
TEMPLATE="${PATCH_VERSION_TEMPLATE:-{run\}.{attempt\}}"
BASE_TEMPLATE="${PATCH_BASE_TEMPLATE:-patch/{version\}-base-branch}"
MAIN="${PATCH_MAIN:-main}"
ref="${1:?usage: resolve_release.sh <version|run-number|sha>}"

# The version template as a regex: {run} and {attempt} are captured, the attempt is optional.
prefix="${TEMPLATE%%\{run\}*}"
escaped=$(printf '%s' "$prefix" | sed 's/[.[\*^$()+?{|]/\\&/g')
version_re="^${escaped}([0-9]+)(\.([0-9]+))?$"

runs=$(gh run list -R "$REPO" -w "$WF" -L 1000 \
	--json number,databaseId,headSha,headBranch,event,conclusion,createdAt)

attempt=""
if [ -n "$prefix" ] && [[ "$ref" =~ $version_re ]]; then
	n="${BASH_REMATCH[1]}"; attempt="${BASH_REMATCH[3]:-}"
elif [[ "$ref" =~ ^[0-9]{1,6}$ ]] && ! git rev-parse -q --verify "$ref^{commit}" >/dev/null 2>&1; then
	n="$ref"
elif [ -z "$prefix" ] && [[ "$ref" =~ ^([0-9]+)\.([0-9]+)$ ]]; then
	n="${BASH_REMATCH[1]}"; attempt="${BASH_REMATCH[2]}"
else
	n=""
fi

if [ -n "$n" ]; then
	row=$(jq -c --argjson n "$n" '[.[] | select(.number==$n)][0] // empty' <<<"$runs")
	[ -n "$row" ] || { echo "ERROR: no run #$n of $WF found (searched last 1000 runs)" >&2; exit 1; }
	sha=$(jq -r .headSha <<<"$row")
else
	sha=$(git rev-parse --verify "$ref^{commit}")
	row=$(jq -c --arg s "$sha" '[.[] | select(.headSha==$s and .conclusion=="success")] | sort_by(.number) | .[0] // empty' <<<"$runs")
	n=$(jq -r '.number // empty' <<<"${row:-{\}}")
fi

if [ -n "${row:-}" ] && [ -z "$attempt" ]; then
	attempt=$(gh api "repos/$REPO/actions/runs/$(jq -r .databaseId <<<"$row")" --jq .run_attempt 2>/dev/null || echo 1)
fi

echo "SHA=$sha"
echo "SUBJECT=$(git log -1 --format=%s "$sha" 2>/dev/null || echo '<commit not fetched locally>')"
version=""
if [ -n "${row:-}" ]; then
	version="${TEMPLATE//\{run\}/$n}"
	version="${version//\{attempt\}/$attempt}"
	echo "VERSION=$version"
	echo "RUN_BRANCH=$(jq -r .headBranch <<<"$row")"
	echo "RUN_EVENT=$(jq -r .event <<<"$row")"
	echo "RUN_CONCLUSION=$(jq -r .conclusion <<<"$row")"
	echo "RUN_DATE=$(jq -r .createdAt <<<"$row")"
else
	echo "VERSION="
	echo "NOTE=no successful $WF run found for this commit; ask the user which version the patched environment runs"
fi

if git merge-base --is-ancestor "$sha" "origin/$MAIN" 2>/dev/null; then
	echo "ON_MAIN=yes"
	echo "MAIN_AHEAD_BY=$(git rev-list --count "$sha..origin/$MAIN")"
else
	echo "ON_MAIN=no"
fi

if [ -n "$version" ]; then
	base="${BASE_TEMPLATE//\{version\}/$version}"
	if git show-ref -q --verify "refs/remotes/origin/$base"; then
		echo "EXISTING_BASE=origin/$base"
		mb=$(git merge-base "origin/$base" "origin/$MAIN")
		if [ "$mb" = "$sha" ]; then
			echo "EXISTING_BASE_CLEAN=yes"
		else
			# main (or other later work) was merged into the base branch; it no longer equals the released build
			echo "EXISTING_BASE_CLEAN=no (merge-base with $MAIN is $mb, not the release commit)"
		fi
		echo "EXISTING_BASE_TIP=$(git rev-parse "origin/$base") $(git log -1 --format=%s "origin/$base")"
	fi
fi
