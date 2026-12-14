# pr-review

Checks a change must pass before it merges. Each skill is one specific gate.

| Skill | Description |
|---|---|
| `/pr-review` | Review a PR or branch against its Jira ticket or GitHub issue, post inline comments graded 🔴 🟡 🟢, run a live OWASP Top 10 pass, and produce the contract compliance report and change impact brief (also before a change exists). Team version: `code-review:pr-review` in ai-tooling-stuff. |

Part of the dev-flow plugin. Claude Code loads it as a plugin (`dev-flow:pr-review`); Codex finds `skills/pr-review/SKILL.md` directly.
