---
name: define-goal
description: "Turn intentions into goals an agent can pursue unattended. REQ mode: for one or more REQ IDs whose breakdowns are Approved, write exactly one goal brief per REQ (never one per story) to docs/goals/ in batch and print the /goal command for each. Ad-hoc mode: shape a fuzzy intention into a concrete, measurable goal and create it with Codex's goal tool or, where that tool is missing (Claude Code), print it as a ready-to-paste /goal command. Goals run in Codex and in Claude Code; the printed commands follow the agent the skill runs in. Use when the user asks for $dev-flow:define-goal, wants goal briefs or /goal commands for approved requirements, asks to create or set a goal, clarify success criteria, or turn a fuzzy intention into a quantitative outcome."
argument-hint: "[REQ-NNN ... | intention]"
---

# Define Goal

## Overview

Shape intent into objectives an agent can pursue honestly. Prefer measurable outcomes, explicit evidence, and bounded scope over activity descriptions. Every objective meets `skills/_shared/goal-quality-bar.md`; read it before writing one.

Choose the mode from the arguments:

- One or more `REQ-NNN` IDs → **REQ mode**.
- Anything else → **ad-hoc mode**.

Goals run in Codex and in Claude Code, each through its own `/goal` command, and a Codex thread or a Claude Code session holds one goal. Codex also has the `get_goal` and `create_goal` tools. Claude Code has no goal tool: only the owner's `/goal <condition>` sets a goal, it replaces any goal active in that session, and after each turn a small model judges the condition from the conversation alone, so the condition names the output that proves it. Both modes end by handing the owner `/goal` commands for the agent this skill runs in, unless ad-hoc mode creates the goal with Codex's tools.

## REQ Mode: Goal Briefs in Batch

Arguments: `REQ-NNN [REQ-NNN ...]`.

A REQ never has more than one goal. Each REQ gets exactly one brief, `{base}/goals/REQ-NNN.md`, and one goal run executes all of its stories in order and opens one pull request. Never write one brief per story, and never split a REQ across several goals; a REQ too big for one run goes back to `dev-flow:breakdown` to be split into more REQs.

**Base branch.** A goal run starts from a base branch that already holds its brief, its breakdown, and every REQ under Depends on. That is the repository's default branch when all of them are merged there (or will be before the run). Otherwise the goal is stacked: its base is the head branch of the open pull request that holds all of them (typically the branch where these docs are committed, or the branch of the pull request of a REQ under Depends on), and the goal's own pull request targets that branch instead of the default branch. When they are spread over more than one unmerged branch, skip the REQ and report which branches must merge first.

1. Resolve `{base}` per `skills/_shared/output-paths.md`. Read `skills/_shared/project-layout.md` (Statuses, Story Units, Metadata) and `skills/_shared/goal-quality-bar.md`.
2. For each REQ, read `{base}/breakdowns/REQ-NNN-breakdown.md` and its entry in `{base}/requirements.md`. Skip the REQ, report why, and continue with the others when:
   - its `**Status**` starts with `Backlog`: it is a future idea, not to be implemented now, so it gets no brief and no `/goal` command. Tell the owner to take it out of the Backlog first (`node "<plugin>/board/cli.mjs" move REQ-NNN todo --reason "<why>"`, where `<plugin>` is two folders up from this skill);
   - the breakdown is missing, or its `Status` is not `Approved` (no `Status` counts as `Draft`). Tell the owner to finish and approve it with `dev-flow:breakdown REQ-NNN`;
   - it has no `## Story Units` section or a story lacks one of its lines. Name what is missing. Never invent stories or decisions.
