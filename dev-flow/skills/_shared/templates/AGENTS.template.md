# {{Project name}}

{{One or two sentences: what the project is, who uses it, and the business outcome it serves. Product details live in [docs/prd.md](docs/prd.md).}}

## Stack

{{One bullet per language, framework, runtime, data store, hosting platform, and external service, with the version when it matters.}}

## Commands

{{One bullet per command, verified against its source (package.json script, Makefile target, project file): `command` - what it does. Cover install, dev server, build, test (all, and a single file or test), lint, typecheck, format, and database migrations when they exist.}}

## Repository Map

{{One bullet per top-level directory and per file an agent must know: `path/` - responsibility. Say where each kind of new code goes.}}

## Conventions

{{Project rules that tooling does not enforce, one imperative line each, pointing to an exemplar file: architecture patterns, data access, error handling, naming, testing style, branch, commit, and PR format.}}

## Boundaries

### Always

{{Actions agents take without asking, e.g. run the test and lint commands before reporting a change as done.}}
- When the real state of a REQ you are working on changes (you start it, something outside your control blocks it, every acceptance criterion is proven, the owner drops it), move it on the dev-flow board with `board/cli.mjs move` (see the dev-flow `board` skill), from the worktree you work in. It writes the REQ's `**Status**` without committing; commit it with the work.

### Ask First

{{Actions that need the owner's explicit approval first, e.g. adding or upgrading a production dependency, changing the database schema, changing CI/CD or infrastructure, changing a public API or contract, touching authentication or authorization, anything that reaches production.}}

### Never

{{Hard prohibitions, e.g. committing secrets or .env files, editing generated or vendored files, applying migrations or deploying to production, weakening auth, validation, or tests to make a check pass.}}

## Definition of Done

{{The checklist a change passes before it is reported as complete: commands that must succeed, tests to add, and docs to update (requirements checkboxes, glossary terms, ADRs, Gotchas).}}

## Gotchas

{{Non-obvious traps in this codebase, one line each with the file path. Write "None recorded." when there are none.}}

## Docs Map

| Need | Read |
|---|---|
| Product vision, users, goals | [docs/prd.md](docs/prd.md) |
| Feature PRDs | [docs/prds/](docs/prds/) |
| Domain terms and their names in code | [docs/glossary.md](docs/glossary.md) |
| System structure and integrations | [docs/architecture.md](docs/architecture.md) |
| Why things are the way they are | [docs/decisions/](docs/decisions/) |
| Requirements and acceptance criteria | [docs/requirements.md](docs/requirements.md) |
| Technical designs | [docs/plans/](docs/plans/) |
| Task breakdowns | [docs/breakdowns/](docs/breakdowns/) |
| Goal briefs, one per REQ | [docs/goals/](docs/goals/) |
| Runbooks and playbooks | [docs/guides/](docs/guides/) |

## Dev-Flow

- layout: dev-flow/v1
- output-base: docs/
- docs-language: {{en | pt-BR}}
