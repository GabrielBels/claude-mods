# Change impact

Read this when the change touches something other teams or services consume: a shared library or SDK, a base image, an API gateway, an event or database schema, a CI template, a framework or major dependency bump. Also read it in pre-change mode, before a large change is written, so the author knows what they may break before generating the diff.

Skip it when the change stays inside one service with no shared surface (a private method, internal config, UI copy), or when the repo is a standalone script or tool with no downstream consumers.

## Procedure

1. **Anchor the change:** name the artifact or surface that changes and its boundary.
2. **Upstream and downstream:** who consumes it (services, jobs, mobile, partners, CLI users) and which data stores it touches. Use manifests, lockfiles, import graphs, API catalogs, a service directory or architecture map when the repo has them; grep the surface's name across the repo and the org's other repos you can reach.
3. **Contract delta:** breaking or additive. When you can't tell, **assume breaking** until proven otherwise. For a published contract, run `contract-compliance.md` too.
4. **Operational blast radius:** deploy order, feature flags, rollback, caches, migrations, data written by the new version that the old one must still read.
5. **Verification plan:** contract tests, consumer-driven tests, staging checkpoints, what to watch after the deploy.

Separate **facts** (found in the repo or a registry, with file:line) from **hypotheses**. When the consumer graph is incomplete, say so and name how to complete it (a registry query, a CODEOWNERS search, a question to the owning team). In a PR review, a consumer the change breaks with no migration plan is a 🔴 finding; the brief is the evidence.

## Output

Add this block to the chat report (other skills look for this exact name, so keep it in English). The author must acknowledge it before the change is generated or approved:

```markdown
## Change impact brief

### Change summary
- **Surface**: …
- **Type**: (code / schema / infra / config)
- **Breaking?**: Yes / No / Unknown — evidence: …

### Consumers and dependents
- **Direct**: …
- **Transitive** (if known): …
- **External** (partners, CLI users): …

### Data and migration
- **Stores**: …
- **Backfill / dual-write**: …

### Rollout / rollback
- **Order**: …
- **Kill switch / flag**: …

### Checklist (must be green or explicitly waived)
- [ ] Contract compatibility addressed
- [ ] Consumers notified or versioned
- [ ] Observability updated (metrics/logs/traces)
- [ ] Runbook or ops note updated

### AI acknowledgement
- I have listed consumers I may break: …
- Unknowns that require human confirmation: …
```

Fill the acknowledgement as a commitment, not a disclaimer: specific about what was verified, never "none" without having confirmed it.