3. For each REQ, write `{base}/goals/REQ-NNN.md` from `skills/_shared/templates/en/goal-brief.md`, in English whatever the project's `docs-language`. When `{base}/goals/` still holds per-story briefs of that REQ (`REQ-NNN-S<n>.md`), replace them with the single brief and delete them.
   - Keep every `##` heading and the fixed text of Phase 0, Decision Policy, Work Order, and Done When verbatim, including the fixed sentence that opens Decision Policy. Replace every `{{...}}` placeholder.
   - **Metadata**: `Requirement` matches the file name, `Depends on` comes from the section's `**Requires**:` line (`None` when the breakdown has none), and `Generated` is the current time (ISO-8601 with offset).
   - **Objective**: one observable outcome for the whole REQ that meets the quality bar. Branch `feat/req-nnn-<slug>` in a new worktree from the base branch. When stacked, the Branch line names the base branch and its pull request number and says to open the pull request against that branch, not the default branch.
   - **Scope / Out of Scope**: every story in execution order (respecting each story's Depends on), with its Tasks and their files; Out of Scope is the union of the stories' Out of scope; when stacked, add that retargeting the pull request to the default branch after the base pull request merges is the owner's step.
   - **Validators**: one line per acceptance criterion of the REQ (from its entry and the tasks), with the exact command that proves it (from AGENTS.md Commands or the task) and its pass condition. The command runs the tests of that criterion by filter, never a whole test lane: the whole lanes belong to the pre-merge gate, which runs once on the frozen diff right before the merge (the Gate stage of `dev-flow:autopilot`). A validator that compares against the base (for example `git diff origin/<base>`) uses the base branch. A criterion with no runnable check gets the most honest binary check available, and the report names it.
   - **Approved Decisions**: the stories' Approved decisions, question and answer, verbatim and without repeats; `None` when there are none. Never add your own reading of an answer here.
   - **Assumptions**: the stories' Assumptions, verbatim and without repeats; `None` when there are none. A breakdown written before this line existed has none.
   - **Phase 0**: one fast command per Capability of any story, including the push and pull-request check, a check that each REQ under Depends on is merged into the base branch, a check that the REQ's `**Status**` in the requirements file on the base branch does not start with `Backlog`, when stacked a check that the base branch still exists (`git ls-remote --exit-code origin refs/heads/<base>`), and the build from AGENTS.md Commands when the project has one. Keep the whole list inside the 5-minute cap, so no full test suite here.
   - **Decision Log** and **Parked** keep their `None yet.` line.
4. Add or replace the `**Goal brief**:` line in each REQ entry, linking its single brief (format in `skills/_shared/requirements-format.md`).
5. In a dev-flow/v1 project, run `skills/_shared/scripts/check_layout.py` and fix every error in the files you wrote.
6. Report to the owner:
   - the briefs written, and each REQ skipped with its reason;
   - the validators that have no runnable check;
   - that the breakdown and each brief must be committed to that brief's base branch before its goal runs, because each run checks for its brief inside its own worktree, and that the session running a stacked goal must start from the base branch;
   - for each stacked goal: merge the base pull request with a merge commit, not squash, or the stacked pull request needs a rebase; after that merge, delete the base branch so GitHub retargets the stacked pull request, or run `gh pr edit <n> --base <default branch>`; and rebase the stacked branch if the base pull request changes in review;
   - one command per REQ, in dependency order, with the REQs that can run at the same time marked, in the form of the agent this skill runs in. Each command goes in its own Codex thread or Claude Code session, since each holds one goal. In Codex:

     ```
     /goal execute docs/goals/REQ-012.md
     /goal execute docs/goals/REQ-013.md   # after REQ-012
     /goal execute docs/goals/REQ-014.md   # parallel with REQ-012
     /goal execute docs/goals/REQ-015.md   # stacked on PR #162: start the session from its branch
     ```

     In Claude Code, each line also states its end, because the evaluator reads only the conversation, and the owner starts each session in auto mode, or its goal turns stop at permission prompts:

     ```
     /goal execute docs/goals/REQ-012.md until every item of its Done When holds, each shown in this session
     /goal execute docs/goals/REQ-013.md until every item of its Done When holds, each shown in this session   # after REQ-012
     ```

   - that, in Claude Code, `/dev-flow:autopilot REQ-NNN [REQ-NNN ...]` runs the unstacked ones in dependency order instead, unattended, through review, the final pre-merge gate and merge;
   - that a goal run opens its pull request without the full pre-merge test gate of AGENTS.md: the autopilot's Gate stage runs it once before the merge, and a pull request merged without the autopilot runs that gate on its final head first.

REQ mode writes only goal briefs and the `**Goal brief**:` line. It never changes the breakdown and never calls `create_goal`.

## Ad-hoc Mode

This mode covers goal definition and goal-tool creation only. Do not create intermediate planning artifacts, durable snapshots, ledgers, decision logs, or resume files in it.

1. Confirm that goal definition is actually needed.
   - Use this mode when the user asks for `$dev-flow:define-goal`, asks to create or set a goal, asks for the goal tool, or wants help turning an intention into a clear objective.
   - If the user only asks for ordinary implementation work, do the work directly instead of forcing goal creation.
   - If the intention is a REQ, or a story of a REQ, that has a goal brief, use that brief instead of writing a new objective; a REQ never gets a second goal.
   - A REQ, or a story of a REQ, whose `**Status**` starts with `Backlog` is not to be implemented now: set no goal for it, from its brief or new, until the owner takes it out of the Backlog.

2. Restate the likely goal in concrete terms.
   A usable goal names:
   - the specific outcome that will be true
   - the main artifact, system, repo, environment, or user-facing behavior involved
   - how completion will be verified
   - what is in scope
   - what is out of scope when ambiguity would matter
   - the stop condition for asking the user instead of grinding

3. Make it quantitative when the domain supports it, following Making It Quantitative and Quantification Heuristics in `skills/_shared/goal-quality-bar.md`.

4. Repair weak goals before setting them.
   - Rewrite vague goals into measurable objectives when local context makes the rewrite safe.
   - Ask one concise clarification question when the missing detail changes the intended outcome or validation.
   - Reject pure activity goals such as "make progress," "keep investigating," "improve things," or "work on X" unless they are sharpened into a verifiable outcome.

5. Check active goal state before creating a goal.
   - When `get_goal` and `create_goal` are not among your tools (Claude Code, or a Codex thread without the goals feature), skip this step and step 6 and follow step 7.
   - Call `get_goal`.
   - If there is no active goal and the objective meets the quality bar, call `create_goal`.
   - If there is an active goal that still matches the user's intent, continue using it instead of creating a duplicate.
   - If there is an active goal that conflicts with the new request, ask whether to finish the current goal, mark it complete if done, or start a separate goal-backed thread.

6. Create the goal only after it passes the quality bar.
   - Use a single concise objective string.
   - Include the verification evidence in the objective itself.
   - Include scope bounds when they constrain the work.
   - Include a token budget only when the user explicitly requested one.
   - Do not call `create_goal` for an ordinary multi-step task unless the user explicitly asked for goal-backed work.

7. Without the goal tools, hand the goal to the owner as a command.
   - This is the expected outcome in Claude Code, not a failure: do not report missing tools, look for them, or tell the owner the goal could not be created.
   - Print the objective that passed the quality bar as one line, ready to paste:

     ```
     /goal <objective>
     ```

   - In Claude Code, tell the owner to send it as a message in this session, where it replaces any active goal, or in a new session; in auto mode its turns run unattended.
   - In a Codex thread without the goals feature, tell the owner to paste it into a new Codex thread, where Codex checks for an active goal before setting it.

### Clarifying Questions

Ask only when a reasonable rewrite would risk pursuing the wrong outcome. Keep the question short and oriented around the missing validator or scope boundary.

Useful question shapes:

- "What metric should define success here: latency, cost, accuracy, or user-visible behavior?"
- "Which environment should I verify against: local, staging, or production?"
- "What is the minimum evidence you want before I mark this goal complete?"

If the user cannot provide a metric, propose the most honest binary validator available and ask for confirmation.
