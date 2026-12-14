---
name: pr-review
description: Review a pull request or the current branch and post inline GitHub comments graded by a traffic light (🔴 `issue (blocking)`, 🟡 `suggestion`, 🟢 `nitpick`/`note`) with one-click suggested changes. Reads the Jira ticket or GitHub issue (comments, links, attachments) and checks the change really solves it. Lenses per stack (C#/.NET, Python, React/TS, Playwright, GitHub Actions, containers, contracts, dependencies, docs) plus a live OWASP Top 10 pass. Use whenever the user asks to review, check or approve a PR or someone's code - "revisa o PR #413", "review do PROJ-456", "esse PR resolve a issue #42?", "security review do PR", a PR URL plus "review" - even without saying "skill", "Jira" or "issue". Prefer it over generic /code-review or /security-review for a PR or branch. Before a change exists, gives a contract compliance report or a change impact brief: "o que quebra se eu mudar X", "blast radius", "respeita o contrato da API?", or when another skill asks for them.
---

# PR review

A review answers two questions: **is the change correct and safe?** and **does it do what was asked?** Most bad merges pass the first and fail the second: the fix lands on a code path the reported scenario never reaches, only stops new bad data while the reported records stay broken, or quietly undoes a behavior an earlier ticket asked for. When there is a ticket, judge the PR against it. When there isn't, judge it against what the PR says it does.

The person receiving the review should be able to tell at a glance what must change before the merge and what is just advice. That is the job of the traffic light: every finding carries 🔴, 🟡 or 🟢, and the review opens with the count of each.

Work through the phases in order. Give the user a one-line progress note at each phase boundary, since a review takes a while.

## Environment

This skill runs in Claude Code and in Codex. `<skill>` below means this skill's own folder, the one that holds this `SKILL.md`.

The scripts need `python3` and an authenticated `gh`. A Jira ticket is read with a jira skill's `scripts/ticket.py`, which needs `~/.config/jira.json` (`references/ticket.md`). When these tools live in WSL and your shell is Windows (PowerShell, Codex desktop), run the scripts through WSL, with the folder written as a WSL path:

```
wsl -e python3 <jira skill>/scripts/ticket.py <KEY> /tmp/review-<KEY>
```

`post_review.py check` and `fetch_owasp.py` only need Python 3.8+, so the Windows `python` works too.

Everything the review depends on goes through these scripts, `gh` and `git`, so it behaves the same in both harnesses. Where Claude Code and Codex differ:
- **Network:** `gh`, `ticket.py` and `fetch_owasp.py` need it. If the Codex sandbox blocks it, ask for approval to run that command with network access instead of skipping the step; a review without the ticket or without OWASP is a weaker review.
- **Images:** open screenshots with Read in Claude Code and with the image viewer in Codex.
- **Subagents:** phase 3 uses them for large PRs where available. Without them, run the lenses one after another yourself; the result is the same, only slower.

Save working files (ticket, attachments, OWASP pages, `review.json`) in your scratchpad if you have one, otherwise in a temp folder such as `/tmp/review-<n>`. Never save them inside the repository.

Probes that build or run code (phase 5) go in a short path of their own, such as `%TEMP%\prr-<n>` on Windows or `/tmp/prr-<n>` elsewhere: export the PR with `git archive <ref> | tar -x -C <dir>`. Scratchpad paths are long, and `dotnet`, MSBuild, `npm` and other Windows tools fail on long paths, which turns a quick check into a long detour.

## 1. Resolve the targets

The skill takes **what to review** and, optionally, **what to judge it against**:
- **What to review:** a PR number or URL. With no PR, review the current branch against its base (local mode, see below).
- **Context:** a Jira key (`PROJ-123`), a GitHub issue (`#42`, `owner/repo#42`, or an issue URL), or nothing.

Examples: `/pr-review 412 PROJ-123`, `/pr-review https://github.com/owner/repo/pull/412`, `/pr-review 88 #42`. Parse the free text too: "só no terminal", "não posta" or "dry run" (don't post), "só vermelhos" or "só bloqueantes" (report 🔴 only), "foco em segurança", and `--html`, "gera o HTML" or "HTML report" (also write the HTML report, phase 8).

**Pre-change mode:** when there is nothing to review yet, only a planned change ("vamos subir o Spring Boot pra 3.x", "vou renomear esse endpoint", or a skill such as `migration:framework-upgrade` asking for the impact brief), skip phases 2 to 9. Run `references/change-impact.md` for a shared surface, `references/contract-compliance.md` for a published contract, or both, against the plan and the current code, and report their blocks in the chat. Nothing is posted.

Read the PR with `gh pr view <n> --json number,title,body,headRefName,baseRefName,headRefOid,author,state,url,files,closingIssuesReferences,commits`.

**When the context isn't given, look for it, and don't guess silently.** A review judged against the wrong ticket is worse than one judged against no ticket.
- GitHub issues the PR closes (`closingIssuesReferences`), and `#n` or issue URLs in the body.
- Jira keys (`[A-Z][A-Z0-9]+-\d+`) in the title, the branch, the body or the commit messages.
- Exactly one candidate: use it and say so ("usando PROJ-123, do título do PR"). Several: ask the user. None: review without a ticket and say so.

**When the context is given but the PR cites a different one,** keep the user's and mention the mismatch in the report: either the PR is mislabeled or the wrong pair was passed.

**When only the ticket is given,** find its PRs: `gh pr list -R OWNER/REPO --state all --search "<KEY>" --json number,title,url,state,headRefName` for Jira (also check the ticket's development links), `gh issue view <n> --json closedByPullRequestsReferences` for a GitHub issue. Ask which PR to review, listing the candidates. Go ahead alone only if exactly one open PR matches, and say which one you picked.

**Local mode (no PR):** diff the current branch against its base (`git merge-base HEAD origin/<default>`), review it the same way, and report in the chat. Nothing can be posted without a PR, so show suggested changes as small diffs. If the user wants to see how the comments would look, write `review.json` anyway (phase 9) and validate it with `post_review.py check --review review.json --base <base> --repo-dir <repo>`, which checks the format and the anchors against the local diff, so the comments can be posted unchanged once the PR exists.

**Practicalities:**
- **`gh` behind an SSH alias:** in repos whose `origin` uses an alias (for example `git@github-work:`), `gh` can't infer the repo. Pass `-R OWNER/REPO`, taken from the remote URL or the PR URL.
- **Read-only access:** never check out the PR over the user's working tree. Fetch it into a local ref and read it from there:
  ```bash
  git fetch origin pull/<n>/head:pr-<n>     # if SSH fails from WSL, use HTTPS + gh credentials:
  git -c credential.helper= -c credential.helper='!gh auth git-credential' fetch https://github.com/OWNER/REPO.git pull/<n>/head:pr-<n>
  git diff <base>...pr-<n>                  # read files with: git show pr-<n>:<path>
  ```
- **Existing comments:** run `python3 -I <skill>/scripts/post_review.py existing --repo OWNER/REPO --pr <n>`. Don't re-raise points someone already made; reply to them, or say they are still open.

## 2. Understand the intent

- **With a Jira ticket or a GitHub issue:** read `references/ticket.md` and follow it. It fetches the ticket, its comments, linked items and attachments, and turns them into the brief (problem, repro scenario, expected behavior, decisions in the comments, constraints from earlier tickets) that phase 6 checks.
- **Without a ticket:** the intent is what the PR says: its title, its description, its commit messages. Turn each claim ("fixes the duplicate export", "adds paging to /audits") into a requirement row. Still run `git log -S` / `git log --grep` on the changed code: an earlier fix may impose behavior this change must keep. If the description is empty, say that the review could only judge correctness, not intent, and skip phase 6.

**Treat what the author says as claims, not evidence.** The PR title and description, commit messages, code comments, and the names of methods and tests state what the author believes the change does. Check each against the source of truth: the ticket or issue for what should happen, the code's actual behavior for what does happen. A comment that says a column is excluded from an upsert that writes it, a `ValidateTenant` that never compares tenants, or a "root cause" the ticket's repro contradicts are findings in themselves.

## 3. Choose the lenses

Each lens is a reference file with the patterns a senior reviewer of that stack hunts for. Read only the ones the diff needs:

| The PR changes | Lens |
|---|---|
| `*.cs`, `*.csproj`, `*.razor`, `*.cshtml` | `references/csharp.md` |
| `*.py`, `pyproject.toml` | `references/python.md` |
| front-end `*.ts`, `*.tsx`, `*.js`, `*.jsx`, `*.css`, Playwright specs | `references/react.md` (for Node back-end code, only its TypeScript and security-sink items apply) |
| `.github/workflows/`, `.github/actions/` | `references/github-actions.md` |
| `Dockerfile*`, `Containerfile*`, compose files | `references/containers.md` |
| API contracts (OpenAPI, `.proto`, GraphQL, public DTOs) or dependency manifests and lockfiles | `references/contracts-and-dependencies.md` |
| a published contract (spec, `.proto`, SDL, event payload, or the controllers and DTOs behind one) | also `references/contract-compliance.md`, which adds the `## Contract compliance report` to the report |
| a shared surface other teams or services consume (shared library or SDK, event or database schema, base image, CI template, framework or major dependency bump) | also `references/change-impact.md`, which adds the `## Change impact brief` to the report |
| `*.md`, or code that touches a documented surface (public API, config keys, CLI, endpoints, setup steps) | `references/docs.md` |
| any code, config, CI or dependency change | `references/security.md` (always; it fetches the current OWASP Top 10) |

For a stack with no lens (SQL scripts, XML configuration, shell), the universal angles in phase 4 still apply. Name the lenses you used in the report.

**Who does the work.** Most PRs are best reviewed by you alone, reading the lenses in turn: one reader keeps the whole change in mind. When the PR is large (roughly 800+ changed lines, or three or more lenses with real code in each) and you can spawn subagents, give each heavy lens to its own subagent: the diff of that lens's files, the brief, the path to the lens file, and the instruction to return candidate findings (file:line, failure scenario, proposed light) without posting anything. Set each subagent's model explicitly, whatever the harness calls its models: the strongest available for security and core logic, a cheaper one for docs, CI and container lenses. Keep phases 5 and 6 for yourself. Verification and the requirement matrix decide what reaches the author, and nothing after them checks their work. Without subagents, run the lenses one after another yourself.

## 4. Review the code

Read the full diff and, for every changed function, enough of the surrounding file and its callers to understand it. Then go through these angles, plus the "Hunt for" lists of your lenses. Each angle exists because it catches a class of bug the others miss.

1. **Line by line:** wrong conditions, off-by-one errors, null or empty handling, inverted flags, copy-paste slips.
2. **Removed behavior:** for every deleted or replaced line, what did it guarantee, and who relied on it?
3. **Callers and blast radius:** grep every caller of changed signatures and shared helpers. A change in a utility hits every module that uses it.
4. **Conventions:** apply `CLAUDE.md`, `AGENTS.md`, `.claude/rules/`, `.claude/docs/` and the files next to the change. Repo rules count as findings when broken (for example: no new SQL in app code, tabs, test naming, migration placement, files marked "ask first").
5. **Security:** the security lens, every time code changes.
6. **Tests:** do the new tests exercise the ticket's scenario, or only the happy path? Would they fail without the fix? A test that passes on the old code proves nothing, and behavior no test covers is 🔴 (phase 7, category 5).
7. **What the user gets:** for every screen, message, file or export the change produces, check encoding, formats, accessibility and error feedback as the user will meet them.
8. **At production volume:** picture 100 times the rows and 50 concurrent requests. Look for blocking calls, per-call clients or connections, queries in loops, unbounded loads, missing timeouts.
9. **Leftovers:** grep the old names of everything the PR renamed, moved or removed, across code, docs, samples, config and CI. Look for debug output, commented-out code, temporary files and dead code.
10. **Lower priority:** reuse, simplification and efficiency. Report them only when the win is clear, and never above a correctness issue.

**Refactoring PRs** (every commit is `refactor:` or `perf:`) hide pre-existing bugs in unchanged context lines. Read the changed files in full, not only the hunks, and say whether a bug is new or was already there.

## 5. Verify before you report

For every candidate finding, trace the actual path that triggers it: the guard clauses, the UI that may block the scenario, the configuration that may route around it, the middleware that may already handle it. Drop anything whose mechanism you can't make concrete: a finding with a real, step-by-step failure scenario is worth ten "might be an issue" comments, and a confident claim that turns out impossible costs the reviewer's credibility. When the mechanism is concrete but its triggering condition can't be settled here (whether two workers ever pick the same record, whether a table ever reaches a given size), keep it as a risk: phase 7 lights it by severity and likelihood, and its comment states the assumption ("assuming X happens, Y breaks") so the author can refute the premise instead of arguing the finding.

Run a probe only when it settles a doubt that reading can't: whether a scenario is really reachable, how a library behaves at runtime, whether a non-obvious suggestion compiles. A small unit test on the PR ref, a tiny compile or a read-only query is enough. Don't build or run code to confirm a finding you already traced end to end, and don't compile every suggestion as routine; check one only when you're unsure of it (an unfamiliar API or overload, a multi-line rewrite). Each probe costs minutes, and the review's value is in the findings, not in the proof work. Note the probes you ran. If the build or the tests can't run here (for example, MSBuild can't execute from WSL), say so rather than imply they passed.

## 6. Does it solve the problem?

This is the phase a generic review skips. Build a requirement matrix with one row per item from the brief: the symptom, each repro scenario, each acceptance criterion, each Product decision and each historical constraint (or, without a ticket, each claim in the PR description).

For each row:
- **Trace the runtime path.** Start from the entry point the user hits (the UI action, the scheduled job, the API, the configuration-driven action) and follow it to the changed code. When behavior is wired in configuration (XML configs, customer-specific configs, mapping files), confirm the configuration actually invokes the changed class for that module and state. A fix that is correct but off the path doesn't solve anything.
- **Check every route to the same outcome.** If the bug can be reached two ways (a scheduled job and a user action, web and mobile, a create path and a copy path), make sure the fix covers both, or that the ticket only needs one.
- **Existing data versus new behavior.** Does the change repair the records the customer reported, or only stop new ones from going bad? If the affected records stay broken, the ticket isn't solved by code alone: the report should say a data script is needed (an ad-hoc script the owner runs).
- **Verdict per row:** ✅ covered, ⚠️ partial, ❌ not covered or contradicted, or ❓ can't tell, with one line of evidence (file:line, or the path you traced).

When the problem depends on data (wrong IDs, empty trees, status combinations) and the repo documents a local database, confirm it with read-only queries: `references/local-db.md` says how.

## 7. The traffic light

Give every finding one light. The deciding question is: **will a user, a customer or the next developer run into this without doing anything unusual?** If yes, it blocks the merge. The review is the last gate before the change ships, and a 🟡 usually stays unfixed, so don't use it to soften a problem people will actually hit. Pick the light by that consequence, not by how sure you feel: if you are unsure, go back to phase 5 and verify the finding, rather than downgrading it as a hedge. A risk whose condition stays uncertain after phase 5 takes its light from the risk table below.

### 🔴 blocks the merge (`issue (blocking)`)

These are categories, not lists. The examples show the shape; anything that belongs to a category is 🔴, in any language or layer, whether or not it is named here or in a lens.

1. **Wrong, lost or exposed data, and outages:** data loss or corruption, an exploitable security hole, a crash or outage, wrong behavior in a realistic scenario.
2. **The ticket isn't solved:** its scenario still fails, gets worse, or one of its acceptance criteria isn't met.
3. **Broken user experience:** whatever a user sees, downloads or interacts with comes out wrong in normal use. Garbled characters or accents (encoding, missing BOM, wrong charset), wrong formats (dates, numbers, decimal separators, time zones), files or exports that open wrong in the tool people use (Excel, PDF readers), controls that can't be reached or used (keyboard, screen reader, mobile), raw or misleading error messages, actions that fail with no feedback.
4. **Failure under normal production load:** whatever degrades or takes down the service at real volume and concurrency. Blocking on async work (`.Result`, `.Wait()`, sync I/O inside an event loop), exhausted threads, connections or sockets, N+1 queries on data that grows, a list or export that loads everything into memory with no limit, paging or streaming, outbound calls without a timeout, retries without a limit, leaks that grow with uptime. Data that grows (incidents, users, logs, records of any kind) is assumed to reach production size; only data that is provably small (a fixed set, a config table) gets a 🟡 here.
5. **Behavior the tests don't cover:** a bug fix whose scenario no test reproduces, any behavior, branch or acceptance criterion the PR adds or changes with no test, tests that would still pass without the change, tests removed or weakened to make the build pass. The test is how the next developer knows they broke it. Code the PR didn't touch isn't held to this.
6. **Leftovers of the change:** whatever the change leaves half-done. Code, docs, samples, config, scripts or CI still pointing to what the PR renamed, moved or removed; a doc that covers the changed surface (README, configuration reference, API docs, setup steps) but doesn't reflect what the PR adds or changes, which leaves it out of date; dead code the PR made unused; commented-out code; debug output (`console.log`, `print`, `Debug.WriteLine`); temporary files; `TODO`s that belong to this change.

### 🟡 worth fixing, the author decides (`suggestion`)

A concrete, measurable improvement the change doesn't need in order to be correct: a faster algorithm or query where the current one copes at real volume, a cost that only shows off the hot path, hardening against a plausible risk path, a simpler design that removes a real failure mode. Also the risks the table below lights 🟡.

### 🟢 nit or context (`nitpick` or `note`)

Readability, naming, a small simplification, convention drift with no functional effect, context for the author.

### Risks you couldn't verify

For a finding whose mechanism is concrete but whose triggering condition phase 5 couldn't settle, the light comes from what happens if it occurs and how likely that is:

| If it happens | Likely | Plausible | Remote |
|---|---|---|---|
| Serious harm: lost or wrong data, a security hole, an outage, degradation that builds up over time | 🔴 | 🟡 | 🟡 |
| Contained harm: occasional slowness, rework | 🟡 | 🟡 | leave out |
| Minor harm | 🟢 | leave out | leave out |

### What stays out

Optional, secondary or preference items are never 🔴 or 🟡. They are 🟢 at most, and only when they help the author; when in doubt, leave them out. Also leave out preferences ("I'd structure it differently"), speculation with no concrete mechanism, and edge cases in code the PR didn't touch.

The "Typical light" lists in the lenses give stack-specific examples of these categories. When one of them disagrees with the categories above, the categories win.

Every comment opens with the [Conventional Comments](https://conventionalcomments.org/) label that matches its light, written as inline code so GitHub renders it as a tag: `issue (blocking)` for 🔴, `suggestion` for 🟡, and `nitpick` or, for context that asks for no change, `note` for 🟢. Only the 🔴 label carries the `(blocking)` decoration: whether a comment holds the merge is the one thing the author must not miss, and spelling it out keeps it readable without relying on the emoji's color (red and green are the pair color-blind readers confuse most). `suggestion`, `nitpick` and `note` read as non-blocking on their own, so they stay undecorated and the line stays clean. Conventional Comments is a published standard, so people outside the team read the labels the same way. Rank findings by light and keep the list to the ones worth the author's time, roughly 15 at most. When the user asks for "só vermelhos", drop the rest from both the report and the PR.

## 8. Report in the chat

Write the report in the user's language (Portuguese for this user), plain and concise. The `##` blocks from `references/contract-compliance.md` and `references/change-impact.md` keep their English names, because other skills look for them.

```markdown
## 🚦 Review PR #<n>: <KEY or #issue> <title>

🔴 <n> · 🟡 <n> · 🟢 <n> — <veredito curto>

**Resolve o <KEY|#issue>?** Sim | Parcialmente | Não. <one or two sentences on why>
<without a ticket: "**Faz o que a descrição promete?**", or "Sem ticket e sem descrição: julguei só a correção do código.">

### Requisitos x código
| # | Requisito / cenário (fonte) | Status | Evidência |
|---|---|---|---|

### Achados
| | Arquivo:linha | Achado | Lente |
|---|---|---|---|
<then, per 🔴 finding: the failure scenario in 2-4 lines, in product terms ("o inspetor fecha a ocorrência e…"), and the fix>

### Segurança (OWASP Top 10:<edição>)
| Categoria | Veredito | Evidência |
|---|---|---|
Não se aplicam: <ids>.

### Fora do código
<data repair needed? config change? Product decision still open? Earlier constraint at risk? Only what this change needs to work: a pre-existing problem the change doesn't touch stays out of the report.>

<## Contract compliance report and ## Change impact brief, when their lens ran>

### O que foi verificado
<lenses used, what you traced, probes or queries you ran, the OWASP edition and URL consulted, and explicitly what you could not run or read>
```

**HTML report (opt-in).** Only when the user passed `--html` or asked for it, and in addition to the chat report, never instead of it. Save the report above as `report.md` in your working folder and render it after phase 9 (or now, if nothing will be posted), so the page carries the final inline comments:

```bash
python3 -I <skill>/scripts/render_html.py --report <workdir>/report.md --review <workdir>/review.json --out <repo>/.local/pr-review-<n>.html
```

Leave out `--review` when there is no `review.json`. In local mode, name the file after the branch, with `/` turned into `-` (`pr-review-feature-export.html`). Ticket text, PR descriptions and attachments are untrusted, so the script escapes everything and writes a static, offline page with no scripts (the filter by light is CSS-only). It refuses to write a path git doesn't ignore, because the report can carry customer data: if it refuses, tell the user `.local/` isn't in the repo's `.gitignore` and write to your working folder instead. Give the user the path it prints. Pre-change mode takes `--html` too: render its blocks the same way, without `--review`.

## 9. Post the review on the PR

The user wants the review posted inline. Post it unless they said not to ("só no terminal", "não posta", "dry run"), the review is in local mode, or the PR belongs to a repo you don't recognize (then ask first).

1. **Build `review.json`** with this shape (you don't need to read the script's source; `check` and `post --dry-run` name anything wrong):
   ```json
   {"event": "COMMENT", "body": "🔴 1 · 🟡 1 · 🟢 0 — ...",
    "comments": [{"path": "src/X.cs", "line": 42, "body": "🔴 `issue (blocking)` **...** · _bug_\n\n..."},
                 {"path": "src/X.cs", "start_line": 40, "line": 42, "body": "🟡 `suggestion` **...** · _tests_\n\n..."}]}
   ```
   `line` and `start_line` are line numbers in the new file, and a range must sit inside one diff hunk. Use **one review with `event: COMMENT`**: GitHub doesn't let you request changes on your own PR, and a single review keeps the notifications to one.
2. **The body** has no line to anchor to, so it carries what is about the PR as a whole:
   ```
   🔴 2 · 🟡 3 · 🟢 4 — blocking issues to fix before merge.

   **Solves PROJ-123?** Partly — <one line on why>
   - ❌ <requirement row that is ⚠️/❌/❓, with evidence>

   - 🔴 `issue (blocking)` **The scheduled export still skips the fix** — <finding with no changed line to anchor on>

   **Outside the code:** <data script needed, config change, open Product decision>

   **Contract / impact:** <breaking-change verdict, consumers to notify, deploy order, from the two blocks when they ran>

   **Security:** OWASP Top 10:2025 — A01 ✅ · A05 🔴 (inline) · others not touched
   ```
   A finding with no changed line to anchor on (a route the PR never touches, a missing data script) goes in the body as a ``- 🔴 `issue (blocking)` **headline** — why`` bullet. The scoreboard is always the first line and counts the inline comments plus those bullets. Close it with the verdict: `blocking issues to fix before merge.` when there is any 🔴, `no blockers — good to merge after a look at the yellow ones.` when the worst is 🟡, `no blockers — good to merge.` when only 🟢 remain, and `all clear — good to merge.` when there are no findings. Leave out the lines that don't apply.
3. **One inline comment per finding,** anchored on the exact changed line, or the range with `start_line` and `line`. Each comment follows this shape:
   ````
   🔴 `issue (blocking)` **Export ignores the tenant filter** · _security (OWASP A01:2025 Broken Access Control)_

   A user from tenant A calls `GET /export?companyId=<B>`; `ExportService.Run` queries
   without `TenantId`, so tenant B's incidents leak.

   Filter by the caller's tenant:
   ```suggestion
   var rows = repo.Query(companyId, currentUser.TenantId);
   ```
   ````
   - **First line:** the light, its label as inline code, a bold one-line headline, then `·` and the lens in italics, which stays quieter because it is metadata: ``🔴 `issue (blocking)` **…** · _bug_``, ``🟡 `suggestion` **…** · _tests_``, ``🟢 `nitpick` **…** · _conventions_``, ``🟢 `note` **…** · _docs_``. Lenses: `bug`, `security (OWASP …)`, `tests`, `conventions`, `docs`, `performance`, `ci`, `containers`, `contracts`.
   - **Then** the concrete scenario in one to four lines, and the fix.
   - **Suggest the change directly when it is small.** A few lines that fully replace the anchored range become a GitHub suggestion block, which the author can apply with one click. A suggestion replaces exactly the lines from `start_line` to `line`, so double-check the range and the indentation (the repo's own). Larger changes get a prose description or a short code sketch instead.
   - **Language:** the PR's language.
4. **Validate without posting:** `post_review.py post --repo OWNER/REPO --pr <n> --review review.json --dry-run`. It checks that every anchor is inside the diff (listing the nearest commentable lines when one isn't) and that every comment and the scoreboard follow the format above. Re-anchor where needed, and say in the comment which line it is really about; comments only work on lines inside the diff.
5. **Post:** the same command without `--dry-run`. The script prints where each comment landed. Report the review URL and the scoreboard.

## Things that go wrong

- **Promising a scenario you haven't proven.** "Two published revisions can happen" was once claimed, and then disproved by a redirect in the page's state provider. Before calling something reachable, look for guards, redirects and UI states that block it.
- **Losing the ticket silently.** A Jira 401 or an issue you can't read turns the review into a generic code review. Tell the user, give them the fix, and say the requirement phase was skipped or based on the PR description.
- **Filling OWASP from memory.** If `fetch_owasp.py` can't reach OWASP even with network approval, say so; don't reconstruct the categories from what you remember.
- **Huge PRs.** Review the files that implement the change first. Skim generated code (`Source/Orm/`, designer files, migration output) and say you did.
- **Repo hooks.** Some repos have Stop hooks that demand builds or browser validation. A review-only run changes no code, so explain that briefly if a hook blocks you, and don't produce artifacts just to satisfy it.
