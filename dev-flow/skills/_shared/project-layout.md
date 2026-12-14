# Project Layout: dev-flow/v1

The authoritative contract for where project knowledge lives and what shape it has. Every dev-flow skill that creates or reads project docs follows it. `skills/_shared/scripts/check_layout.py` enforces it, so any agent working on the project produces the same structure.

## Principles

- **One source of truth for agents.** `AGENTS.md` holds the project's rules for every harness (Codex, Claude Code, others). `CLAUDE.md` only imports it.
- **Fixed paths, fixed sections.** Each artifact has one path and one template. Section headings (`##`) come from the template verbatim and in its order. Do not add, rename, reorder, or drop them. When a section does not apply, write `Not applicable: <reason>.` (`Não se aplica: <motivo>.` in pt-BR) instead of removing it. Use `###` subsections freely inside a section, except under `AGENTS.md` Boundaries, which has exactly Always, Ask First, and Never.
- **Machine-readable parts stay English.** Metadata keys and values (`> Status: Approved`), IDs (including `FR-n`), file names, and `requirements.md` field labels are English in every project. Headings and prose under `docs/` follow `docs-language`, and so does the free-text `Next action` value. Goal briefs under `docs/goals/` are agent-facing and always English.
- **Evidence over assumption.** Facts come from the code, manifests, or the owner's answers. An unknown becomes a question, never a guess.
- **Link, don't copy.** A fact lives in one file; other files link to it.
- **No placeholders survive.** Templates mark what to write with `{{...}}`; a finished file has none.

## Configuration

`AGENTS.md` ends with this block. Skills read it to resolve paths and language.

    ## Dev-Flow

    - layout: dev-flow/v1
    - output-base: docs/
    - docs-language: pt-BR

| Key | Values | Meaning |
|---|---|---|
| `layout` | `dev-flow/v1` | Marks the project as following this contract |
| `output-base` | `docs/` | Base directory `{base}` for every dev-flow artifact; fixed in v1 |
| `docs-language` | `en`, `pt-BR` | Language of headings and prose under `docs/` |

`AGENTS.md` and `CLAUDE.md` are always written in English.

## Tree

    AGENTS.md                              agent rules, commands, boundaries (150 lines max)
    CLAUDE.md                              the single line @AGENTS.md
    <subdir>/AGENTS.md + CLAUDE.md         optional, only where a subtree has different rules
    docs/
      prd.md                               product PRD, one per project
      glossary.md                          domain terms and their names in code
      architecture.md                      system structure
      requirements.md                      REQ-NNN entries (requirements-format.md)
      prds/PRD-NNN-<slug>.md               feature PRDs
      decisions/ADR-NNN-<slug>.md          architecture decision records
      plans/YYYY-MM-DD-<slug>-design.md    technical designs (design-doc-format.md)
      plans/YYYY-MM-DD-<slug>-prototype.html  UI prototypes (ui-ux-design.md)
      breakdowns/REQ-NNN-breakdown.md      task breakdowns
      goals/REQ-NNN.md                     goal briefs, exactly one per REQ (always English)
      guides/<slug>.md                     runbooks, playbooks, how-tos (free-form)
      assets/                              optional: images and diagrams the docs reference

Every directory above except `assets/` always exists; an empty one keeps a `.gitkeep`, deleted when the first file arrives. Nothing else lives at the top of `docs/`.

## Artifacts

| Artifact | Template (under `skills/_shared/`) | Written by | Required |
|---|---|---|---|
| `AGENTS.md` | `templates/AGENTS.template.md` | project-setup | yes |
| `CLAUDE.md` | `templates/CLAUDE.template.md` | project-setup | yes |
| `docs/prd.md` | `templates/<lang>/prd-product.md` | brainstorming (draft), prd (`product`) | warning until written |
| `docs/glossary.md` | `templates/<lang>/glossary.md` | project-setup; brainstorming, prd, and breakdown add terms | yes |
| `docs/architecture.md` | `templates/<lang>/architecture.md` | project-setup; breakdown keeps it current | yes |
| `docs/requirements.md` | `requirements-format.md` | breakdown | yes |
| `docs/prds/PRD-NNN-<slug>.md` | `templates/<lang>/prd-feature.md` | brainstorming (draft), prd | — |
| `docs/decisions/ADR-NNN-<slug>.md` | `templates/<lang>/adr.md` | breakdown, any agent | — |
| `docs/plans/YYYY-MM-DD-<slug>-design.md` | `design-doc-format.md` | breakdown (from a PRD) | — |
| `docs/plans/YYYY-MM-DD-<slug>-prototype.html` | `ui-ux-design.md` | breakdown (flows that touch the UI) | — |
| `docs/breakdowns/REQ-NNN-breakdown.md` | breakdown skill | breakdown | — |
| `docs/goals/REQ-NNN.md` | `templates/en/goal-brief.md` in every project | define-goal | — |

