# Release patches: project facts

`sprint-patch` reads these facts from a `## Release patches` section in the project's `AGENTS.md` (or `CLAUDE.md`). Each field is one bullet; a field the project doesn't need can be left out.

| Field | What it holds |
| --- | --- |
| Repository | `owner/repo` for `gh -R`, and why `-R` is needed when the remote uses an SSH host alias |
| Patched environment | The environment that runs the closed-sprint release, and who promotes builds to it |
| Release workflow | The workflow whose run number is the release number, its version format (`1.0.{run}.{attempt}`), when it runs and where it deploys |
| Deployment workflows | One per component, `Component = workflow file`, each with its version format when it differs |
| Concurrency | Whether the workflows use `concurrency: cancel-in-progress` |
| Merges | Squash-only or not, and whether branches are deleted on merge |
| Pull requests | The template path, and any `gh` command that fails in this repository with its replacement |
| Naming | Base branch, fix branch and commit formats; past patch PRs to follow |
| Code rules | What a new fix must follow (language level, formatting, tests) |
| Main branch | When it isn't `main` |

## Example

```markdown
## Release patches
- Repository: acme/shop. Pass `gh -R acme/shop` on every call: the remote uses the SSH alias `github-work`, so `gh` cannot infer the repository.
- Patched environment: demo, which runs the release the last sprint closed on. The engineering manager promotes builds to it.
- Release workflow: `deploy-web.yml`, version `1.0.{run}.{attempt}`. It runs on pushes to main and deploys to dev1.
- Deployment workflows: Web = `deploy-web.yml`; DB = `deploy-database.yml` (`1.1.{run}-{attempt}`); Workers = `deploy-workers.yml`.
- Concurrency: every deployment workflow has `cancel-in-progress`.
- Merges: squash-only; branches are deleted on merge.
- Pull requests: fill `.github/pull_request_template.md`. `gh pr edit` fails here; change a body with `gh api -X PATCH repos/acme/shop/pulls/<n> -F body=@file`.
- Naming: base `patch/<version>-base-branch`; fix `patch/<version>-<TICKET>-<kebab-desc>`; commit `<TICKET>: <imperative description>`; see PRs #412/#413.
- Code rules: TypeScript strict mode, Prettier, tests per `.claude/rules/`.
```
