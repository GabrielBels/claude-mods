---
name: bug-triage
description: >-
  Applies the Fix-First policy when handling bugs: classify as
  Trivial or Infinite, then act immediately. Never recommend estimating bugs,
  sizing them for sprint planning, or grooming them into the backlog unless the
  fix requires architectural change. Use whenever a defect, bug, or regression
  is being triaged, discussed, or assigned.
disable-model-invocation: true
version: 1.0.0
---

# bug-triage

## Policy in one sentence

Bugs are **investigated and resolved**, not estimated and planned.

## When to invoke

- A bug, defect, or regression is being reported, triaged, or assigned.
- Someone asks "how long will this take?" about a bug.
- Someone suggests adding a bug to the sprint backlog for estimation or grooming.
- A bug is being sized in story points or time.

## Do NOT invoke when

- The defect requires significant architectural change — in that case it is converted to a **story**, estimated as a story, and planned normally. This is the exception, not the standard workflow.
- The item is clearly a new feature request mislabelled as a bug.

## The two-size model

Every bug receives exactly one classification at triage. No other sizing is needed.

| Class | Meaning | Action |
|-------|---------|--------|
| **Trivial** | Root cause is understood. The developer already knows what is broken and how to fix it. | Fix it now. No grooming, no estimation, no sprint planning. |
| **Infinite** | Root cause is unknown. Investigation is required before a fix can be written. | Timebox the investigation, then fix. Still no upfront estimation. |

In both cases: **investigate and resolve**, not estimate and plan.

## Classification procedure

1. **Read the bug report.** Is the root cause already clear from the description, stack trace, or prior context?
   - Yes → **Trivial**. State this and recommend fixing now.
   - No → **Infinite**. State this and recommend a timebox for investigation.

2. **Set a timebox for Infinite bugs.** Agree on a fixed investigation window (e.g. 2 hours, half a day). At the end of the timebox, the developer either fixes it or escalates with findings — still no estimate.

3. **Check for the architectural exception.** If investigation reveals the fix requires architectural changes beyond the current codebase shape, convert the item to a story and follow normal story workflow (`dev-flow:story-refine`).

## Output

```markdown
## Bug triage: [Bug ID / title]

**Classification**: Trivial / Infinite

**Rationale**: [One sentence — why this classification applies]

**Action**:
- Trivial: Fix now. No planning ceremony needed.
- Infinite: Timebox investigation to [agreed window]. Fix or escalate at end of timebox.

**Architectural exception?**: Yes / No
- If Yes: convert to story, follow story-acceptance-refiner workflow.
```

## Traceability: linking bugs to original work

Bug fix PRs must be traceable back to the Jira ticket automatically — not by relying on the developer to remember.

### Branch naming (the automated link)

Name the branch with the ticket ID so the PR title and traceability are derived, not typed:

```
fix/TICKET-123-short-description
```

When AI or tooling creates the branch from a Jira ticket, it must use this pattern. The ticket ID in the branch name is the canonical link — PR title, commit messages, and PR body are generated from it.

### PR title format

```
fix(TICKET-123): <Jira issue summary> — <what was broken>
```

The Jira issue summary is copied verbatim from the ticket, not paraphrased. Examples:

- `fix(PROJ-456): Report form — null pointer on empty attachment list`
- `fix(ACC-789): Dashboard Load — chart init crash on missing data`

### PR body (required fields)

```markdown
**Ticket**: [TICKET-123](https://example.atlassian.net/browse/TICKET-123)
**Bug type**: <category — see AI bug categorisation below>
**AI-assisted**: Yes / No / Partial
**Root cause**: <one sentence>
```

The ticket URL makes the link clickable from the PR and from GitHub search. AI must populate all four fields when creating or drafting a PR for a bug fix.

## AI bug categorisation

Every bug fixed with AI assistance must be tagged with a bug type. This builds a dataset over time showing where AI is effective and where it needs human support.

### Bug type taxonomy

