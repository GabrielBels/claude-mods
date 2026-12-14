---
name: test-intent
description: >-
  Writes tests and test stubs that express business intent—acceptance criteria,
  invariants, and behaviours—not mere coverage. Use in service and feature repos
  when implementing stories, fixing correctness bugs, or defining what "right"
  means before implementation or AI-assisted coding.
disable-model-invocation: true
version: 1.0.0
---

# test-intent

## Goal

Give AI and developers a **correctness target**: if code does not satisfy intent, it fails **before** review.

## Domain trigger

**Prefer this skill when** delivering user-visible behaviour, domain rules, or workflows where "almost right" is costly.

**Do NOT invoke when:**
- Acceptance criteria are still unresolved — run `dev-flow:story-refine` first and resolve ambiguities before writing tests.
- The task is infrastructure, config, or tooling with no domain behaviour to verify.
- You are writing characterisation tests for untouched legacy code — flag the missing coverage as technical debt instead.

## Related skills

- **Often precedes this skill**: `dev-flow:story-refine` — produce or
  tighten acceptance criteria from the ticket before writing tests.

## Inputs

- User stories, acceptance criteria, Gherkin (if any), policy tables
- Domain glossaries, regulatory snippets (non-secret), support anecdotes
- Existing failures or incidents (expected vs actual)
- Current public interfaces **as black boxes** (inputs/outputs, not internals)

## Procedure

1. **Name the behaviour** — Short title tied to stakeholder language.
2. **Specify invariants** — Rules that must **always** hold (accounting, ordering, permissions).
3. **Examples** — Minimal concrete scenarios: given / when / then (table or bullets).
4. **Edge cases** — Empty, duplicate, concurrent, slow, partial failure.
5. **Out of scope** — Deliberately excluded cases to avoid gold-plating.
6. **Map to tests** — Describe intended test type (characterization, property-based, contract, e2e) without binding to one framework.

## Output: intent-driven test plan + stubs

```markdown
## Intent-driven tests: [Feature]

### Behaviour under test
- **Goal**: …
- **Primary actors**: …

### Invariants
1. …
2. …

### Scenarios
| ID | Given | When | Then |
|----|-------|------|------|
| S1 | … | … | … |

### Edge / failure cases
- …

### Non-goals
- …

### Stub checklist (implementation-agnostic)
- [ ] S1 — asserts …
- [ ] S2 — asserts …
- [ ] Invariant suite — …

### Notes for implementers / AI
- Prefer **observable outcomes** over implementation hooks.
- If an invariant cannot be tested without refactor, mark **test gap** explicitly.
```

## Quality bar

- Tests must be **falsifiable** (clear pass/fail).
- Avoid coupling stubs to **private** structure unless unavoidable—prefer public API or user-visible results.
