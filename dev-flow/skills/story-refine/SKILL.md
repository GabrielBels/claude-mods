---
name: story-refine
description: >-
  Refines or translates a Jira story, epic, or ticket into concrete, falsifiable
  acceptance criteria before any code is written or AI-assisted implementation
  begins. Use when starting a story, when requirements are ambiguous, or when
  the user pastes a ticket and asks the agent to "just build it."
disable-model-invocation: true
version: 1.0.0
---

# story-refine

## Goal

Stop AI from building the wrong thing confidently. Convert vague stakeholder
intent into a **precise correctness target** that both humans and AI can verify
before a PR is opened.

## Related skills

- **Next step**: `dev-flow:test-intent` — turn ACs from this brief into
  intent-driven test stubs or plans.
- **Stack / tool specifics**: `bootstrap/.ai/skills/solutions/<stack>/` (when present).

## Domain trigger

**Always invoke before implementation** when the input is a Jira story, epic
description, or natural-language feature request. A ticket title and a few
bullet points is not enough to start coding.

**Do NOT invoke when:**
- The ticket already has a complete, falsifiable AC set and a named Definition of Done — skip straight to `dev-flow:test-intent`.
- The task is a pure chore with no user-visible outcome (dependency bump, linter config, rename refactor).
- You are doing exploratory work to answer a question, not deliver a feature.

## Inputs

- Jira ticket: title, description, acceptance criteria (if any), linked epics
- Any attached designs, Figma links, or API specs referenced in the ticket
- Definition of Done for the team (if known)
- Related tickets or dependencies (blockers, sub-tasks)
- Current system behaviour (what exists today, if the story is a change)

## Procedure

1. **Parse intent** — Identify the stakeholder goal in one sentence. Who benefits
   and what outcome do they need? Strip implementation language.
2. **Expose ambiguities** — List every assumption baked into the ticket that is
   not explicitly resolved. Do not invent answers; surface them as questions.
3. **Define the boundary** — What is explicitly out of scope for this story?
   Name it to prevent scope creep during implementation.
4. **Write acceptance criteria** — Concrete, falsifiable statements in
   Given / When / Then form. Each criterion must be independently verifiable.
5. **Identify invariants** — Rules that must hold regardless of the scenario
   (permissions, data integrity, idempotency, error states).
6. **Flag dependencies** — APIs, services, feature flags, or data that must
   exist before this story can be verified end-to-end.

## Output: acceptance brief

```markdown
## Acceptance brief: [Ticket ID] — [Title]

### Stakeholder intent (one sentence)
…

### Ambiguities — resolve before coding starts
| # | Question | Impact if wrong |
|---|----------|-----------------|
| 1 | … | … |

### Out of scope (this story)
- …

### Acceptance criteria
| ID | Given | When | Then |
|----|-------|------|------|
| AC-1 | … | … | … |
| AC-2 | … | … | … |

### Invariants (must hold in all scenarios)
1. …
2. …

### Edge and failure cases
- …

### Dependencies / blockers
- [ ] …

### Definition of done checklist
- [ ] All AC pass in staging
- [ ] No new console errors or regressions in adjacent flows
- [ ] Linked ticket updated with outcome
- [ ] PR description references AC IDs verified

### AI implementation note
Do not begin generating code until ambiguities above are resolved.
Reference AC IDs in commit messages and PR descriptions.
```

## Quality bar

- Every AC must be **falsifiable** — "works correctly" is not an AC.
- Ambiguities are **questions to a human**, not guesses by the AI.
- If the ticket is an epic, produce one brief per child story, not one for the whole epic.
- If designs or specs are linked but not provided, name them as a dependency — do not invent UI or contract details.
