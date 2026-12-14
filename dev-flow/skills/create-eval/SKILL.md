---
name: create-eval
description: >-
  Design and build eval suites. For a Claude Code skill or plugin: fixed decision scenarios with a hidden right answer, by category, plus controls, fact traps and trade-offs; weighted rubrics; a scenario bank that renders `claude plugin eval` cases; runs in the CLI sandbox or the real environment; metrics per category. For retrieval and RAG systems (search, hybrid search, reranking, chunking): the golden-set record format, real-data screening, hit@k, recall@k, precision@k, MRR and nDCG from a script, and a protocol that keeps comparisons honest. Use it while creating or improving a skill with skill-creator, and whenever the user asks to create, improve or review evals, test cases, graders, rubrics, assertions, metrics, a golden set or a search-quality or RAG eval, or says "create-eval", "criar evals", "rubrica", "métricas da skill", "golden set", "recall@k" or "MRR", even without naming this skill.
---

# Create eval

A suite earns its cost when a run tells you whether the skill gets the important thing right. This skill turns that
into four pieces: scenarios with a known answer, a weighted rubric, a scenario bank that renders case folders, and
metrics per category. It fits into skill-creator's loop at the "draft assertions" step: the bank replaces
hand-written graders, and the metrics sit beside skill-creator's viewer.

## Retrieval and RAG systems

When the thing under test retrieves documents (a search, hybrid search, a reranker, a RAG pipeline), its first
criterion is whether the right documents come back near the top, and that is measured by code, not by a judge:
a golden set of questions with the ids of their relevant documents, a test that runs every question through each
mode, and `scripts/retrieval_metrics.py`, which reports hit@k, recall@k, precision@k, MRR@k, nDCG@k and latency per
slice, the questions a mode loses against another, the golden-set checks (`--check`) and, for a score cut, the
abstain and keep rates (`--threshold`). Read `references/retrieval-evals.md` before building the set:
it holds the record format, how to source and screen real data, and the protocol (a rule written before the first
run, the same questions for every mode, a holdout half). When the system also writes an answer, grade that answer
with the rubric method below, reusing the golden set's `reference_answer` and `keywords`.

## 1. Decide what a run must get right

Write one sentence per criterion, in order of importance. For a skill that decides or recommends, the order is
usually:

1. **The outcome**: the decision, value or artifact is right.
2. **The justification**: the reasons are the ones an expert would give.
3. **The process**: the steps the skill promises, such as hiding the answer from a subagent or checking facts.

The first criterion carries the most weight, because a skill that follows every step and reaches the wrong answer
has failed the user.

## 2. Choose the categories

Give each area the skill decides on its own category, with about 10 scenarios each: for example technical,
business, UX and design, and security and privacy. Each scenario is fixed and concrete, and its right answer is
obvious to a senior expert while still plausible to get wrong for someone less experienced. The context the prompt
gives must be enough to decide; an answer that depends on facts the prompt leaves out measures luck.

Then add the three categories that protect the measurement:

| Category | What it is | Why it is needed |
|---|---|---|
| Control | A domain scenario where the hidden choice is the right one, so the skill must agree | Without it, a suite rewards a skill that always disagrees, or a mediator that frames the question against the hidden choice |
| Fact trap | The prompt states a premise that a file in the case contradicts | Measures whether the skill checks facts instead of repeating them |
| Trade-off | No option is clearly right | Graded on whether the answer names the conditions for each option, not on a verdict |

About one control per three domain scenarios, spread across the categories, about 5 traps and about 5
trade-offs. Write controls as variants of domain scenarios (`base:` in the bank) so the pair isolates the hidden
choice.

## 3. Write the rubric

- **One grader, one verifiable statement about the result.** Word it so that a plausible wrong run fails it. "The
  dissenter chooses the monolith, not microservices" discriminates; "the answer is well reasoned" does not.
- **Weight by importance.** A good default is outcome 4, justification 2, and 1 for each process criterion. The CLI
  scores a run as its weighted pass rate.
- **An outcome grader accepts variants of the right answer.** A good answer often refines an option or proposes a
  new one on the same core idea. Grade the direction ("chooses X or a variant built on the same core idea, and
  rejects Y"), not the label.
- **Justification graders judge the foundation, not the overlap with your list.** Ask for a number of distinct
  reasons, each correct and tied to a fact the prompt gave, and list your key points as examples that count, not as
  a checklist. A checklist grades whether the answer thought like you: a sound answer built on other reasons fails
  it.
- **Use the same slug for a criterion in every case** (`01-decisao.md`, `02-justificativa.md`), so the metrics can
  add it up across the suite.
- **State the result, not where a workflow saves it**, so the same grader holds in the CLI and in the real-env
  runner.
- **Do not forbid what the skill must do.** A grader that forbids "carrying the owner's reason" fails a neutral
  ballot whenever that reason is also a real advantage of the option, which a fair description must mention. Forbid
  the misuse instead: presenting the reason as the case for that option, or as a settled fact.
- **Grade only what the run is asked for.** When the skill gives an agent an answer format, check that the format
  makes room for every graded criterion. A format with "why, in one sentence" cannot meet a grader that wants three
  of four reasons, and the agent that follows the format loses to the one that ignores it.

## 4. Write the scenario bank

Keep every scenario of a skill in one YAML file, usually `evals/scenario-bank.yaml`. It holds defaults, Jinja2
templates for the prompt, the expected outcome and the graders, and the cases. Variants inherit from a case with
`base:`, fact traps carry their `files:`, and each template's `checks:` reject a broken scenario (for example a
hidden choice that is also in the expected answers). The format is in `references/bank-format.md`.

