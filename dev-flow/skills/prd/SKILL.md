---
name: prd
description: "Write or update a Product Requirements Document in the dev-flow/v1 layout: the product PRD (docs/prd.md) or a feature PRD (docs/prds/PRD-NNN-slug.md), through a short interview that ends with measurable goals, numbered testable functional requirements, explicit non-goals, open questions, and a decision log, validated by the layout checker. Use when the user asks for a PRD, product spec, feature spec, or scope document, or wants to define what to build and why before any design. When the idea is still fuzzy, /brainstorming runs first and hands over a draft; after approval the next step is /breakdown PRD-NNN."
---

# PRD

Read `skills/_shared/project-layout.md` and `skills/_shared/durable-workflow-state.md` (in the dev-flow plugin, `../_shared/` from this file) before anything else.

A PRD settles **what** to build and **why**. Whether the idea is worth pursuing at all belongs to `/brainstorming`, which runs first when the idea is fuzzy and hands over a draft PRD. **How** belongs to `/breakdown PRD-NNN`, which turns the approved PRD into a design, ADRs, REQ entries, and stories.

## Step 0: Preconditions

1. `AGENTS.md` at the repository root must have `- layout: dev-flow/v1` in its `## Dev-Flow` block. If it does not, run the `project-setup` skill first (in Claude Code, invoke `dev-flow:project-setup`; elsewhere, follow `../project-setup/SKILL.md`), then come back.
2. Read `docs-language` from that block. Write the PRD in that language, from the template in `templates/<docs-language>/`.

## Step 1: Resolve the Target

| Argument | Target |
|---|---|
| `product` | `docs/prd.md` from `prd-product.md` |
| `PRD-NNN` | The existing `docs/prds/PRD-NNN-*.md`; resume or update it (a draft from `/brainstorming` resumes after its Discovery stage) |
| Anything else, or nothing | A feature PRD for the topic in the argument or the conversation |

For a feature PRD:

- When `docs/prd.md` does not exist, write the product PRD first (it may be short), then continue.
- Look in `docs/prds/` for a PRD on the same topic. Resume a matching `Draft` or `In Review` one instead of creating a second.
- Otherwise, take the next ID (highest existing + 1, starting at `PRD-001`) and the slug from the title, as the contract defines.

## Step 2: Create the Artifact Now

Before asking anything, write the file from the template: the title in the H1 (after the ID, for a feature PRD), `Status: Draft`, `Current stage: Context`, `Last checkpoint` as the current ISO-8601 time with offset, and `Next action`. Keep the `{{...}}` placeholders of sections not yet written. From here on, the file is the source of truth: checkpoint it after every meaningful step, as `durable-workflow-state.md` requires.

## Step 3: Gather Context

Read `AGENTS.md`, `docs/prd.md`, `docs/glossary.md`, `docs/architecture.md`, related PRDs, and related entries in `docs/requirements.md`. Read code only to describe the current behavior and the evidence for the problem; do not design. Write what you learn into the sections of the Context stage below, then checkpoint.

## Step 4: Interview

Work through the stages in order. The stage name (in English) is the `Current stage` value while the stage is open; each stage fills the sections listed (template names in English; use the headings of the `docs-language` template).

| Stage | Feature PRD sections | Product PRD sections |
|---|---|---|
| Discovery | Written by `/brainstorming`: Problem, Users and Scenarios, Goals and Success Metrics, Non-Goals, User Experience (journey sketch, when the idea touches the UI), Open Questions, Decision Log | The same, with Target Users and without User Experience |
| Context | Problem (evidence), Dependencies and Constraints | Problem (evidence), Constraints and Assumptions |
| Problem | Problem | Problem |
| Users | Users and Scenarios | Target Users |
| Value | — | Value Proposition |
| Goals | Goals and Success Metrics | Goals and Success Metrics |
| Scope | Non-Goals, `Priority` metadata | Non-Goals |
| Capabilities | — | Capabilities |
| Requirements | Functional Requirements | — |
| Quality | Non-Functional Requirements | — |
| Experience | User Experience | — |
| Constraints | — | Constraints and Assumptions |
| Risks | Dependencies and Constraints, Risks and Mitigations | Risks |
| Release | Release Criteria | — |
| Roadmap | — | Roadmap |
| Review | Summary, Open Questions, Traceability | Summary, Open Questions |

Skip the stages marked — for the PRD type at hand. A draft whose Decision Log holds a Go verdict from Discovery: confirm the sections Discovery filled in one message instead of asking them again, then continue from the first stage they leave open. When the owner is unsure what they want, or asks to have the idea challenged, stop and suggest `/brainstorming`; it resumes this draft.

Rules:

- One question per message. When the answer is bounded, offer choices with your recommendation first; otherwise ask an open question.
- When the context already answers a stage, write it as a proposal and ask the owner to confirm or correct it instead of asking open questions.
- After each answer, update the affected section, add a Decision Log entry as `- YYYY-MM-DD: <question> → <answer in domain language> (<Proposed | Approved | Rejected | Superseded>)`, and update the metadata, all before the next question.
- Something the owner cannot answer now goes to Open Questions with an owner and whether it blocks approval. Never write "TBD".
- A new domain term goes into `docs/glossary.md` in the same checkpoint.

## Step 5: Quality Gate

Check every item before asking for approval, and fix what fails.

- [ ] No `{{` is left; a section that does not apply says `Not applicable: <reason>.` (`Não se aplica: <motivo>.`).
- [ ] Each goal has a metric, baseline, target, and measurement method, or states why it cannot be measured. An unknown baseline says how and when it will be measured and has a matching open question.
- [ ] Functional requirements are numbered `FR-1`, `FR-2`, ...; each describes one observable, testable behavior, not an implementation.
- [ ] No requirement leans on vague words ("fast", "easy", "intuitive", "etc.", "and/or") without a measurable criterion.
- [ ] Non-Goals has at least one item.
- [ ] Each non-functional requirement is measurable.
- [ ] Terms match `docs/glossary.md`.
- [ ] Every open question has an owner and says whether it blocks approval.
- [ ] Feature PRD: the product PRD's Capabilities table links it.
- [ ] Technical design appears only where the owner imposed it as a constraint.

## Step 6: Review and Approval

Set `Status: In Review` and `Current stage: Review`. Present a compact summary (goals, functional requirements, non-goals, open questions) and ask for approval. A blocking open question prevents approval.

On approval, set `Status: Approved`, `Current stage: Approved`, and `Next action: Run /breakdown PRD-NNN` (for the product PRD: `Run /brainstorming <first feature>` or `Run /prd <first feature>`), and record the approval in the Decision Log.

When the owner drops the idea instead, set `Status: Rejected` and `Next action: None`, record why in the Decision Log, and replace each unfilled section with `Not applicable: idea rejected (see Decision Log).` (`Não se aplica: ideia descartada (ver Registro de Decisões).` in pt-BR).

Later changes: record each one in the Decision Log. A material scope change to an `Approved` PRD sends it back to `In Review` until the owner approves it again.

## Step 7: Validate and Hand Off

Run the checker from the dev-flow plugin:

    python3 <dev-flow>/skills/_shared/scripts/check_layout.py <project-root>

(`python` on Windows.) Fix every error in the files you touched. Report the PRD path, its status, and the next step, which the owner runs: `/breakdown PRD-NNN`. Do not commit.
