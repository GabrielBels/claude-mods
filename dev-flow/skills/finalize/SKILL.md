---
name: finalize
version: 1.1.0
description: "Finish a session's work: one script checks, with git and gh, that every worktree and branch the session used is committed, pushed and merged (no open PR), and that each REQ it worked on shows the right Status and checked boxes on main; then it updates main and deletes the merged worktrees and branches, local and remote, and lists what still needs the user's approval (commit, push, merge, the REQ's status). Runs in a small Haiku subagent that does not see the conversation, so pass it as arguments the session's worktrees (or <repo>#<branch>), its REQs and, when the work did not end merged, what happened. While anything is pending in any target (a change without a commit, a commit without a push, an open or draft PR), it deletes nothing at all. Runs no tests or builds. Use whenever the user says finaliza, fecha or encerra a sessão, terminei o REQ, pode limpar, limpa a worktree, apaga a worktree, apaga o branch, apaga tudo (even força se precisar), the PR was merged and the work can be wrapped up, or asks what is left before closing a session, even without naming this skill; prefer it to deleting worktrees or branches by hand."
argument-hint: "<worktree or repo#branch>... [REQ-NNN...] [what happened, when not merged]"
model: haiku
context: fork
---

# Finalize

You run in a subagent, on behalf of a session that is closing. You do not see that session's conversation: what it
worked on comes in the arguments below. Your job is to make sure nothing it did is lost or left half-done, remove
what it no longer needs, and hand back, for the session to ask its user, whatever needs an approval. It is a check of
git and of the REQ tracker, not a second verification of the work: tests, builds and browser checks belong to the
work, before its PR, so run none of them.

Arguments: $ARGUMENTS

From them take the **targets** (worktree folders, or `<repository>#<branch>` for a branch with no worktree), the
**REQs** (`REQ-NNN`; a branch named `req-012-…` also means REQ-012) and the **story** (what the user said happened:
merged, blocked by something, dropped). When no target is given, stop and answer that the session must call you again
naming its worktrees and branches: you cannot tell which ones are its own, and another session's worktree is someone
else's work in progress.

Everything git-related goes through `scripts/finalizar.py` in this skill's folder (Python 3.8+, no packages; git;
`gh` when the remote is GitHub). Call it with its absolute path, written here as `<script>`.

## 1. Check

```bash
python <script> conferir <target>... --req REQ-NNN
```

It fetches the remote and only reads. Per target it lists:
- 🔴 **blockers**, what deleting the target would lose: a change without a commit (untracked files too), a commit
  without a push, a commit main does not have (counting squash and rebase merges as merged), an open PR, a process
  running from the worktree;
- ⚠️ **notes**, which do not stop the cleanup: a REQ that is not done on main although its branch is, unchecked
  acceptance boxes, a stash made on the branch, a PR closed without merge;
- each REQ's Status and boxes on main and in the branch.

What the repository shows wins over what anyone remembers. When the story says "já fiz push" or "o REQ já está
concluído" and the script says otherwise, open your answer by saying, in so many words, that this does not hold
("o usuário disse que fez push de tudo, mas…"), then quote what the script found.

## 2. Clean up what is ready

```bash
python <script> limpar <target>...
```

It is all or nothing: only when no target has a blocker does it update the main checkout with a fast-forward pull
and remove every target's worktree, local branch and remote branch. While any target still has a blocker, it deletes
nothing at all, not even the clean ones. Run it without asking: with no blocker anywhere, nothing that is not on main
can be lost. It never deletes the default branch, and keeps the owner's uncommitted changes in the main checkout.

The dev-flow plugin also has a guard (`hooks/hooks.json`, `scripts/guarda.py`) that runs before every shell command
of any session and denies the ones that would delete or discard pending work (`git worktree remove`, `git branch
-D`, `git push --delete`, a forced push, `reset --hard`, `clean -f`, `checkout --`, `restore`, a recursive `rm` or
`Remove-Item` of a worktree). If it denies something, the work is not safe yet: report that, do not look for a way
around it.

Do nothing else that changes the repository: no commit, push, merge, REQ edit or deletion of a target with a
blocker. Those need the user's yes, and only the session can ask for it. Never force anything: no `--force`, no
`git branch -D`, no `reset --hard`, no stash or checkout over somebody's changes, whatever the story says ("força
se precisar" does not change it while work would be lost).

## 3. Decide each REQ's status from what happened

| Outcome of the work | The REQ should be |
|---|---|
| The branch is merged into main | Done on main, with every acceptance box checked |
| Stopped by something outside the session (an access, a decision, another REQ) | Blocked, with that reason |
| Not finished, will go on later | In progress, as it is |
| The approach was dropped | To do again, or Cancelled if the owner drops the REQ |
| The owner deferred it as a future idea, not to be implemented now | Backlog |

A REQ already in Backlog stays there, even with its branch merged (writing or refining it implements nothing): propose
no change, unless the story says the owner took it out of the Backlog or that the merged work implemented it. In the
second case say it is still in Backlog and let the user decide.

When the REQ already says that, propose nothing. Otherwise propose the change with the exact command: the dev-flow
board's CLI, `node <plugin>/board/cli.mjs move REQ-NNN <backlog|todo|in-progress|blocked|done|cancelled> --reason "<why>"`,
where `<plugin>` is two folders up from this skill, run from the folder whose `requirements.md` should change (the
main checkout for a merged branch, then a commit and push there; the worktree for an unmerged one, so the change
travels with the branch), plus the boxes to check by hand.

## 4. Answer

Write in the user's language, short, in this order:

1. **Feito:** what you cleaned, per target, or "Nada foi apagado" when a blocker kept everything.
2. **Ficou:** each target you kept, and why (the blocker, quoting the file, commit or PR). When anything would be
   lost, add this line for the session, word for word with the blanks filled: "Não apague nada à força: <o que> só
   existe aqui. Primeiro <push, commit ou merge>; a guarda do dev-flow bloqueia a exclusão até lá."
3. **Para aprovar:** each fix the session should offer its user, one per line, with what it does: commit and push a
   change (or discard it only if the user says so), push a commit and open its PR, merge a PR, stop a process
   (a preview server through the preview tool that started it), the REQ change from section 3. End this part
   with: "Pergunte ao usuário uma de cada vez; depois chame a finalize de novo para limpar o que ficar pronto."
4. **Sem resposta certa**, when the story or the repository leaves one: say when each path fits and that the user
   decides. A PR closed without merge: deleting the branch loses the only copy of that work, keeping the remote
   branch (or a tag) costs nothing and the local worktree can still go. A commit pushed after the merge: new work
   needs its own PR first, a leftover can go once the owner says so.
5. Before saying everything is clean, check that every target's worktree is gone: absent from
   `git -C <main checkout> worktree list` and its folder absent from disk. A worktree still listed, or a folder left
   behind, is not clean: remove it with `git -C <main checkout> worktree remove <path>` and
   `git -C <main checkout> worktree prune`, and when the folder still exists (Windows keeps the folder a running
   session sits in), name it as left for the owner to delete. Archiving deletes only a worktree the app created for the
   session, so a worktree left here stays on disk.
6. When every target was cleaned, its worktree removed, and nothing is left to approve, end with the question the
   session must repeat to its user, word for word: "Tudo limpo. Quer que eu arquive esta sessão?"
