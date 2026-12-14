---
name: brainstorming
version: 2.2.2
description: "Explore and challenge an idea before committing to it: challenge first whether the idea should exist at all (fit with the product's core, real evidence, existing alternatives) in one short round of questions, then understand what the owner wants, compare product-level directions (each with a sketch of the user's journey when the idea touches the UI), and reach a verdict (go, reframe, or drop) recorded in a draft PRD. Use when an idea is still fuzzy or the owner wants it questioned to see whether it stands up. On go it hands the draft to /prd; technical design happens later, in /breakdown PRD-NNN."
disable-model-invocation: true
---

# Brainstorming: Explore and Challenge an Idea

Read `skills/_shared/project-layout.md` and `skills/_shared/durable-workflow-state.md` (in the dev-flow plugin, `../_shared/` from this file) before anything else.

Brainstorming works in the problem space and ends in a verdict, never in a technical design. It settles **whether** first, in one short challenge round, and only then explores **what**, including how the user would experience it when the idea touches the UI.

| Skill | Settles |
|---|---|
| `/brainstorming` | Whether the idea is worth pursuing, and in which framing |
| `/prd` | What to build and why |
| `/breakdown PRD-NNN` | How: design (with the UI and UX design of flows that touch the UI), ADRs, requirements, tasks, and stories |

<HARD-GATE>
Do not propose technical approaches, write code, create REQ entries, or invoke any skill other than `dev-flow:prd` (on go) and `dev-flow:project-setup` (when the layout is missing). When the conversation drifts into how to build it, record the point as a constraint candidate in Open Questions and bring the conversation back to the problem. A journey sketch (`skills/_shared/ui-ux-design.md`, Journey Sketch) is product exploration and belongs here; screen layout, components, and visual detail belong to `/breakdown`.
</HARD-GATE>

A small technical change (a bug, a refactor, a configuration change) needs no brainstorming: point the owner to `/breakdown <description>` or `bug-triage`.

## Step 0: Preconditions

1. `AGENTS.md` at the repository root must have `- layout: dev-flow/v1` in its `## Dev-Flow` block. If it does not, run the `project-setup` skill first (in Claude Code, invoke `dev-flow:project-setup`; elsewhere, follow `../project-setup/SKILL.md`), then come back.
2. Read `docs-language` from that block and write everything in it, from the templates in `templates/<docs-language>/`.

## Step 1: Create the Draft Now

The draft PRD is the durable artifact of the discussion. Create it before the first question.

- When `docs/prd.md` does not exist, the idea is the product itself: draft `docs/prd.md` from `prd-product.md`.
- Otherwise, draft a feature PRD. Look in `docs/prds/` first: resume a `Draft` on the same topic; when an `Approved` PRD already covers it, ask whether this idea changes that PRD and, if so, continue on that file. Else take the next ID and the slug as the contract defines.

Write it from the template with `Status: Draft`, `Current stage: Discovery`, `Last checkpoint`, and `Next action`, keeping the `{{...}}` placeholders of sections not yet written. Checkpoint after every answer, as `durable-workflow-state.md` requires.

## Step 2: Challenge First

Before any question about outcomes, scope, or details, decide whether the idea should exist. An idea that contradicts what the product exists to guarantee must be challenged here, not discovered later.

1. **Read the core.** Take the product's goals, non-goals, and invariants from `docs/prd.md`; when it is missing, from the direction, decision, and design docs the `AGENTS.md` Docs Map points to. An invariant is what the product guarantees in every case, such as "every sale records which product, how much, and when" or "stock matches the movements". Note the file and line for each.
2. **Split need from solution.** Requests, above all from end users, usually arrive as a solution ("add an option to type any price"). Write the underlying need in one sentence ("sell an item at the counter without stopping the sale") apart from the requested solution.
3. **Test the requested solution** against each invariant and non-goal, the existing features that may already cover the need, and the evidence that the problem is real. Steelman it in one line first.
4. **Send one message with the decisive challenges**, at most four (in Claude Code, one `AskUserQuestion` call). Each names the conflict or doubt plainly, cites its evidence, and gives your recommendation. Include only what the evidence leaves open, in this priority:
   - **Core fit**: the invariant or non-goal the solution breaks, and whether the owner accepts that trade-off or wants the need met without breaking it. Always first when it applies.
   - **Reality**: what evidence, not belief, shows the problem exists, and how often.
   - **Alternatives**: an existing feature, a manual process, or a much smaller version that meets the need.
   - **Doing nothing** or the **riskiest assumption**, when it could sink the idea.
5. **Decide.** An answer is satisfactory when it brings evidence or the owner explicitly accepts the trade-off. When every answer is satisfactory, record them in the Decision Log as `Approved` and move on to Step 3: the whether is settled and is not reopened without new evidence. When an answer keeps the need but rejects the solution, reframe around the need and run this step once more for the new framing. When the owner cannot defend the idea, go to the verdict (Step 5) with Drop. Never chain more than one follow-up round.

While a core-fit challenge is open, do not restate the idea or offer options that presuppose the requested solution.

## Step 3: Understand

Now explore the what. Ask one question per message, only about what Step 2, the owner's words, and the project docs leave open. When the answer is bounded, offer choices with your recommendation first; otherwise ask an open question:

- What triggered the idea, and why now.
- Who has the problem, how often, and what they do today.
- What outcome the owner wants, and how they would notice it happened.

Then restate the need (not the requested solution) in one paragraph, with the trade-offs the owner accepted in Step 2, and confirm it. Write each answer into Problem, Users and Scenarios, or the Decision Log right away.

Do not re-ask the challenge questions here. Record the pre-mortem (the most likely reason it fails a year after shipping) and the kill criteria (what evidence would make the owner stop) as your own hypotheses in Open Questions for `/prd` to confirm, instead of asking them one by one.

Be direct throughout. State each weakness plainly with its reasoning, and do not drift into agreement to be agreeable. Never invent evidence: label beliefs as beliefs.

## Step 4: Explore Directions

Propose 2-3 product-level directions (a different target user, a smaller scope, a different outcome), not technical approaches. At least one meets the need without breaking any invariant. When the idea touches the UI (`skills/_shared/ui-ux-design.md`, When a Flow Touches the UI), give every direction that changes what a user sees its journey sketch, in the reply itself and in the shape that file defines (numbered steps per user, each saying where the user is and what they see, with each state under its step), so the owner compares how each one plays out for the user. Lead with your recommendation and its trade-offs. The owner picks one or reframes the idea.

## Step 5: Verdict

State the verdict and its reasoning in two or three sentences, and get the owner's agreement:

- **Go**: fill Problem, Users and Scenarios (Target Users for the product PRD), Goals and Success Metrics (as hypotheses, each with how it will be measured), Non-Goals (the cuts made in Step 4), User Experience in a feature PRD (the chosen direction's journey sketch, when the idea touches the UI), and Open Questions. Record the verdict in the Decision Log, set `Next action: Run /prd PRD-NNN` (or `Run /prd product`), then invoke `dev-flow:prd` with that argument. The prd skill treats everything settled here as settled.
- **Reframe**: record the old framing as `Superseded` in the Decision Log and return to Step 2 with the new one.
- **Drop**: set `Status: Rejected` and `Next action: None`, record why in the Decision Log, and replace each unfilled section with `Not applicable: idea rejected in discovery (see Decision Log).` (`Não se aplica: ideia descartada na descoberta (ver Registro de Decisões).` in pt-BR). Run the checker (`skills/_shared/scripts/check_layout.py`) and fix every error in the PRD. A rejected idea stays on file so it does not come back without new evidence.

Do not commit; the owner reviews and commits.