## IDs and Names

- `PRD-NNN`, `REQ-NNN`, `ADR-NNN`: three digits, sequential per type, never reused. Next ID = highest existing + 1.
- `<slug>`: lowercase ASCII kebab-case from the title, accents dropped, at most five words; to shorten, drop articles and prepositions first, then trailing words.
- `S<n>`: a story inside a REQ's breakdown, numbered from 1. A goal brief takes the REQ's ID alone (`docs/goals/REQ-004.md`), because a REQ never has more than one goal.
- The H1 of a PRD, ADR, or goal brief starts with its ID, matching the file name: `docs/prds/PRD-004-online-booking.md` starts with `# PRD-004: <Title>`.

## Metadata

Metadata is a blockquote right under the H1, one `> Key: value` per line.

| Artifact | Keys |
|---|---|
| Product PRD | `Status`, `Current stage`, `Last checkpoint`, `Next action` |
| Feature PRD | the four above, `Priority`, `Product PRD` |
| ADR | `Status`, `Date` |
| Breakdown | `Status`, `Current stage`, `Last checkpoint`, `Next action` |
| Goal brief | `Requirement`, `Depends on`, `Generated` |

`Current stage`, `Last checkpoint`, and `Next action` follow `durable-workflow-state.md`. `Current stage` takes the stage names of the skill that writes the artifact. `Last checkpoint` is ISO-8601 with offset (`2026-10-26T14:05:00-03:00`); `Date` is `YYYY-MM-DD`. When nothing is left to do, `Next action` is `None`. A goal brief's `Requirement` matches its file name, `Depends on` is `None` or the REQs that must be merged first (`REQ-003, REQ-005`), and `Generated` is the timestamp define-goal wrote it.

Link only files that exist; name a planned PRD or ADR in plain text until its file is written.

## Statuses

| Artifact | Values |
|---|---|
| PRD (product and feature) | `Draft` → `In Review` → `Approved` → `Delivered`; `Superseded`; `Rejected` |
| ADR | `Proposed` → `Accepted`; `Deprecated`; `Superseded by ADR-NNN` |
| Breakdown | `Draft` → `Approved`; `Superseded` |
| Priority (feature PRD, REQ) | `High`, `Medium`, `Low` |

A feature PRD becomes `Delivered` when every REQ in its Traceability section is done. A material scope change to an `Approved` PRD sends it back to `In Review` until the owner approves it again. A PRD becomes `Rejected` when the owner drops the idea, in brainstorming or in review; the file stays, with the reason in its Decision Log, so the idea does not come back without new evidence.

A breakdown becomes `Approved` only on the owner's explicit approval, and a material change to an `Approved` breakdown sends it back to `Draft`. define-goal writes goal briefs only from an `Approved` breakdown. A breakdown without `Status` predates this rule: the checker warns, and define-goal treats it as `Draft`.

## Story Units

An `Approved` breakdown ends with a `## Story Units` section, the input of define-goal.

A REQ never has more than one goal. define-goal turns the whole section into a single goal brief, and one goal run executes every story in order and opens one pull request. Size the REQ for that run: when its stories do not fit one run and one reviewable pull request, split the work into more REQs, never into more goals.

The section opens with `**Requires**: None`, or the REQs that must be merged before this one (`REQ-003, REQ-005`). Each story is a `### S<n>: <Title>` subsection, an ordered step of that goal, with these lines:

