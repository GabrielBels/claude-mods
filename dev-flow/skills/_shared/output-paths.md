# Output Path Convention

All dev-flow skills that read or write files use a configurable base path. This file is the single source of truth for that convention. Projects on the dev-flow/v1 layout (`skills/_shared/project-layout.md`) always use `docs/`.

## How to Resolve the Base Path

1. Check the project's `AGENTS.md` (repo root) for a `## Dev-Flow` section; if it has none, check `CLAUDE.md` (legacy location)
2. If the section contains `output-base: <path>` (optionally as a `- ` list item), use that value as `{base}`
3. If no override is found, default to `docs/`

**Example AGENTS.md block**:
```markdown
## Dev-Flow

- layout: dev-flow/v1
- output-base: docs/
- docs-language: pt-BR
```

## Artifact Paths

| Artifact | Path |
|----------|------|
| Product PRD | `{base}/prd.md` |
| Feature PRDs | `{base}/prds/PRD-NNN-{slug}.md` |
| Glossary | `{base}/glossary.md` |
| Architecture | `{base}/architecture.md` |
| Decision records | `{base}/decisions/ADR-NNN-{slug}.md` |
| Requirements file | `{base}/requirements.md` |
| Design docs | `{base}/plans/YYYY-MM-DD-{topic}-design.md` |
| Breakdown files | `{base}/breakdowns/{REQ-ID}-breakdown.md` |
| Goal briefs | `{base}/goals/{REQ-ID}-S{n}.md` |
| Guides | `{base}/guides/{slug}.md` |

## How Skills Use This

Before writing or locating any artifact:
1. Read `skills/_shared/output-paths.md` (this file) to understand the convention
2. Check the project's `AGENTS.md` (then `CLAUDE.md`) for a `## Dev-Flow` / `output-base:` override
3. Derive the full path using the table above

## Legacy Fallback

Projects that used the plugin before it was renamed may have breakdown files named `requirement-breakdown-{REQ-ID}.md` in `.claude/breakdowns/`. When locating a breakdown file, check the new path first, then fall back:

1. `{base}/breakdowns/{REQ-ID}-breakdown.md` ← check first
2. `.claude/breakdowns/requirement-breakdown-{REQ-ID}.md` ← legacy fallback

Similarly, when globbing all breakdown files for progress reporting, glob both:
- `{base}/breakdowns/*.md`
- `.claude/breakdowns/requirement-breakdown-*.md`
