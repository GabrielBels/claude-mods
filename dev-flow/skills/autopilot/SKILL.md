---
name: autopilot
version: 2.0.0
description: "Run approved REQs unattended as an orchestrator: the session that receives the REQs dispatches one child session per REQ (own worktree), at most --max-parallel N at once (default 1, even for one REQ; also asked in words: em paralelo, sessões paralelas, no máximo N ao mesmo tempo), holds a REQ until the REQs it depends on merge, fills the slot when a child reports, never dispatches the dependents of a stopped child, and archives itself only at the end, never with a child stopped. Use whenever the user asks to run REQs on their own (autopilot, piloto automático, roda os REQs em sequência ou em paralelo, implementa revisa e mergeia sozinho, /autopilot REQ-NNN ... or /autopilot #N, revisa o PR até zerar e mergeia), AND every time an autopilot session wakes up: an orchestrator when a child session ends its turn or reports `AUTOPILOT: merged|stopped|awaiting REQ-NNN PR #n` (to dispatch the next REQ, report a stop or close the run), and a child when its autopilot Workflow completes (to report with that status line). Not for a one-off PR review (dev-flow:pr-review) or closing a session's own work (dev-flow:close). Each child runs a Workflow with one clean context per stage: implement the goal brief to a PR, review with dev-flow:pr-review (Opus high on round 1, medium after), fix, repeat until no finding asks for a change, run the full pre-merge gate once, merge, move the REQ to done; a conflict with main at merge time is resolved, quickly reviewed and gated again. Also takes an open PR with no REQ. Flags: --simular (dry run, only the plan), --sem-merge (PRs stay open), --base-branch <branch>, --max-rounds N, --implement|--review|--fix|--gate|--merge <Claude tier or OpenCode provider/model>; a brief whose Branch line points to another repository runs there."
argument-hint: "[REQ-NNN ...] [#N | PR URL | branch] [--max-parallel N] [--implement|--review|--fix|--gate|--merge <opus|sonnet/high|provider/model>] [--max-rounds N] [--base-branch <branch>] [--sem-merge] [--simular] [sem arquivar]"
---

# Autopilot

Arguments: $ARGUMENTS

Calling this skill is the owner's go-ahead, for the REQs and pull requests it names (or the current branch's pull
request), to start one child session per REQ, to commit and push the pending work of this session's own worktree, push
branches, open pull requests, post reviews, merge the pull requests and delete the merged branches and worktrees, and to
archive the sessions of the run at its end. Do not ask again before any of these steps.
With `--sem-merge` (or "sem merge", "deixa o PR pra aprovação") it merges nothing and deletes no branch or worktree:
each pull request stays open for the people who approve it.

## Roles

A run has three roles; decide which one this session plays before anything else. Whatever the role, every message
to the owner is in Brazilian Portuguese, even when the turn starts from an app note or a tool result in English.

- **Orchestrator** (any session that receives the REQs, whatever their number): it runs the checks of step 1 for the
  whole list, then never runs the workflow itself. It dispatches each REQ to its own child session (step 4), at most
  `--max-parallel N` children working at once, follows their reports, and archives itself at the end.
