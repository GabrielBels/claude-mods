---
name: project-setup
description: "Set up, adopt, or resync a project's AI-ready dev-flow/v1 layout: AGENTS.md with the project's stack, exact commands, repository map, conventions, Always/Ask First/Never boundaries, definition of done and gotchas; CLAUDE.md importing it; and the fixed docs/ tree (architecture, glossary, requirements, PRDs, decisions, plans, breakdowns, goal briefs, guides), validated by a checker script. Use when starting a project, adopting dev-flow in an existing repository, when the user asks to create or improve AGENTS.md or CLAUDE.md, project rules, preferences or guidelines for AI agents, or when another dev-flow skill finds no dev-flow/v1 block in AGENTS.md."
---

# Project Setup

Read `skills/_shared/project-layout.md` (in the dev-flow plugin, `../_shared/` from this file) before anything else. It is the contract; this skill is the procedure. Create no path, section, or file name the contract does not define.

## Mode

Detect it; do not ask.

| Mode | Condition | Outcome |
|---|---|---|
| New | No `AGENTS.md`, no `CLAUDE.md`, no `docs/` | Full scaffold |
| Adopt | Code or docs exist, but `AGENTS.md` lacks `- layout: dev-flow/v1` | Migration map, then scaffold |
| Sync | `AGENTS.md` has `- layout: dev-flow/v1` | Re-verify facts, fix drift, validate |

## Step 1: Discover

Gather facts without asking anything. Note the evidence (file path) for each.

- **Stack and commands**: manifests and build files (`package.json` scripts, `*.sln`/`*.csproj`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `Makefile`, `justfile`, `Dockerfile`, `docker-compose*`), CI workflows, lint, format, and typecheck configs, test folders and runners. Take commands only from these sources; never invent one. The ecosystem's standard command for a manifest that is present counts as evidence (`npm ci` with `package-lock.json`, `npm install` without a lockfile, `dotnet restore`, `pip install -e .`).
- **Repository map**: top-level directories and their roles, entry points, where each kind of code lives, generated or vendored folders.
- **Conventions**: recurring patterns in the code and an exemplar file for each; commit style from `git log --oneline -20`; branch and PR conventions from CI or docs.
- **Existing instructions**: `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md`, `Context.md`, `SPEC.md`, README, and everything under `docs/`.
- **Docs language**: the language of the existing docs and README.

For broad repositories, delegate the sweep to an exploration subagent and keep only its conclusions.

## Step 2: Plan the Changes

- **New**: the plan is the full tree from the contract.
- **Adopt**: build the migration map from the contract's "Adopting an Existing Project" table: every existing instruction or doc file, its targets, the action (merge into a section, `git mv`, keep), and whether the source is deleted after the merge. Dates or facts the source leaves incomplete become questions in the same message. Present the map and wait for approval before moving or merging anything.
- **Sync**: list each drift found: commands that no longer exist, new top-level directories, conventions the code stopped following, Gotchas the code has fixed, missing files or directories.

## Step 3: Write the Skeleton

Write before interviewing, so the files hold the state from here on.

1. Create every missing layout directory under `docs/`, with a `.gitkeep` in each empty one.
2. Write `AGENTS.md` from `templates/AGENTS.template.md` and `CLAUDE.md` from `templates/CLAUDE.template.md`. Fill every section that Step 1 proved; leave the `{{...}}` placeholder where the owner still has to answer. Boundaries and Definition of Done keep their placeholders until Step 4, even when Step 1 found part of them, because Step 4 proposes them whole.
3. Write `docs/architecture.md` and `docs/glossary.md` from `templates/<docs-language>/`. Architecture comes from the code: components, data, integrations, deployment. The glossary starts with the domain nouns found in code and docs, each mapped to its name in code.
4. Create `docs/requirements.md` with the heading `# Requirements` when it does not exist.
5. In Adopt mode, apply the approved migration map. In Sync mode, apply the drift fixes.

Follow the contract's "Writing Rules for Agent-Facing Files" in everything you write to `AGENTS.md`.

## Step 4: Interview Only the Gaps

One question per message. When the answer is bounded, offer choices with your recommendation first; otherwise ask an open question. Write each answer into its file before asking the next question. Ask only what Step 1 could not settle, in this order:

1. **Docs language**, when the existing docs do not settle it: `en` or `pt-BR`.
2. **Boundaries**: present a pre-filled Always / Ask First / Never list built from the project and the defaults below, and ask the owner to approve or edit it as a whole.
3. **Definition of Done**: propose it from the verified commands; ask to approve or edit.
4. **Conventions and Gotchas**: ask what agents or new developers get wrong here that the code does not make obvious.
5. **Glossary**: present the extracted terms and definitions in one table; ask for corrections.

Default boundary proposals (keep those that fit the project):

- **Always**: run the test, lint, and typecheck commands before reporting a change as done; follow the exemplar file for the pattern being touched; update requirement checkboxes and docs when behavior changes.
- **Ask First**: add or upgrade a production dependency; change the database schema; change CI/CD or infrastructure; change a public API, contract, or URL; touch authentication, authorization, or billing; delete files outside the task.
- **Never**: commit secrets or `.env` files; edit generated or vendored files; apply migrations or deploy to production; weaken auth, validation, or tests to make a check pass; rewrite shared git history.

## Step 5: Validate

Run the checker from the dev-flow plugin:

    python3 <dev-flow>/skills/_shared/scripts/check_layout.py <project-root>

(`python` on Windows.) Fix every ERROR and run it again until none remain. Report the warnings that are left; on a new project, the expected one is `docs/prd.md: missing`.

## Step 6: Report

List the files created, moved, and changed, the checker result, and the next step: `/prd product` to write the product PRD when `docs/prd.md` is missing; otherwise `/prd <feature>` for the next feature. Do not commit; the owner reviews and commits.

## Rules

- Facts come from evidence or the owner; never fill a section with a plausible guess. When neither settles a fact, write `Unknown: <what is missing and who can find out>.` where the fact belongs.
- Keep `AGENTS.md` within 150 lines. When it grows past that, move detail to `docs/` and link it from the Docs Map.
- Preserve the owner's content. Merge existing instructions instead of overwriting them, and delete nothing without approval.
- Never write secrets, tokens, or credentials into any file. Name environment variables; never copy their values.
- Write `AGENTS.md` and `CLAUDE.md` in English, and everything under `docs/` in the configured docs language.
