# REQ-{{NNN}}: {{Requirement title}}

> Requirement: REQ-{{NNN}}
> Depends on: {{None, or the REQs that must be merged first: REQ-003, REQ-005}}
> Generated: {{ISO-8601 timestamp with offset}}

This brief is the only input of one goal run. Execute it from Phase 0 to Done When without asking the owner anything. Every decision the owner had to make is under Approved Decisions. Everything else follows the Decision Policy.

## Objective

{{One sentence: the observable outcome once this requirement is done.}}

- Requirement: [REQ-{{NNN}}](../requirements.md), breakdown: [REQ-{{NNN}}-breakdown](../breakdowns/REQ-{{NNN}}-breakdown.md)
- Branch: {{branch name}}, in a new worktree from {{base branch}}

## Scope

{{Every story of the breakdown, in order, with the tasks it covers and the files or areas they change.}}

## Out of Scope

{{What the goal must not do, including every capability the goal harness lacks (deploy, production hosts, external systems). Write None when nothing is excluded.}}

## Validators

{{One line per acceptance criterion: the criterion, the exact command that proves it (the tests of that criterion, by filter, never a whole lane), and its pass condition.}}

## Approved Decisions

{{Each Ask First or architecture question settled in the breakdown, with the owner's answer in the owner's words. Write None when there were none.}}

## Assumptions

{{The story's Assumptions, verbatim: details the breakdown inferred where the owner's answers left them open. Write None when there are none.}}

## Phase 0

Before changing any file, confirm that this brief exists at the same path in the worktree and that this run can push a branch and open a pull request, then run the checks below. Stop at the first failure, report every failed check with its output, and end the run. Phase 0 takes at most 5 minutes. Past that, stop and report what is still running.

{{One line per check: the command and its expected result (services up, database reachable, credentials valid, clean worktree, build passing).}}

## Decision Policy

Each item under Assumptions counts as a reversible decision: keep it unless the code shows it is wrong, and log any change. For a decision that is not under Approved Decisions:

- **Reversible** (naming, internal structure, test layout, a choice the existing code already makes): follow the repository's existing pattern, add a line to the Decision Log, and continue.
- **Irreversible or Ask First** (a new dependency, a schema or data change, a public contract, anything in the AGENTS.md Ask First tier): do not do it. Add it to Parked, skip only the work that depends on it, and finish everything else.

Never stop the run to ask the owner.

## Work Order

1. Write the tests that express the acceptance criteria and run them to see them fail.
2. Implement the stories in the order listed under Scope, committing after each one, until the Validators pass.
3. Run the build, the linters, and only the tests of the code you changed, selected by filter (the affected test classes), from AGENTS.md Commands. Never run a whole test lane: the full pre-merge gate in AGENTS.md runs once, on the frozen diff, right before the merge.
4. Run one independent review: a single subagent reviews the diff against the acceptance criteria and for bugs.
5. Fix what the review found, then run step 3 again. Do not start a second review.
6. Update the Decision Log and Parked sections of this brief, commit, push the branch, and open a pull request whose description lists both, the tests you ran, and that the full pre-merge gate has not run yet.

## Done When

- Every validator passes.
- The Decision Log and Parked sections are current.
- The pull request is open.

## Decision Log

None yet.

## Parked

None yet.
