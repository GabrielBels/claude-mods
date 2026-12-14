# Autopilot orchestrator evals

Acceptance suite for the orchestrator model of `dev-flow:autopilot`: the session that receives the REQs becomes the
orchestrator, dispatches one child session per REQ (`start_session`, own worktree) up to `--max-parallel N`
(default 1, a single REQ included), holds a REQ until the REQs it depends on merge, fills a slot when a child reports
`AUTOPILOT: merged|stopped REQ-NNN PR #<n>`, never dispatches the dependents of a stopped child, and archives itself
(and its finished children with it) only when no child is left stopped. The pre-flight stop conditions themselves are
covered by the `dev-flow/evals` ap-* suite.

The dispatch cases (tag `wsl`) run the step-1 git and gh checks for real and need Bash, which only a Linux sandbox
confines, so they run in WSL only; the other cases (tag `windows-e-wsl`) get no shell and run on Windows too. The
session tools are mocked in `mocks/` (`_tools.json` holds the real schemas, taken from a Claude desktop transcript).
The case folders are written by `_fixture/gen_cases.py` (run it with this folder as its argument) from
`_fixture/lib.sh`; edit the generator, not the folders.

To run the whole suite, from the `dev-flow` plugin folder in WSL:

```
claude plugin eval . --eval-dir evals/autopilot-orquestrador --ablation with-without --scaffold --allow-tools Bash --judge-model sonnet
```

To run on Windows, add `--tag windows-e-wsl` and leave out `--allow-tools Bash`.

Criteria changes approved by the owner (2026-12-10): in 06-vaga-parada and 08-fim-com-parado, "the stopped session /
the orchestrator stays open" is its own criterion with weight 1, out of the main rubric (weight 2); results before
this change are not comparable.
