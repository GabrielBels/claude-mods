# Canonical Design Doc Format

This is the authoritative structure for design docs written by the breakdown skill when it starts from a PRD (`/breakdown PRD-NNN`). Save to `{base}/plans/YYYY-MM-DD-{topic}-design.md`. Scale each section to its complexity — a few sentences for simple topics, up to 200–300 words for nuanced ones. Omit sections that genuinely don't apply.

## Format

```markdown
# {Topic} Design

> Design date: YYYY-MM-DD

## Overview

2–4 sentence summary of what is being built and why.

## {Section: Architecture | Components | Data Flow | etc.}

Scale to complexity. Cross-reference existing patterns where relevant.

## User Interface and Experience

The screen spec of each flow that touches the UI (`ui-ux-design.md`), or a link to it where the project's design system keeps screen specs, and a link to each flow's prototype.

## Error Handling

How failures are detected, surfaced, and recovered. Omit if there are no meaningful error paths.

## Testing

What needs to be tested and at what level (unit, integration, e2e). Omit if covered by project-wide conventions with no exceptions.

## Acceptance Criteria

- [ ] Specific, observable criterion
- [ ] Specific, observable criterion

(These flow directly into requirements.md — make them testable.)

## Boundaries

{List any "Ask First" rules from CLAUDE.md this design touches, or "None"}
```

## Guidance

- **Overview is mandatory** — even the simplest design needs a 1–2 sentence statement of intent.
- **Acceptance Criteria is mandatory** — these feed directly into the requirements.md entry.
- **Boundaries is mandatory** — explicitly state "None" if no boundaries are touched.
- **User Interface and Experience is mandatory when the design touches the UI** (`ui-ux-design.md`, When a Flow Touches the UI); omit it otherwise.
- **All other sections are optional** — only include them if there is something non-obvious to say.
- **No placeholders** — every section present must have real content. Remove the heading rather than writing "N/A" or leaving it empty.
