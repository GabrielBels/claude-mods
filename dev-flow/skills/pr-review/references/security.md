# Security lens (OWASP Top 10, fetched live)

Applies to: every PR that changes code, configuration, infrastructure, CI or dependencies. Skip it only for documentation-only PRs.

The OWASP Top 10 is revised every few years and its categories get renamed, merged and reordered (SSRF had its own slot in 2021 and lives inside Broken Access Control in 2025). So this lens never carries the list itself: fetch the current edition at review time and judge the diff against what OWASP publishes today. The language lenses add the concrete dangerous APIs for each stack ("Security sinks").

## 1. Fetch the current edition

Do this once per review session and reuse it for every PR you review in that session.

```bash
python3 -I <skill>/scripts/fetch_owasp.py <workdir>
```

The script follows `https://top10.owasp.org/` to the edition OWASP serves today and downloads that edition's category texts from the official `OWASP/Top10` repository (if the site is down, it uses the newest edition in the repository). It prints the path of `owasp-<year>/index.md`, the edition and the sources.

1. Read `index.md`: one line per category with its id, exact name (`A01:2025 Broken Access Control`), link and first sentence.
2. Decide which categories the diff touches (section 2) and read only those files (`A01.md`, ...). Each has **Description**, **How to prevent** and **Example attack scenarios**, which are your checklist for that category.
3. If the script can't reach the network, ask for network approval and run it again (Codex sandboxes block network by default). In Claude Code, WebFetch on `https://top10.owasp.org/` and its category pages gives the same content if Python has no network but the web tool has.
4. If nothing reaches OWASP, don't rebuild the list from memory; an outdated list is exactly what this step exists to avoid. Run the core checks in section 3, tag security findings as `security` without an OWASP id, and say in the report: "OWASP não consultado: <motivo>".

Write down the edition and the sources the script printed. They go in the report's "O que foi verificado" section.

## 2. Applicability: map the diff to categories

Read the categories' names and descriptions from the fetched edition, then map each surface the diff touches to whichever categories cover it. Typical surfaces:

- new or changed endpoints, controller actions, handlers, message consumers, scheduled jobs
- queries, commands, templates or paths built from input
- authentication, session, token, password or account-recovery code
- tenant, company, site or role scoping of data
- cryptography, hashing, secrets, certificates, cookies
- configuration, security headers, CORS, infrastructure-as-code, Dockerfiles
- dependencies, lockfiles, CI workflows, build scripts, downloaded artifacts
- deserialization, file upload or download, outbound HTTP calls to URLs that come from input
- logging and auditing of sensitive operations
- error handling, retries, timeouts, partial failures, fail-open paths

A category is **applicable** when the diff touches its surface, and **not applicable** otherwise. Every applicable category gets a verdict:
- **✅ seguro**: name the control that makes it safe ("query parametrizada em `Repo.cs:42`", "`[Authorize(Policy=...)]` herdado do controller"). Asserting safety without naming the control is not a verdict.
- **🔴/🟡 achado**: a finding with the concrete attack path (who sends what, through which entry point, and what they get). Without an attack path it is not a finding.

## 3. Core checks (always, whatever the edition says)

These are cheap and catch most real incidents in line-of-business apps:

- **Who may call it?** Every new endpoint or action has an authorization check equivalent to its neighbors. Compare with sibling actions in the same controller or module, not with an ideal.
- **Whose data is it?** In multi-tenant code, every query filters by the caller's tenant/company/site, including the "load by id" paths. IDs that come from the request are untrusted.
- **Untrusted input reaching a sink:** SQL, shell, file paths, HTML, URLs fetched server-side, deserializers, regexes, reflection. Trace from the entry point to the sink; stop when you find validation or parameterization that actually covers it.
- **Secrets:** keys, connection strings, tokens or passwords in code, config, test fixtures, logs or error messages.
- **Failing open:** a `catch` that skips a permission check, returns success, or leaves a half-written record that later code trusts.
- **Supply chain:** new or bumped dependencies, unpinned versions, CI steps that run third-party code with secrets in scope. If you cannot check a CVE database from here, say the version needs a manual check rather than claiming it is clean.

## Don't flag

- Theoretical issues with no reachable path in this codebase (provably unreachable code, internal-only code with no untrusted input).
- Controls that exist in another layer: middleware, base controller, global filter, gateway. Find them before flagging their absence.
- Generic hardening wish-lists ("add rate limiting everywhere") that the diff did not make worse.
- The same weakness twice: if a language lens already reported it, add the OWASP id to that finding instead of creating a second one.

## Typical light

- 🔴 Untrusted input reaches a sink without effective protection; a new endpoint or action has no authorization check; cross-tenant read or write; a secret is committed; a failure path grants access or reports success.
- 🟡 A defense-in-depth gap with no exploit path today but an obvious one tomorrow (validation only on the client side, an allowlist that is too broad); a sensitive operation with no audit trail; a new dependency whose version needs a CVE check.
- 🟢 Hardening that the change makes easy (a security header next to the one being added, a tighter type on a parsed value).

## In the report

- Chat: a "Segurança (OWASP Top 10:<edição>)" table with the applicable categories only (category, verdict, one line of evidence), then a single line listing the categories that don't apply.
- PR body: one line, for example `**Security:** OWASP Top 10:2025 — A01 ✅ · A05 🔴 (inline) · others not touched`.
- Inline comments: tag security findings with the id and short name from the fetched edition, for example `· security (OWASP A01:2025 Broken Access Control)`.
