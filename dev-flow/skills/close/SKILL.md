---
name: close
version: 1.0.0
description: "Ship and close a session in one command, without asking again: commit and push the session's pending work, merge its PR (or, with no PR, put its branch on main), move the REQs it finished to done, clean up its branches and worktrees, update the main checkout, and archive the session. It stops before merging, and archives nothing, when something is not ok: failing checks, a merge conflict, changes requested in review, or changes it cannot tell are the session's. Use whenever the user asks to wrap up and archive in one go: fecha, fecha tudo, manda pra main e arquiva, push tudo pra main, merge e arquiva se tiver ok, se tiver tudo ok arquiva, or /close. For a check and cleanup without merging or archiving, use finalize."
argument-hint: "[REQ-NNN...] [sem arquivar]"
---

# Close

Arguments: $ARGUMENTS

Calling this skill is the user's explicit go-ahead to commit, push, merge, clean up and archive this session's work.
Do not ask again before any of these steps. Stop only on the conditions under "Stop", and then report.

## 1. What this session owns

From the conversation, list:
- this session's worktree (the working directory, when it is a worktree) and its branch;
- other worktrees or branches this session created or worked on;
- the REQs it worked on (given as arguments, named in the conversation, or in a branch name such as `req-176-…`);
- when it ran in the main checkout instead of a worktree, the files it changed.

Another session's worktree or branch is someone else's work in progress: never touch it.

## 2. REQ status

For each REQ this session finished (every story of it is in this work), move it to done before committing, so the
change travels with the merge: from the worktree, run `node <plugin>/board/cli.mjs move REQ-NNN done --reason "<PR
or commit>"`, where `<plugin>` is two folders up from this skill, and check the acceptance boxes the session verified.
Leave a REQ that is only partly done as it is, and leave unchecked any box the session did not verify; list both in the
report.

A REQ whose Status starts with `Backlog` is a future idea, not to be implemented now: never move it on your own,
whatever the branch name says or the session did with it (writing, refining or parking it does not finish it). When
this session's work did implement one that is still in Backlog, leave its Status and name it in the report for the
owner to decide.

## 3. Commit and push

- In a worktree this session owns, commit everything pending. In the main checkout, stage only the files this session
  changed and leave the user's other changes untouched.
- Write the message as a conventional commit, `type(scope): description` under 72 characters, with the why in the body
  and the attribution trailer the environment asks for.
- Push the branch with `git push -u origin <branch>`. Never force a push.

## 4. Merge

Find the default branch (`git symbolic-ref --short refs/remotes/origin/HEAD`) and merge each branch this session owns:

- **With an open PR** (`gh pr view <branch> --json number,url,isDraft,mergeable,reviewDecision`):
  1. If it is a draft, run `gh pr ready <n>`.
  2. If it is behind or conflicts with the default branch, `git merge origin/<default>` into the branch and push. A
     conflict stops the close.
  3. Wait for its checks: `gh pr checks <n> --watch --fail-fast`, run in the background, for at most 15 minutes. A PR
     without checks goes on.
  4. If `reviewDecision` is `CHANGES_REQUESTED`, stop.
  5. Merge it the way the repository merges: when `git log --first-parent -5 --format=%s origin/<default>` shows
     "Merge pull request #", use `gh pr merge <n> --merge`; when subjects end in "(#N)", use `--squash`; otherwise
     `--merge`. Leave branch deletion to step 5.
- **Without a PR**, which is what "manda pra main" means: `git merge origin/<default>` into the branch, then
  `git push origin HEAD:<default>`. If the push is rejected because the default branch moved, fetch, merge and push
  once more; a second rejection stops the close.

## 5. Clean up

- For the other worktrees and branches this session owns, run `dev-flow:finalize` with them, the REQs and the story
  "merged by close". It deletes what is ready and reports what is not.
- For this session's own worktree, which cannot be removed while the session runs in it: detach and delete the local
  branch first (`git switch --detach`, then `git branch -d <branch>`), then the remote one
  (`git push origin --delete <branch>`). In this order the guard still sees the branch's commits on the remote after a
  squash merge. The dev-flow guard lets these commands through only when nothing is pending; if it denies one, stop.
- Before archiving, leave no worktree of this session behind. Archiving deletes only a worktree the app created for
  the session, and keeps it when it holds uncommitted changes; a worktree made with `git worktree add` stays on disk.
  In `git -C <main checkout> worktree list`, every worktree this session created or worked in must be gone except its
  own app-created one, and that one must be clean (`git status --porcelain` prints nothing). Remove any other with
  `git -C <main checkout> worktree remove <path>`, then `git -C <main checkout> worktree prune`, and check that its
  folder no longer exists. When this session runs in a worktree it made with `git worktree add`, remove it the same
  way from the main checkout; if Windows keeps the folder because the session runs in it, name the folder in the
  report so the owner deletes it.
- Update the main checkout: `git -C <main checkout> pull --ff-only` when it is on the default branch. If the user's
  uncommitted changes block the pull, leave them and say so.

## 6. Report and archive

Write the report in Brazilian Portuguese, short: the commits pushed, the PR merged (with its link) or the push to the
default branch, the REQs moved and the boxes left unchecked, what was deleted, and that the session is being archived.

Then, in the same message and as the last tool call, archive this session with
`mcp__ccd_session_mgmt__archive_session` (`session_id: "self"`, `reason`: what was merged). The conversation ends there.
Skip the archive when the arguments say "sem arquivar" or when anything under "Stop" happened.

## Stop

Stop merging and do not archive when any of these happens: a check fails or does not finish within 15 minutes, a merge
conflicts, review requested changes, a push is rejected twice, there are pending changes you cannot tell are this
session's, a guard denies a command, or finalize leaves a blocker. Keep what was already committed and pushed. Report
in Brazilian Portuguese what was done, what stopped and why (quote the check, file, review or command), and the one
action that unblocks it. Never force anything: no `--force`, `branch -D`, `reset --hard` or deletion of a branch that
is not merged.