- **Child**: a session whose prompt says it runs one REQ (or one pull request) for an orchestrator ("This session runs
  only REQ-NNN, for the autopilot orchestrator session ..."). It runs step 1 for that item, starts the workflow (step 2)
  and reports (step 3) with a final status line. It never dispatches, hands off or archives a session, its own included:
  the orchestrator archives it.
- **Direct**: the pull request checked out in this session's working directory (no argument, or `#N` of that branch). It
  cannot move to another worktree, so this session runs it itself, as a child does, and archives itself once it merges
  (step 3). It runs alone: with any other item in the list, stop and say to run that pull request on its own.

**Parallel limit.** `--max-parallel N` (or `--paralelo N`) caps how many children work at once; it defaults to 1, so
by default REQs run one after another, each in its own session, a single REQ included. A request in words sets it too:
"em paralelo", "sessões paralelas", "ao mesmo tempo", "N de cada vez", "no máximo N ao mesmo tempo" give N; "em paralelo"
with no number means every REQ that is ready at once. A REQ is ready when every REQ on its `> Depends on:` line is done;
the limit never makes a REQ start before its dependencies merge, so fewer children than N may run (say why).

The workflow script does the work, each stage in a fresh agent:

| Stage | Default model / effort | Ends when |
|---|---|---|
| Implement | sonnet / high | the goal brief's Done When holds and its PR is open as a draft. An incomplete run is continued by a fresh agent, at most 3 runs. REQs only: a pull request with no REQ starts at review |
| Review | opus / high on round 1, opus / medium after | `dev-flow:pr-review` posted its review. Round 1 is the discovery review, at high effort; later rounds are closure-only (AGENTS.md, Code Review Convergence) at medium, as are the closure review of a gate fix and the quick review of a conflict fix, both outside the round cap. A `--review` spec with an effort (`opus/xhigh`) holds for every round |
| Fix | sonnet / medium | each finding that asks for a change (🔴, 🟡, 🟢 `nitpick`) is fixed or declined with evidence on its thread, its affected tests passed and the branch is pushed; or, after a failed final gate, each failure is fixed and pushed; or, after a conflict with the base branch, the base is merged in and each conflict resolved and pushed |
| Gate | sonnet / medium | the full pre-merge gate of AGENTS.md passed on the frozen head, once, and a PR comment records each check. A failure goes to a fix stage (reviewed first when it changes production code) and the gate runs again, at most 3 runs |
| Merge | sonnet / medium | `dev-flow:close <REQ> sem arquivar` (`sem arquivar` alone for a pull request with no REQ) merged the head the gate passed (plus its own commit of the REQ's Status and acceptance boxes, which touches only the requirements file and the breakdown), moved the REQ to done and deleted its branch; the worktree is removed and the main checkout pulled. The PR stays a draft until this stage marks it ready right before the merge. Skipped with `--sem-merge`: the gate marks the PR ready for review and it stays open for human approval |

**Conflict with the base branch.** Children merge into the same base branch, so a pull request can conflict with it
when its turn to merge comes. The merge stage checks that first and merges nothing on a conflict; a conflict fix then
merges `origin/<base>` into the branch (never a rebase or a force push) and resolves each conflict keeping both sides,
a quick review checks only that resolution, and the final gate runs again before the next merge try. At most 3 conflict
fixes per pull request; a conflict only the owner can settle stops the child.

**Session tier.** The orchestrator and its children run on Opus 5.5 (`claude-opus-5-5`) at `medium` effort, the owner's
choice: they check, start the workflow, report and dispatch, while the stages keep their own tiers. Before step 1, read
this session's `model` and `effort` (`mcp__ccd_session_mgmt__get_session`, `session_id: "self"`) and set what differs
with `mcp__ccd_session_mgmt__set_session_model` and `mcp__ccd_session_mgmt__set_session_effort` (`session_id: "self"`);
they apply from the next request. When the app refuses, go on and say so in one line. Children get both in
`start_session`.

**Stage engines.** `--<stage> <spec>` changes who runs a stage, for every item of the run; the stages are `implement`
(alias `--implementar`, `--implementador`), `review` (`--revisar`), `fix` (`--corrigir`), `gate` and `merge`. The spec is:
- a Claude tier: `opus`, `sonnet`, `haiku` or `fable`, optionally with an effort (`sonnet/high`, `opus/xhigh`); the stage
  runs as an in-process agent on that tier, effort defaulting to the stage's;
- anything else of the form `<provider>/<model>[#variant]` is an OpenCode model id, passed as is to
  `opencode run --model`, as `opencode models` lists it, with an optional reasoning variant after `#`
  (`opencode-go/qwen4-max#xhigh`: Qwen4 Max of the OpenCode Go provider, at xhigh).
  The stage runs through the OpenCode CLI: a thin Claude agent (sonnet / low) checks `opencode --version`, writes the
  stage's instructions to a file in the system temp folder, runs `opencode run --model <model> --auto --archived` (`--auto` approves every permission no rule denies, since nobody
  answers; `--archived` keeps the run out of the session list) from the item's worktree
  (the repository root before one exists, for implement) in the background with a timeout
  (`opencodeTimeoutMinutes`, default 240), waits for it, reads the JSON result OpenCode writes, checks its claims with
  read-only commands (implement: the PR is open on the right base, the branch is pushed, the worktree is clean and the
  brief's fast local validators pass; review: the review is posted on that head; fix: the head is pushed; gate: the
  head and the comment; merge: the PR is merged) and returns the stage's usual result. OpenCode reads a skill from its
  `SKILL.md` file, since it has no Skill tool. OpenCode missing, a model `opencode models` does not list, a failing run
  (`Model unavailable` exits 1), a timeout or no valid result stops the chain at that stage with the reason and, when it is
  missing, how to install it (`npm install -g @opencode/cli`, then `opencode auth login`).
`opencode` alone, with no model, is refused: say which model. Without these flags every stage runs on its default tier.

**Test lanes run once, at the last possible moment.** Implement and fix stages run the build and only the tests of
the code they change, by filter (the affected test classes); never a whole lane, whatever the brief's Work Order says.
Review stages run no lane: the reviewer judges the code and the evidence. Once a review round asks for no change, the
Gate stage runs, on the frozen diff: the build, the whole default (fast) lane, every other lane AGENTS.md requires
before a merge in the scope it gives (for example only the database tests of the changed area, plus the migration
tests when the diff adds a migration), and the browser validation and visual pass AGENTS.md requires for frontend
changes. A lane AGENTS.md leaves to Continuous Delivery never runs in the flow. A failed gate gets a fix stage that
fixes only what failed, and the gate runs every check again. A gate fix that changes only test files goes straight
back to the gate. A gate fix that changes anything else (production code, configuration, scripts, migrations) gets a
closure review of that fix's diff alone before the gate runs again; that review is not one of the 3 review rounds, and
when it asks for a change a fix stage handles its findings and the gate runs again. A gate still failing
after 3 runs, or one only the owner can unblock (an environment problem, a failure that also happens on the default
branch), stops the chain before the merge. The merge stage merges only the head the gate passed, plus the commit in which `dev-flow:close` moves the REQ to done
and checks its boxes: any other change after the gate stops the merge, and the merge is pinned to the head it checked
(`gh pr merge --match-head-commit`).

Review and fix repeat until a `dev-flow:pr-review` round has no 🔴, no 🟡 and no 🟢 `nitpick`; a 🟢 `note` asks for no
change and never holds the loop. Then the Gate stage runs. A pull request gets at most 3 review rounds, counting the rounds an earlier run
already posted on it; `--max-rounds` can lower that cap, never raise it. The last round's reviewer is told no review
follows it, so it checks each fix against the code and the gates' evidence and raises everything that must change
before the merge. When that round still asks for a change, the run stops there without merging and reports the open
findings. A REQ
starts only after every REQ it depends on merged. A stop ends that child's REQ and blocks the REQs that depend on it,
directly or through another REQ; the REQs that do not depend on it go on. With `--sem-merge`, an item ends when its gate
passes, its PR waiting for approval; since nothing merges, no REQ in the list may depend on another REQ in it.

**Source branch.** The briefs, the requirements file and each REQ's Status are read from the source branch, and REQ
branches are cut from it: the default branch, or the branch `--base-branch <branch>` names when the repository lets
nothing reach the default branch before approval. Every pull request of this repository still targets the default
branch, so a REQ's PR also carries the source branch's commits the default branch lacks (its docs and brief). Below,
`<source>` is that branch.

**Code in another repository.** A brief whose `- Branch:` line puts the code in a worktree of another repository
(for example a collector service `acme-collector`), with a pull request into a named base branch of it
(`feat/camoufox-engine`, or its `main`), runs there: its item carries `targetRepo` (the local clone: the folder with that
name next to this repository, or the path the line gives), `targetRepoName` (the `owner/name` that `gh repo view --json nameWithOwner` resolves from that clone),
`targetBase` (the branch the line says the PR targets) and `targetDefaultBranch` (that clone's
`git symbolic-ref --short refs/remotes/origin/HEAD`). Implement works in a worktree of `targetRepo` cut from
`origin/<targetBase>` and opens the code PR into `targetBase`; the brief's branch in this repository, which carries
only its Decision Log, Parked and Status, gets its own worktree and PR into the default branch (the item's `docsBranch`,
`docsPr`, `docsWorktree`). Review, fix and gate work on the code PR (`-R <targetRepoName>`); when `targetRepo` has no
AGENTS.md, the gate runs its manifest's test script and the brief's local validators, and checks the recorded evidence
of the ones that need the real runtime. Merge merges the code PR into `targetBase` only at the gated head
(`gh pr merge --match-head-commit`), then runs `dev-flow:close <REQ> sem arquivar` from the docs worktree, which moves
the REQ to done and merges the docs PR. A pull request whose head is a long-lived base branch (`targetBase` when it is
not the default branch: the cutover PR `feat/camoufox-engine` → `main`) is never reviewed or merged by the autopilot.

## 1. Check before starting

Run these checks yourself; they are fast and read-only. The orchestrator runs them for the whole list, so a problem
with any REQ stops the run before any session starts; it creates no worktree and commits nothing (the children do, each
for its item). A child runs them again for its own item, to build the workflow's `args`. In a child, the repository root
is the main checkout its prompt names (the first entry of `git worktree list`), not the worktree the session sits in.

1. The repository root, the default branch (`git symbolic-ref --short refs/remotes/origin/HEAD`), and `git fetch origin`.
   `gh repo view --json nameWithOwner` must resolve the repository, since every stage after implement works on a
   GitHub pull request. Other sessions on this machine change the active `gh` account, so never switch it (no
   `gh auth switch`): when a `gh` or `git` command fails on authentication or cannot see the repository, retry that
   command once with the token of the account that owns the repository, `<owner>` taken from the GitHub remote URL:
   `GH_TOKEN="$(gh auth token -u <owner>)" gh ...`, or for git
   `git -c credential.helper= -c 'credential.helper=!f(){ echo username=<owner>; echo "password=$(gh auth token -u <owner>)"; }; f' <cmd>`.
   Every stage of the workflow follows the same rule. Still failing: stop.
2. When a stage runs through OpenCode: `opencode --version` works and `opencode models` lists each model (its id
   without the `#variant`, as a whole line). Otherwise stop: say that OpenCode is missing or that the model is not
   among the signed-in ones (list the closest ids `opencode models` shows), that `npm install -g @opencode/cli` (or the Windows zip of https://opencode.ai/docs/) installs it and
   `opencode auth login` signs it in, and never install it yourself. A spec that is neither a Claude tier nor
   `<provider>/<model>` stops the run, as does `opencode` with no model.
3. This session's permission mode and id (`mcp__ccd_session_mgmt__get_session` with `session_id: "self"`, when
   available): the workflow's agents and the children inherit the mode, so in `default` or `plan` mode every command would wait for an approval nobody gives.
   Stop and tell the owner to switch the session to auto mode.
4. Resolve `{base}` per `skills/_shared/output-paths.md` and find the requirements file (`{base}/requirements.md`, or the
   `requirements.md` that `git ls-files` finds when the project keeps it elsewhere).
5. With `--base-branch`, the branch is on origin (`git ls-remote --heads origin <branch>` prints it). Otherwise stop,
   and tell the owner to push it; the run never pushes a branch another session owns.
   For each REQ (read everything from `origin/<source>`, never from the working tree, which may hold unmerged edits):
   - Its brief `{base}/goals/REQ-NNN.md` exists on the source branch: `git cat-file -e origin/<source>:{base}/goals/REQ-NNN.md`.
     Missing there (absent, or only in the working tree or an unpushed commit): stop, and tell the owner to run
     `/dev-flow:define-goal REQ-NNN` and merge the brief first (or, with `--base-branch`, commit and push it to that branch).
   - Its repository: when the brief's `- Branch:` line puts the code in another repository, fill the item's
     `targetRepo`, `targetRepoName`, `targetBase` and `targetDefaultBranch` as in "Code in another repository", and the
     docs branch the line names for this repository. A clone that is missing, or that `gh repo view` cannot resolve,
     stops the run. `targetBase` must be on origin (`git -C <targetRepo> ls-remote --heads origin <targetBase>`)
     unless this REQ's brief, or an earlier REQ's in the run, creates it. A brief that starts from `targetBase` "after the
     cutover" runs only when the cutover pull request (head the long-lived base, base `targetBase`) is merged
     (`gh pr list -R <targetRepoName> --state merged --head <long-lived base> --base <targetBase>`); otherwise stop and
     say the owner merges it first.
   - The brief is not stacked: the branch its Objective names is cut from the default branch (or from `<source>`), or,
     for code in another repository, from its `targetBase`. A stacked brief stops the
     run, because every stage works from `<source>` and targets the default branch; say so, and that the owner regenerates
     the brief with `/dev-flow:define-goal` once its dependencies run first (in the same autopilot or before it).
   - A REQ is done when its `**Status**` in the requirements file on `origin/<source>` starts with `Completed`. Skip
     a done REQ and say so.
   - A REQ whose `**Status**` on `origin/<source>` starts with `Backlog` is a future idea, not to be implemented now:
     refuse it, whatever its brief, branch or PR. Stop, and tell the owner to take it out of the Backlog first
     (`node "<plugin>/board/cli.mjs" move REQ-NNN todo --reason "<why>"`, where `<plugin>` is two folders up from this
     skill, then commit and merge that into `<source>`) and to run the autopilot again. A move that is only in
     a worktree or in an unpushed commit does not count.
   - Trust `origin/<source>` over the owner's message. When the message states something it contradicts ("os briefs
     já estão na main", "o REQ-012 já foi mergeado"), quote that statement in the answer and say what the repository
     shows instead.
   - Every REQ on its `> Depends on:` line is done or is in this list. Otherwise stop and name the missing REQ. With
     `--sem-merge` it must be done: a dependency in the list would not be merged when this REQ starts, so stop and say
     to run the dependency first and this REQ after its PR merges.
   - Its starting stage, from the branch the brief's Objective names (for code in another repository: the code branch,
     looked up in `targetRepo` with `git -C <targetRepo> ls-remote`, `gh pr list -R <targetRepoName> --state open
     --head <branch> --base <targetBase>` and `gh api repos/<targetRepoName>/pulls/<n>/reviews`; and, for the item's
     `docsPr` and `docsWorktree`, the docs branch's open PR and worktree in this repository):
     - the branch is not on origin (`git ls-remote --heads origin <branch>` prints nothing): `implement`;
     - the branch is on origin with an open PR (`gh pr list --state open --head <branch> --json number,url`): `review`,
       with the PR number and URL, and `priorRounds`: the reviews `dev-flow:pr-review` already posted on it, whose body
       opens with the traffic-light count (`gh api repos/{owner}/{repo}/pulls/<n>/reviews --jq '[.[] | select(.body |
       startswith("🔴"))] | length'`; replies on threads have no such body);
     - that open PR's review loop already ended clean (a run stopped at the gate): `gate`, with the same fields. It
       ended clean when the latest of those reviews asks for no change (its count line shows `🔴 0 · 🟡 0`, and none of
       its comments or body bullets is a 🟢 `nitpick`) and every file changed between the commit it reviewed (its
       `commit_id`) and the PR head is a test file (`git diff --name-only <commit_id> origin/<branch>`). The run then
       skips the review loop and spends no review round, even on a PR that already had 3;
     - the branch is on origin without an open PR: `implement`, which resumes that branch.
     A REQ on origin needs its worktree (a child or a direct run only; the orchestrator only names it): take it from `git worktree list`, or create it with
     `git worktree add <repo>/.claude/worktrees/<branch name after the last slash> <branch>` (`<repo>` is `targetRepo`
     for code in another repository).
   Then put the REQs in dependency order: each one after the REQs on its `Depends on` line, otherwise in the order
   given. Say so when the order changed. Pull requests with no REQ (below) come before the REQs, in the order given.
   This run order is the order in which the orchestrator dispatches ready items.
6. The main checkout is on the default branch with no uncommitted change to a tracked file: the merge stage pulls into
   it. So is the main checkout of a `targetRepo` whose `targetBase` is its default branch. With `--sem-merge` there is no merge stage: skip this check. Untracked files that no merge touches do not block. Never stash, commit or discard the owner's changes: stop and
   say which files are in the way.

**Pull requests with no REQ.** An argument that is `#N`, a pull request URL or a branch name names a pull request.
With no REQ and no pull request in the arguments, take the pull request of the branch checked out in this session's
working directory; when that is the default branch, there is none to take: stop and ask for the REQs or the pull request.
That pull request, and any whose worktree is this session's working directory, runs here directly (see Roles); the
orchestrator dispatches every other one to a child, as it does a REQ. For each pull request:
- Read it with `gh pr view <ref> --json number,url,title,state,headRefName,baseRefName,isCrossRepository` (no `<ref>`
  for the current branch). It must be open, target the default branch and come from this repository
  (`isCrossRepository` false). Otherwise stop and say which of these fails.
- When its branch or title names a REQ (`req-012-…`, `REQ-012`) whose brief is on the source branch and which is not
  done, run it as that REQ instead, with the checks of item 5; it starts at review or at the gate. Otherwise it is an item with
  `id: "PR-<number>"`, `startStage: "review"` (or `"gate"`, by the rule of item 5), `title`, `pr`, `prUrl`, `branch` (its `headRefName`), `priorRounds`
  (counted as in item 5) and no `brief`:
  its review judges it against its own description and the issue or ticket it links.
- Its worktree comes from `git worktree list`, or is created as in item 5. When that worktree is this session's working
  directory, commit its uncommitted changes as a conventional commit and push its unpushed commits, so the review sees
  the whole work. Uncommitted changes or unpushed commits in any other worktree stop the run: another session may be
  working there.

In any item whose worktree is this session's working directory, set `keepWorktree: true`: the merge stage cannot remove
the folder this session runs in, and archiving the session removes it.

Report one line per REQ (stage it starts at, or why it is skipped) only when something is skipped or stopped. A stop
says the one action that unblocks it and then to run the autopilot again, with the exact command
(`/dev-flow:autopilot <REQs>`).

**Simulation.** With `--simular` (or "simulação", "prévia", "dry run" in the request), run every check of this step
except the GitHub one in item 1. The open pull request lookup of item 5 (`gh pr list`) still runs, since it only reads;
when it fails, say that REQ's starting stage is not proven. Never create a worktree, commit or push in a simulation: put the
path the real run would use in `args` and say it would be created, and say which pending work a real run would commit
and push. Then show the plan instead of dispatching: the parallel limit, the REQs
in run order with their starting stage, which start at once in their own sessions and which wait (for which REQ's
merge, or for a free slot), what was skipped or reordered and why, a table with one row per item and
stage giving the repository, the base branch its PR targets and who runs the stage (Claude tier, or OpenCode with its
model and the wrapper's tier), and the exact `args` of step 2 each child would pass, as a JSON block. Show the plan even when a check stops
the run, with the stops listed first. Then stop: no session started, no Workflow call, no archive. A stop condition is reported the same way as in a real run.

## 2. Start the workflow (child or direct)

Only a child or a direct run starts the workflow; an orchestrator goes to step 4. Read `autopilot.workflow.js` (next to this file) and pass its whole content as `script`. `scriptPath` is refused here:
the Workflow tool takes only a path it returned or a file inside the session's working directory, and this skill's
folder is outside it.

```
Workflow({
  script: "<the whole content of autopilot.workflow.js>",
  args: {
    repoRoot, defaultBranch,
    baseBranch,        // only with --base-branch: the source branch
    merge,             // false with --sem-merge; omitted otherwise
    devFlowRoot: "<two folders up from this skill>",
    requirementsPath,  // needed only when the run has a REQ
    maxImplementAttempts: 3,
    maxReviewRounds: <--max-rounds, default 3, never above 3>,
    stages,            // only with --<stage> flags: { implement: "opencode-go/qwen4-max#xhigh", review: "sonnet/high", ... }
    opencodeTimeoutMinutes, // optional, default 240
    reqs: [{ id, title, brief, breakdown, startStage, pr, prUrl, branch, worktree, keepWorktree, priorRounds, // this session's one item
             targetRepo, targetRepoName, targetBase, targetDefaultBranch, // only for code in another repository
             docsBranch, docsPr, docsWorktree }]                         // its docs branch here, when it exists
  }
})
```

`reqs` holds only this session's item.

Paths are absolute. Then tell the owner, in one or two lines of Brazilian Portuguese, that the run started, which item it
covers, and that `/workflows` shows its progress; end the turn. The Workflow tool wakes this session when the run ends.
To stop a run, the owner stops it from `/workflows`; to change what it does, edit the script, not this session's plan.

## 3. Report (child or direct)

When the workflow ends, read its result (`completed`, `awaitingApproval`, `stoppedAt`, `notStarted`) and report in Brazilian Portuguese,
short:

- per merged REQ or pull request: the PR link, the merge commit (for code in another repository: the repository, the
  base branch it merged into, and the docs PR with its merge commit), the review rounds with their counts per light, the final gate runs (`gates`) with what each fix changed and the counts of each gate fix's closure review (`review`), the conflict fixes (`conflicts`: the files and the quick review's counts), the items it parked
  (decisions the owner must take), boxes left unchecked, and any ad-hoc SQL or manual step the REQ hands to the owner;
- per item awaiting approval (`--sem-merge`): the PR link, the head the gate passed (`gatedSha`), the review rounds and
  gate runs as above, the items it parked, and that once the PR is approved and merged, `/dev-flow:close <REQ>` (or
  `/dev-flow:finalize`) moves the REQ to done and cleans up its branch and worktree;
- when it stopped: the REQ and stage, the reason quoted, the open findings when the round cap was hit, the failing checks when the gate stopped it, the one action
  that unblocks it, and how to resume: `/dev-flow:autopilot <the stopped REQ or #PR and the ones not started>`; the
  checks in step 1 pick the open PR up at review, or at the gate when its review loop already ended clean.

**Child.** The report's last line is the status line the orchestrator reads, alone on its line:
`AUTOPILOT: merged REQ-NNN PR #<n>` when the item merged, `AUTOPILOT: awaiting REQ-NNN PR #<n>` when its gate passed
under `--sem-merge`, and `AUTOPILOT: stopped REQ-NNN PR #<n>` when it stopped (`PR none` when it stopped before a pull
request existed; `PR-N` in place of `REQ-NNN` for a pull request with no REQ). A check of step 1 that stops the item
also ends with the stopped line. Then end the turn: never start a session, hand the run off or archive any session,
this one included. The orchestrator archives a merged child with itself and keeps a stopped one open for the owner.

**Worktrees before any archive.** Archiving deletes only a worktree the app created for a session, and keeps it when it
holds uncommitted changes; a worktree made with `git worktree add` (an item's `worktree` or `docsWorktree`) stays on
disk. So before archiving, for every merged item check `git -C <main checkout> worktree list` of its repository and the
disk: remove each of its worktrees still there with `git -C <main checkout> worktree remove <path>`, then
`git -C <main checkout> worktree prune`, and name in the report any folder Windows kept because a session runs in it.
Never remove the worktree of a stopped item or of an item awaiting approval.

**Direct.** When the item merged (never with `--sem-merge`) and the arguments do not say "sem arquivar", remove its
worktrees as above, then archive this session as the last tool call (`mcp__ccd_session_mgmt__archive_session`, `session_id: "self"`, `reason`: the PR merged).
After a stop, never archive.

## 4. Orchestrate (orchestrator)

**Dispatch.** Once step 1 passed, take the ready items in run order and start one child per item until `N` children
work, each with `mcp__ccd_session__start_session`:

- `initiation` `user_asked` (the owner asked for the run), `context` `fresh`, `use_worktree` `true` (the child gets its own
  worktree, so it is never archived along with this session's folder; never `false`, never `fork`), plus `cwd` with the
  repository root when that is not this session's folder;
- `model` `claude-opus-5-5`, `effort` `medium`, `permission_mode` `auto`, `wake_when_done` `true`, so this session is
  continued when the child ends a turn;
- `title` `Autopilot <repository folder name>: <item id>` and `name` `autopilot-<item id in lowercase>`;
- `background`: the run (the whole list in run order, the parallel limit, the flags), that this session is its
  orchestrator, and that the child runs only its item;
- `prompt`, self-contained, since the child knows nothing of this session:

  ```
  Run `/dev-flow:autopilot <item> <the run's flags, without --max-parallel>` in the repository <repoRoot> (its main
  checkout; this session's own worktree is only where you run). This session runs only <item>, for the autopilot
  orchestrator session <this session's id>: do not start or hand off to other sessions, and never archive this session;
  the orchestrator archives it. End your final report with the line `AUTOPILOT: <merged|stopped> <item> PR #<n>`.
  ```

A held item is not dispatched: one whose dependencies have not merged yet, one blocked by a stopped child, and one
waiting for a free slot. Then tell the owner, in Brazilian Portuguese and in a few lines: each child started (item and
session), each held item and why (which REQ's merge it waits for, or the limit of `N` children), and that this session
stays open as the orchestrator, follows the children and archives itself at the end. End the turn: do not wait for the
children or poll them; the app continues this session when a child ends a turn.

**A child ends a turn.** Read the status line at the end of its last report (from the app's note, or with
`mcp__ccd_session_mgmt__list_events` on that session). The run's state (list, limit, flags, children and what each
reported) is in this session's earlier turns; when unsure, `mcp__ccd_session_mgmt__list_sessions` with `linked: true`
lists the children. Do not run step 1 again in this turn: the checks covered the whole list, and the child's merge stage
already moved its REQ to done on the source branch.

- No status line: the child is still running its workflow or waits for something else. Leave it alone (never
  `stop_session` or `send_message` a child that is working) and end the turn in one line.
- `merged`: that REQ is done. Every REQ whose dependencies have all merged becomes ready. Fill each free slot with the
  next ready item in run order, as in Dispatch.
- `awaiting` (`--sem-merge`): its slot is free; fill it.
- `stopped`: the child's REQ stopped and every REQ that depends on it, directly or through another REQ, is blocked:
  never dispatch one. Fill the free slot with the next ready item that does not depend on it. Keep the stopped child's
  session open: the owner acts on it there.

Report in Brazilian Portuguese, in a few lines, naming every item:

- after `merged`: "O REQ-NNN mergeou (PR #n, commit `<sha>`)."; each item dispatched in its place and why it was free
  ("O REQ-MMM, que dependia dele, foi despachado na sessão ..."); each child still running by name ("O REQ-KKK segue
  rodando."); each item still held and why; and "Sigo acompanhando as N sessões em andamento: REQ-MMM e REQ-KKK."
  (every child now working, by its REQ);
- after `stopped`: "O REQ-NNN parou antes do merge: <the reason quoted from its report> (PR #n)."; each item dispatched in
  the free slot; each REQ it blocks ("O REQ-MMM fica bloqueado, porque depende do REQ-NNN."); the action that unblocks
  them (the one the child names, such as resolving its open finding and running `/dev-flow:autopilot REQ-NNN` in its
  session); and, about the child's own session, not this one: "A sessão do REQ-NNN fica aberta, sem arquivar, para você
  agir nela." When the app refuses `start_session` in this turn, propose the child instead
(`initiation` `own_initiative`, the same title, prompt and background), tell the owner to start it from its card and to
tell this session when it ends, and do not archive.

**The end.** When no child is working and no item is left to dispatch:

- Every item merged: report the run in Brazilian Portuguese (per REQ its PR and merge commit, from the children's
  reports), "Não resta nenhum REQ para despachar.", and "Arquivo esta sessão de orquestração, e as sessões filhas
  concluídas são arquivadas junto com ela.". Remove the merged items' worktrees as in "Worktrees before any archive"
  and add to the report what was removed. Archive this session as the last tool call, then write that whole report,
  every line of it, as the final message: it is the one the owner reads, so never shorten it to a line about the
  archive (`mcp__ccd_session_mgmt__archive_session`, `session_id` `"self"`, `reason`: every REQ of
  the run merged). The app archives the finished children with it. With "sem arquivar" in the arguments, skip the
  archive and say so.
- A child stopped (or, with `--sem-merge`, PRs await approval): never archive; the owner would lose the stopped session.
  Report in Brazilian Portuguese what merged, what stopped (the reason and its session), what it blocks and the action
  that unblocks it, and "Esta sessão de orquestração fica aberta, sem arquivar, esperando você resolver o REQ-NNN; a
  sessão parada também fica aberta." When the owner tells this session the stopped REQ merged, or its child later reports
  `merged`, dispatch the REQs it blocked, as above.

## Never

- Force anything: no `--force`, `reset --hard`, `branch -D`, merge with failing checks or conflicts, or deletion of an
  unmerged branch. The close stage follows `dev-flow:close`'s Stop list.
- Deploy, or run SQL against any shared or production database: a REQ that ships an ad-hoc script leaves it to the owner.
- Write personal data from any database into files, commits, PR text or review comments, in this session or in any
  stage. Personal data already in a branch's history stops the chain at the fix stage: removing it rewrites history,
  which only the owner does.
- Cross an Ask First boundary: the brief's Decision Policy parks it, and a parked item an acceptance criterion needs stops
  the chain at the implement stage.
- Edit the workflow's behavior from this session mid-run, or merge a PR the script did not reach the merge stage for.
- Review or merge a pull request whose head is a long-lived base branch (the cutover PR into `main`): the owner merges it.
- Install OpenCode or sign it in: say how, and let the owner do it.
- As the orchestrator: run the workflow itself, hand the run to another session (`hand_off_to_session`), start a child
  without its own worktree, dispatch a REQ before its dependencies merge or after one of them stopped, stop or message a
  working child, or archive itself while a child is working or stopped.
- As a child: start or hand off to another session, run a second item, or archive any session.
