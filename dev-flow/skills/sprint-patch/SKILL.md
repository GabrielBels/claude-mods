---
name: sprint-patch
description: Ship an emergency fix on top of the release an environment runs (usually the build the last sprint closed on, e.g. the demo or staging build), without shipping the current sprint's commits. Resolves the release version to its commit, creates a patch base branch plus a fix branch from it, cherry-picks or writes the fix, opens the fix PR into the base branch, and after the merge dispatches the deployment workflow(s) on the base branch. Reports the new version for whoever promotes builds, then opens the PR from the base branch to main. Project facts (repository, environment, workflows, version format, naming) come from the project's AGENTS.md. Use whenever the user wants a hotfix/patch on a closed sprint or a previous release, mentions "patch branch", "base branch", "patch/1.0.xxxx", "sprint fechada", "corrigir a versão da demo", "emendar um fix no bundle da sprint passada", "disparar o CD na patch", "pegar a versão gerada pro manager", or asks to put one fix on an old commit/version without the rest of main, even without saying "patch".
---

# Sprint patch

An environment (demo, staging, a customer's UAT) runs a release built from the commit where the last sprint closed. main has moved on with the current sprint's work. An emergency fix has to reach that environment **without** the new work. So we branch from the release commit, put only the fix on it, build that branch as a new release, and then send the fix back to main.

```
main ─── A ── c1 ── c2 ── … ── c20                 A = sprint close = release 2.3.512.1
          \
           A ── F    patch/2.3.512.1-base-branch   F = squash of the fix PR
            \  /
             fix     patch/2.3.512.1-PROJ-1234-short-desc

base-branch ──workflow_dispatch──▶ deploy run #540 ──▶ release 2.3.540.1 ──▶ promoted to the environment
base-branch ──PR──▶ main
```

The whole point is isolation. Don't let current-sprint code onto the base branch at any stage. If the fix only works with sprint code, stop and tell the user (see Phase 2).

## Project facts

Everything project-specific comes from a `## Release patches` section in the project's `AGENTS.md` (or `CLAUDE.md`). [references/project-facts.md](references/project-facts.md) lists its fields and a filled example. Read the section before anything else, and use its values wherever this skill says `<repo>`, `<environment>`, `<release workflow>`, `<version>` or `<main>`.

When the section is missing or a field is empty:
1. Discover what you can: `git remote get-url origin` for the repository; the workflows under `.github/workflows/` that have both `workflow_dispatch` and a `push` trigger with `paths:` for the deployment workflows; `scripts/affected_workflows.py` prints each one's version format; `.github/pull_request_template.md`; the merge settings with `gh api repos/<repo> --jq '{squash: .allow_squash_merge, merge: .allow_merge_commit, delete: .delete_branch_on_merge}'`; past patch branches with `git branch -r --list 'origin/patch/*'`.
2. Ask the user only for what discovery could not settle, in one message: which environment runs the closed-sprint release, which workflow's run number is the release number, and who promotes builds to that environment.
3. Offer to add the section to `AGENTS.md` with the values found. Editing it is a change to the project's instructions: write it only on the user's yes.

## Everything in English

Write everything in English, even when the user writes in Portuguese. That covers replies, questions, the summaries, branch names, commits, PR text and the handoff message.

## Phase 0: Find where the user is

This flow spans hours or days and the skill may be invoked mid-way. Run `git fetch origin --prune`, then work out the state:

- No base branch yet → Phase 1.
- Base branch exists and the fix PR is open → report its status and wait for approval.
- Fix PR merged and no patch deployment run yet → Phase 3.
- Patch release already built → Phase 4.

Look with `gh pr list -R <repo> --state all --search "base:<base branch>"` and `gh run list -R <repo> -w <release workflow> -b <base branch>`.

## Phase 1: Resolve the release and collect inputs

You need:
1. **Sprint-close reference.** A version (`2.3.530.1`), a run number (`530`) or a SHA (`3c9e1f2`).
2. **Ticket.** Ask if it wasn't given; it goes in the branch, commit and PR.
3. **Fix source.**
   - Cherry-pick: the commit(s) already on main, usually the squash commit of the original PR, findable by ticket with `git log origin/<main> --grep=<TICKET>`.
   - New: written directly on the patch branch.
4. **Reviewer(s)** for the fix PR (GitHub usernames). The skill can't guess the right one, so ask.

Resolve the reference from the repo root, with the project facts as environment variables:

```bash
PATCH_REPO=<repo> PATCH_RELEASE_WORKFLOW=<release workflow> PATCH_VERSION_TEMPLATE='<version format>' \
PATCH_BASE_TEMPLATE='<base branch format>' PATCH_MAIN=<main> \
  <skill-base-dir>/scripts/resolve_release.sh <reference>
```

`<skill-base-dir>` is shown in the "Base directory for this skill:" header above. The script prints the SHA, version, the run that built it, whether the SHA is on main, how far main is ahead, and whether a base branch for that version already exists and is clean. Read the output carefully:

- **`VERSION=` empty.** No successful run built that SHA, often because the commit didn't touch the workflow's paths. Ask the user which version the environment actually runs. Name the branches after that version, or `patch/<short-sha>-base-branch` if there isn't one.
- **`RUN_BRANCH` is a patch base branch.** The environment already runs an earlier patch. The new fix goes on top of that patch base branch, not on the original sprint commit. Otherwise the earlier patch would disappear from the environment.
- **`EXISTING_BASE` with `EXISTING_BASE_CLEAN=yes`.** A second fix for the same release. Reuse that branch, because it holds what the environment runs.
- **`EXISTING_BASE_CLEAN=no`.** main was merged into that base branch at some point. It no longer matches the environment. Don't build on it. Ask the user which commit the environment really runs and propose a new branch name.

Show the user a short summary and get one go-ahead before pushing anything. Include:
- the release and SHA, with commit subject and date
- "main is N commits ahead; none of them will go to <environment>"
- the branch names
- the fix source
- the reviewer

## Phase 2: Branches, fix, PR

If the working tree is dirty, use a worktree (`git worktree add ../<repo-name>-patch-<version> <sha>`) instead of switching branches under the user's feet.

```bash
git push origin <sha>:refs/heads/<base branch>        # skip if reusing a clean base
git switch -c <fix branch> origin/<base branch>
```

**Cherry-pick** with `git cherry-pick -x <sha>...`. The `-x` records which main commit it came from, and reviewers rely on that. For a true merge commit, add `-m 1`. If it conflicts, the fix was probably written against sprint code the environment doesn't have:
- If you can adapt the fix minimally to the old code, do it, and list every adaptation in the PR description.
- If the fix needs a feature, refactor or migration from the current sprint, stop and explain. Porting that dependency would ship untested sprint work to the environment, which is exactly what this flow avoids. The user decides.

**New fix:** follow the project's rules (its `AGENTS.md`, code style and test conventions, and any code rules the project facts name). Keep it as small as possible. A patch is no place for cleanup.

Then check the result before pushing:
- Run `git diff origin/<base branch>...HEAD --stat` and confirm that only the fix's files appear.
- Run `git log --oneline origin/<base branch>..HEAD` and confirm that only the fix commits appear.

Push, then open the PR **into the base branch**. Never open it against main:

```bash
git push -u origin HEAD
gh pr create -R <repo> \
  --base <base branch> --head <fix branch> \
  --title "<TICKET>: <description>" --body-file <filled-template.md> \
  --reviewer <user>[,<user>]
```

When the project has a PR template, fill every section, delete options that don't apply, and tick checklist items honestly. In the description, state the following:
- this is a patch on release `<version>` (`<sha>`) for `<environment>`
- where the fix came from (cherry-pick of `<main sha>` / PR #n, or new)
- any adaptations made to fit the old code

**Stop here.** Give the user the PR link. Approval and merge belong to the reviewer and the user; don't merge it yourself unless the user explicitly asks.

## Phase 3: Build the patch release and hand it off

Start this phase after the fix PR is merged. Check with `gh pr view <n> -R <repo> --json state,mergedAt`, then run `git fetch origin`.

**The user decides which components the patch involves.** Ask with a multi-select question (AskUserQuestion, `multiSelect: true`), one option per deployment workflow in the project facts. Don't pick for them: only they know what the environment deploys and what will be promoted.

After they answer, cross-check the choice with:

```bash
<skill-base-dir>/scripts/affected_workflows.py <release-sha> origin/<base branch> <workflow file> [<workflow file> ...]
```

The script replays each workflow's `paths:` filter over the patch diff and prints each one's version format. If it flags a component the user left out, point out the mismatch once, naming the matching files, and let them confirm or change the choice. Then dispatch exactly what they chose.

Before dispatching:
- check `gh run list -R <repo> -w <wf> -s in_progress`
- when the workflow uses `concurrency: cancel-in-progress`, warn that a dispatch cancels a main run in progress, and a push to main during the patch build cancels the patch build
- get an explicit go-ahead, because the dispatch builds and deploys

Then:

```bash
gh workflow run <wf> -R <repo> --ref <base branch>
gh run list -R <repo> -w <wf> -b <base branch> -e workflow_dispatch -L 1 \
  --json databaseId,number,url,status,createdAt     # make sure createdAt is after the dispatch, not an older run
gh run watch <databaseId> -R <repo> --exit-status   # run in the background; it takes a while
```

Build the version from the workflow's format (the script prints it, e.g. `1.0.{run}.{attempt}`) using `number` and `run_attempt` from `gh api repos/<repo>/actions/runs/<databaseId>`. If the run was cancelled or failed and gets re-run, the attempt increases. Then the version changes too, so report the final one.

Once every run succeeds, give the user a short, paste-ready message for whoever promotes builds to the environment, in English. Include:
- ticket and one-line summary of the fix
- the version(s) to promote, one per workflow, labelled by component
- what it replaces: `<old version>` (`<release sha>`)
- links to the fix PR and the deployment run(s)

## Phase 4: PR from the base branch to main

The fix must not live only on the patch. Before opening the PR, check what it would actually change:

```bash
git merge-tree --write-tree origin/<main> origin/<base branch>
```

- **Conflicts.** Resolve them on a separate branch: create `<base branch without -base-branch>-merge-main` from the base branch, merge `origin/<main>` into it, and open the PR from that branch. Don't merge main into the base branch itself. The base branch is what the environment runs, and the next emergency patch for this release has to start from it clean.
- **Resulting tree equals `origin/<main>^{tree}`.** This is typical when the fix was cherry-picked from main, so the PR would change nothing. Say so in one line and ask for approval to open it. Open it on a yes, and say in the PR description that it records the patch and changes nothing.
- **Otherwise,** open the PR with `gh pr create -R <repo> --base <main> --head <base branch>`. The title is the squash subject on the base branch, and the body uses the template. When the repository deletes branches on merge, note that merging deletes the base branch, and that it can be recreated from the patch release's SHA if the environment needs another patch.

## Final report

End with a compact status covering:
- release patched (version + SHA)
- branches created
- fix PR (link + state)
- patch release version(s) + run link(s)
- PR to main (link, or why it was skipped)
- anything waiting on someone else (review, promotion)