- **Tasks**: the breakdown tasks it covers.
- **Depends on**: `None`, or the earlier stories of the same REQ it builds on (`S1, S2`).
- **Capabilities**: what the run needs (network, test database, browser, external hosts, credentials, and always pushing a branch and opening a pull request), each verified or confirmed by the owner.
- **Out of scope**: what the goal must not do, including every capability the goal harness lacks.
- **Approved decisions**: each Ask First or architecture question with the owner's answer, in the owner's words.
- **Assumptions**: what the breakdown inferred where the owner's answers leave a detail open; `None` when there are none.

## Traceability

    idea --/brainstorming--> PRD-NNN (Draft, or Rejected) --/prd--> PRD-NNN (Approved)
    docs/prd.md --Capabilities--> PRD-NNN
    PRD-NNN (Approved) --/breakdown PRD-NNN--> plans/...-design.md
                                           +--> ADR-NNN (architecture-significant decisions)
                                           +--> REQ-NNN (Source: PRD-NNN) --> breakdowns/REQ-NNN-breakdown.md
                                                                                 |
                                                                  --/define-goal--> goals/REQ-NNN.md

- The product PRD's Capabilities table links each feature PRD.
- A feature PRD's Traceability section lists its REQs, design doc, and ADRs, written by `/breakdown PRD-NNN`.
- A REQ derived from a PRD carries `**Source**: PRD-NNN (FR-n, ...)`.
- A REQ with a goal brief carries `**Goal brief**:` with a link to it; a REQ has at most one.
- A REQ that touches the UI carries `**UI design**:` with links to its screen spec and prototype (`ui-ux-design.md`).

## When to Write an ADR

Write one when a decision is costly to reverse or would surprise a newcomer: adopting or replacing a dependency or external service, the shape of the data model, an integration contract, the security or privacy posture, a cross-cutting pattern. Record the context, the decision, its consequences, and the rejected alternatives. Link it from the PRD's Traceability section or the design doc.

## Writing Rules for Agent-Facing Files

Long or vague instruction files lower agent adherence. These rules keep `AGENTS.md` effective.

- Keep `AGENTS.md` at 150 lines or fewer. Move detail to `docs/` and reach it through the Docs Map.
- Write each line as an instruction an agent can act on and a reviewer can verify. Drop generic advice such as "write clean code" or "follow best practices".
- Point to an exemplar file instead of describing a pattern: "Data hooks follow `hooks/useClients.ts`."
- Do not restate what linters, formatters, or the type checker enforce; name the command that runs them.
- Write commands exactly as they run, including how to run a single test.
- Record project facts only. The owner's personal working preferences stay in their user-global instruction file.
- Add a nested `AGENTS.md` only where a subtree has different commands or rules (a package in a monorepo, a separate service), with a sibling `CLAUDE.md` containing `@AGENTS.md`.
- Add a Gotcha when an agent or person got something wrong that the code does not make obvious; remove it once the code makes it obvious.

## Validation

    python3 <dev-flow>/skills/_shared/scripts/check_layout.py <project-root>

Use `python` on Windows. Exit code 0 means no errors; warnings are listed but do not fail the check. Run it after writing any layout file and fix every error in the files you touched.

## Adopting an Existing Project

Map each existing file to its targets, say whether the source file is deleted once its content is merged (recommended, so one source of truth remains), present the map to the owner, and act only after approval.

| Existing | Target |
|---|---|
| Context or overview files (`Context.md`, `SPEC.md`, README "about") | `AGENTS.md` (Stack, Commands, Repository Map) and `docs/prd.md` |
| Harness-specific rules (`.cursorrules`, `.github/copilot-instructions.md`, old `CLAUDE.md` content) | `AGENTS.md` sections; `CLAUDE.md` becomes `@AGENTS.md` |
| Architecture notes | `docs/architecture.md` |
| Decision logs and audit notes | One ADR per durable decision; open work goes to the issue tracker or `requirements.md` |
| Runbooks and playbooks | `docs/guides/<slug>.md` |
| `requirements.md`, `plans/`, `breakdowns/` elsewhere | Move under `docs/` |

Move files with `git mv` so history follows them. Never delete content the owner has not approved removing.