| Type | Description | AI effectiveness signal |
|------|-------------|------------------------|
| `null-guard` | Missing null/undefined check causing crash | High — pattern is mechanical |
| `off-by-one` | Index, boundary, or range error | High — AI spots these in context |
| `state-sync` | UI or data out of sync with underlying state | Medium — depends on framework depth |
| `api-contract` | Mismatch between caller and API shape/schema | Medium — AI needs both sides in context |
| `race-condition` | Timing or ordering dependency between async ops | Low — hard to reproduce; AI may miss root cause |
| `data-validation` | Missing or incorrect input validation | High — rule-based, AI handles well |
| `regression` | Previously working behaviour broken by a recent change | Medium — requires history context |
| `config` | Wrong environment variable, flag, or setting | High — mechanical once located |
| `logic` | Incorrect business rule or algorithm | Low–Medium — depends on domain complexity |
| `ui-rendering` | Visual layout or rendering error | Medium — depends on component isolation |
| `other` | Does not fit above categories | Tag and note the actual pattern |

### How to use this at triage

When classifying a bug, also assign a bug type from the table above. Add it to the PR body `Bug type` field. Over time, patterns in which types AI resolves successfully vs. escalates reveal where to invest in better AI context, tooling, or human review checkpoints.

### Escalation signal

If AI marks a bug as `Infinite` **and** the bug type is `race-condition`, `logic`, or `other` — flag for senior engineer review before the timebox starts. These are the categories where AI investigation is most likely to produce a plausible-but-wrong root cause.

## Database change risk class

Database changes in a bug fix are a special risk class — they affect downstream systems, expand testing scope, and can break integrations in ways a code-only fix cannot.

### Detection at triage

When triaging a bug, check whether the fix will touch any of the following. If yes, classify the bug as **database-impacted** regardless of its Trivial/Infinite status:

- SQL files or raw query changes
- ORM migration files (Django, Hibernate, ActiveRecord, etc.)
- Flyway or Liquibase migration scripts
- Stored procedures, views, functions, or triggers
- Table or schema definitions
- Database configuration files

A database-impacted bug is never purely Trivial — even a one-line migration can break a downstream consumer. Treat it as requiring a senior engineer in the review loop.

### PR flagging

Add a `Database change` field to the PR body for any bug fix PR:

```markdown
**Database change**: Yes — <type: create / alter / drop / schema / config> on <object name(s)>
**Downstream risk**: <affected systems or "unknown — verify before merge">
```

If no database change, omit the field entirely. Absence means no database change — do not write `No`.

Change types:

| Type | Examples |
|------|---------|
| `create` | New table, new migration adding a table or column |
| `alter` | Column rename, type change, index addition |
| `drop` | Removing a table, column, or constraint |
| `schema` | Schema-level change affecting multiple objects |
| `config` | Connection string, pool setting, environment config |

### Escalation rules

Escalate immediately (do not start the fix without senior engineer sign-off) when:

- The change is `alter` or `drop` on a production object
- The affected object is shared across multiple applications or services
- The migration is irreversible (no rollback path)
- The bug type is `race-condition` or `logic` **and** database state is involved

Tag the PR with the `db-change` label and notify the release manager before merge.

## What to never do

- **Never estimate a bug in story points or hours upfront.** By the time you understand it well enough to estimate, you could have fixed it.
- **Never add a bug to the sprint backlog for grooming** unless it is the architectural exception.
- **Never count estimated bug fixes toward velocity.** Bug volume shows up correctly as a velocity drop — that is the signal, not a problem to hide.
- **Never treat a high bug volume as a planning problem.** It is a quality signal. Surface it as such.

## Supporting rationale (for explaining the policy to stakeholders)

- Estimation accuracy on bugs is near zero before root cause analysis — investigation is the work, not a prerequisite to the work.
- ~85% of bugs resolve in under a few hours (McConnell, *Code Complete*). Planning overhead is disproportionate for the vast majority of defects.
- Bugs fixed immediately by the developer who wrote the code cost less — context is still loaded, no rebuilding required.
- Estimating bugs inflates velocity artificially, masking quality problems at the leadership level. Not estimating them keeps velocity as an honest early warning signal.

## Relationship to existing practices

| Practice | How it fits |
|----------|-------------|
| Severity-based SLAs | Critical/High bugs interrupt current sprint work immediately — SLAs set by severity, not estimated effort |
| Sprint buffer | Fixed capacity reserved for bug fixing; if frequently exhausted, that is a quality signal |
| Velocity tracking | High bug volume correctly shows as a velocity drop — no per-bug ceremony needed to surface this |
| Story workflow | Only for bugs requiring architectural change; follow `dev-flow:story-refine` at that point |