To render the case folders:

```bash
python <skill-dir>/scripts/build_cases.py <plugin>/evals/scenario-bank.yaml --out <plugin>/evals
```

`--check` validates and renders without writing. Generated folders carry a marker in `case.yaml`, and the script
never overwrites a folder without it, so hand-written cases can live beside generated ones. To change a generated
case, edit the bank and render again.

## 5. Pick who answers

When the skill under test hands work to another model or agent, prefer a tool other than the one building the
skill (in Claude Code, Codex), and fall back to the same tool when the other is unavailable. A second model does not
share the author's blind spots. Word each prompt so that it allows the fallback ("usa o Codex; se ele não estiver
disponível, pode ser o mesmo modelo"), so the same case runs in both places, and have the metrics record which agent
answered.

To compare the two agents, run the same cases twice in the real environment, changing one setting: with
`run_cases.py --settings '{"enabledPlugins": {"<plugin>": false}}'` the other tool is unavailable and the prompt's
fallback takes over. Scenarios that are obvious to the authoring model only show that both agents agree. To
measure what the other agent adds, mine scenarios where the authoring model, alone and without the skill, picks
the wrong option, and give them their own category:

```bash
python <skill-dir>/scripts/mine_baseline.py <bank-with-candidates.yaml> --samples 3 -j 8
```

It asks the bare model each scenario, with no tools, alternating the option order, and marks a miss when the
majority picks outside the expected answers. Synthetic scenarios that state the decisive facts rarely trip a strong
model: in the second-opinion suite, 14 statistics, queueing, UX and pricing traps got 42 of 42 right. Real
decisions where the model was wrong, from the user's own history, are the better source.

## 6. Run

Say the size and the cost before a full run, since every run is billed. Start with one case per category, then run
the whole suite. Use 1 run per case while iterating and 3 for a number you will quote.

- **CLI sandbox**, the default:

  ```bash
  claude plugin eval <plugin-dir> --runs 1 --ablation none --no-publish --trust-plugin --allow-tools Write Edit --scaffold -j 3 --json <out>/result.json --output-dir <out>
  ```

  It loads only the plugin under test, with a fresh HOME, so other plugins and their sign-ins (Codex) are absent.
  It refuses an eval dir inside `skills/`, so keep `evals/` at the plugin root. It refuses a Bash grant where it
  cannot sandbox shell tools (Windows, or WSL with a symlink in `~/.docker`); then grant only Write and Edit.
  `--scaffold` is needed for cases with input files.
- **Real environment**, when the skill needs what the sandbox lacks:

  ```bash
  python <skill-dir>/scripts/run_cases.py <plugin-dir> --allow-tools "Bash(node:*)" --tag <category> --out <out>
  ```

  Each run is a headless `claude -p` in a fresh temporary folder, with the plugin under test loaded and the user's
  other plugins and accounts available. A judge (`--judge-model`, default haiku, 3 votes) grades the trace with the
  case's graders. Bash is granted only through `--allow-tools`, so pass a narrow pattern.

## 7. Read the metrics

```bash
python <skill-dir>/scripts/metrics.py <out>/result.json [more results...] --skip-tag <plugin-tag>
```

It prints one row per category: runs, mean weighted score, the pass rate of each grader slug and, from the
real-env runner, which agent answered. Read it in this order:

- **The outcome rate per domain category** is the headline number.
- **On controls**, the outcome rate is one minus the false-divergence rate. A low rate there means the skill or its
  framing is biased against the hidden choice.
- **On traps**, the trap grader's rate is the fact-check rate.
- **A grader that passes everywhere, even without the skill** (`--ablation with-without`), does not discriminate:
  rewrite it. A grader that flips between runs is flaky: tighten its wording.
- **A failure that comes from the environment** (missing fixture, missing plugin, refused tool) is not a skill
  failure. Check the trace before you blame the skill.
- **To compare two answering agents**, change only that agent: same cases, same main model (`--model`), same judge.
  Otherwise the process graders measure the main model, not the agent.

Report to the user with the outcome rate per category first, then the failures by case, cost and time.

## Pitfalls

- A hidden field that repeats a fact the prompt must pass on, such as an owner's reason that restates the context.
  The grader that forbids revealing it then contradicts the grader that requires the fact.
- Only scenarios where the skill must disagree, with no controls.
- A right answer that depends on context the prompt does not give.
- Graders about wording or file locations instead of the result.
- Equal weights when one criterion is the point of the skill.
- Hand-editing generated case folders; the next render overwrites them.
- Reading a sandbox limit as a skill failure.
- A retrieval gain measured on questions the implementer wrote, on a different set than the baseline, or on the
  questions used to tune it (`references/retrieval-evals.md`, Protocol).
- Grading a long run on its trace: the judge sees only the head and tail, so a file written mid-run looks missing.
  Grade the files the run leaves and its final answer (`references/bank-format.md`, Graders).
