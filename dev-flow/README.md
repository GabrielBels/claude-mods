# Dev-Flow Plugin for Claude Code

Full feature lifecycle plugin — brainstorm ideas into designs, break down requirements into tasks, track progress, and generate user stories. Manages a `requirements.md` file and automatically breaks down requirements into ordered task lists with agent team recommendations.

> **Prerequisites**: Run `/project-setup` once per project. It creates the dev-flow/v1 layout (`skills/_shared/project-layout.md`): `AGENTS.md` with the project's commands, conventions, and Ask-First boundaries, `CLAUDE.md` importing it, and the fixed `docs/` tree. The other skills read `AGENTS.md` to understand the project's conventions and boundaries.

## Why Use This Plugin?

- **Structured Planning**: Convert fuzzy requirements into concrete implementation steps
- **Iterative Refinement**: Reviews requirements for completeness and asks clarifying questions before breakdown
- **Agent-Ready Tasks**: Each task is designed to be implemented by a single agent or agent team
- **Requirements Tracking**: Maintain a central `requirements.md` file for all project requirements
- **Intelligent Analysis**: Automatically explores your codebase to understand patterns and architecture
- **Team Coordination**: Get recommendations for parallel agent teams and multi-phase approaches
- **Context-Aware**: Respects your project's conventions (CLAUDE.md), architecture, and existing patterns
- **Boundary-Aware**: Settles every "Ask First" rule with the owner during the breakdown, so goal runs never stop to ask
- **Unattended Goals**: Turns each approved requirement into exactly one goal brief (never one per story) that a single `/goal` run executes through to an open pull request
- **Quality First**: Prevents wasted effort by catching incomplete requirements early

## Commands

| Command | Description |
|---------|-------------|
| `/project-setup` | Create, adopt, or resync the dev-flow/v1 layout: `AGENTS.md` rules, `CLAUDE.md`, and the `docs/` tree, checked by `skills/_shared/scripts/check_layout.py` |
| `/prd` | Write the product PRD (`/prd product`) or a feature PRD (`/prd <feature>`) with measurable goals and numbered, testable requirements |
| `/brainstorming` | Explore and challenge a fuzzy idea, sketching the user's journey when it touches the UI; ends in a verdict (go, reframe, drop) recorded in a draft PRD, and on go hands it to `/prd` |
| `/breakdown` | From an approved `PRD-NNN`, design it (design doc, ADRs) and split it into REQs; design the UI and UX of every flow that touches the interface (screen spec and HTML prototype); for each requirement, break it into tasks and goal-sized stories, settle every Ask First decision, and end at an explicit approval (`Status: Approved`) |
| `/define-goal` | Write exactly one goal brief per REQ for approved breakdowns (`/define-goal REQ-NNN [REQ-NNN ...]`); a REQ never has more than one goal. Or shape an ad-hoc measurable goal. Goals run in Codex and in Claude Code: both modes print `/goal` commands in the form of the agent the skill runs in, one per Codex thread or Claude Code session |
| `/generate-agent-team` | Build an agent team from a breakdown, as an alternative to goal runs; `/execute-agent-team` runs it. The team roles live in `agents/` |
| `/pr-review` | Review a pull request or the current branch and post inline comments graded 🔴/🟡/🟢, checking the change against its Jira ticket or GitHub issue |
| `/fix-pr-comments` | Validate each review comment on a PR and fix them one at a time |
| `/finalize` | Close a session: check that every worktree and branch it used is committed, pushed and merged and that its REQs show the right status on main, offer to fix what is not, then update main and delete the merged worktrees and branches; runs no tests or builds |
| `/close` | Ship and close a session in one command: commit and push its work, merge its PR (or put its branch on main), move its finished REQs to done, clean up its branches and worktrees, and archive the session; stops without archiving when checks fail, a merge conflicts or review requested changes |
| `/autopilot` | Run approved REQs unattended, once their briefs are on the default branch: the session that receives them becomes the orchestrator and dispatches one child session per REQ, each in its own worktree, up to `--max-parallel N` at once (default 1; also asked in words, e.g. "em paralelo, no máximo 3"), holding a REQ until the REQs it depends on merge and never starting the dependents of a stopped one; each child implements its brief to a PR, reviews it with `/pr-review` in a fresh agent (Opus high on round 1, medium after), fixes, repeats until no finding asks for a change, runs the final gate and merges, resolving a conflict with the default branch with a quick review and the gate again, and ends with `AUTOPILOT: merged\|stopped REQ-NNN PR #<n>`; the orchestrator archives itself and its finished children at the end, never while a child is stopped; also takes an open PR with no REQ (`#N`, or the current branch's PR); `--sem-merge` leaves each PR open for approval and `--base-branch <branch>` reads the briefs from a pushed branch |
| `/progress` | Show the current status of all requirements across planning, assignment, and completion |
| `/board` | Open the dev-flow board: a local web page with the REQs as a Jira-style kanban (columns by status, lanes by PRD epic, drag and drop to move and reorder), read from `main` and every worktree; agents move REQs with `board/cli.mjs move` |
| `story-refine` | Refine a Jira story or ticket into concrete, falsifiable acceptance criteria before coding begins |
| `test-intent` | Write intent-driven test stubs and plans that express business behaviour, not mere coverage |
| `bug-triage` | Apply the Fix-First policy: classify bugs as Trivial or Infinite and act immediately |

## Guard

`hooks/hooks.json` runs `skills/finalize/scripts/guarda.py` before every Bash and PowerShell command of any session with this plugin. It denies the commands that would delete or discard work that exists nowhere else (removing a worktree, deleting a local or remote branch, a forced push, `reset --hard`, `clean -f`, `checkout --`, `restore`, a recursive `rm` or `Remove-Item` of a worktree) while there is a change without a commit, a commit without a push, a commit the default branch does not have or an open PR, drafts included. Other commands pass untouched. It needs `python3`.

## Recommended Order

```
/project-setup  →  /brainstorming  →  /prd  →  /breakdown PRD-NNN  ══ approval ══  /define-goal  →  /goal per REQ  →  PR  →  /pr-review  →  /fix-pr-comments
 (once per         (explore and       (what    (how: design, ADRs,              (briefs in         (own thread
  project)          challenge;         & why)   REQs, tasks, stories)            docs/goals/)       each)
                    optional)
                                                    /progress
                                                    (anytime)
```

`/project-setup` runs once per project (and again to resync after the project changes). `/brainstorming` comes first when the idea is fuzzy or should be questioned; skip it when you already know what you want. `/prd` settles what to build and why; an approved `PRD-NNN` is the input of `/breakdown PRD-NNN`.

`/breakdown` ends at an approval wall: it settles every Ask First decision and environment gap with the owner, groups the tasks into the ordered stories of one goal, and sets `Status: Approved` only on the owner's explicit approval. A REQ never has more than one goal: `/define-goal REQ-NNN [REQ-NNN ...]` then writes one English goal brief per REQ to `docs/goals/` and prints one `/goal execute docs/goals/REQ-NNN.md` per REQ, whose run executes all the stories and opens one pull request. To run them, commit the breakdown and briefs to the default branch, then start each command in its own Codex thread or Claude Code session, respecting the printed order. A goal whose docs or dependency still sit on an open pull request is stacked: its session starts from that pull request's branch, and its own pull request targets that branch until the base merges. Each run checks its environment first (Phase 0), decides reversible questions itself, parks irreversible ones, does one review pass, and opens the pull request for `/pr-review`. After approval, `/generate-agent-team` → `/execute-agent-team` remains an alternative to goal runs.

A small technical change (a bug, a refactor, a configuration change) needs no PRD: run `/breakdown <description>` or `bug-triage` directly.

Use `/progress` at any time to see where things stand.

## Usage

### `/progress` — See project status at a glance

```bash
# Status board for all requirements
/progress

# Detailed view for one requirement
/progress REQ-003
```

Reads `requirements.md`, `.claude/breakdowns/`, and `.claude/team-instructions/` to show each requirement's stage: Raw → Planned → Assigned → In Progress → Blocked → Done. Always surfaces blocked items (pending Ask-First approvals) at the top.

---

### `/breakdown` — Break down a requirement

### With Requirement ID (from requirements.md)

```bash
/breakdown REQ-001
```

Reads the requirement from your `requirements.md` file and breaks it down into tasks.

### With Inline Description

```bash
/breakdown Add user authentication with OAuth
```

Breaks down the requirement and optionally adds it to `requirements.md` first.

### Without Arguments (use context)

```bash
# In conversation:
"I need to implement dark mode for the application"

# Then:
/breakdown
```

Uses the conversation context to understand what to break down.

## What Gets Created

### 1. requirements.md (if it doesn't exist)

A structured requirements document:

```markdown
# Requirements

## [REQ-001] User Authentication

**Description**: Implement OAuth-based user authentication with support for
Google and GitHub providers.

**Priority**: High

**Acceptance Criteria**:
- [ ] Users can sign in with Google
- [ ] Users can sign in with GitHub
- [ ] User sessions persist across browser restarts
- [ ] Logout functionality works correctly
- [ ] Unauthorized users cannot access protected routes

**Context/Notes**:
- Use OAuth 2.0 standard
- Store minimal user data (email, name, profile picture)
- Session tokens should expire after 7 days
```

### 2. [REQ-ID]-breakdown.md

A comprehensive breakdown document in `docs/breakdowns/` (or the configured `output-base`):

```markdown
# Requirement Breakdown: [REQ-001] User Authentication

## Requirement Summary
[Full requirement from requirements.md]

## Architecture Analysis
- Existing authentication patterns found: [findings]
- Recommended approach: [analysis]
- Key files affected: [list]

## Task Breakdown

### Task 1: Install OAuth Dependencies
**Type**: Infrastructure
**Dependencies**: None
[...detailed task information...]

### Task 2: Create Database Schema
**Type**: Backend
**Dependencies**: Task 1
[...detailed task information...]

[...more tasks...]

## Agent Team Recommendations

**Parallel Agent Approach**: 3 teams, 2 phases

**Phase 1 - Foundation** (parallel):
- Team A: Backend (Tasks 1-4)
- Team B: Frontend (Tasks 5-7)

**Phase 2 - Integration** (after Phase 1):
- Team C: Testing & Docs (Tasks 8-10)

## Implementation Notes
[Overall strategy, risks, considerations]
```

## Task Breakdown Structure

Each task includes:

- **Type**: Infrastructure | Backend | Frontend | Testing | Documentation | Deployment
- **Description**: Clear explanation of what needs to be done
- **Dependencies**: Tasks that must complete first
- **Files to Create/Modify**: Specific file paths and what changes are needed
- **Implementation Notes**: Technical decisions, patterns, pitfalls, examples
- **Acceptance Criteria**: Specific success criteria
- **Estimated Complexity**: Low | Medium | High

## Agent Team Recommendations

The plugin analyzes task count and dependencies to recommend:

### Small Requirements (1-5 tasks)
→ **Single Agent** - Sequential implementation

### Medium Requirements (6-15 tasks)
→ **Parallel Teams** - 2-3 agents working simultaneously

### Large Requirements (16+ tasks)
→ **Multi-Phase** - Staged implementation with multiple agent teams per phase

## How It Works

1. **Requirement Discovery**
   - Checks for `requirements.md` in root, `docs/`, or `.claude/`
   - Parses requirement ID or inline description
   - Adds requirement to file if needed

2. **Codebase Analysis**
   - Reads CLAUDE.md for project conventions
   - Explores existing architecture and patterns
   - Identifies similar features
   - Finds affected files and directories
   - Understands testing and deployment patterns

3. **Requirement Completeness Review** ⭐ **Iterative**
   - Checks for gaps in acceptance criteria
   - Identifies missing technical context
   - Flags architectural decisions that need to be made
   - Asks clarifying questions about scope and constraints
   - Updates requirement with additional information before breakdown
   - **Prevents wasted effort on incomplete requirements**

4. **Task Generation**
   - Creates ordered, dependency-aware tasks
   - Covers all aspects: infrastructure, backend, frontend, testing, docs, deployment
   - Includes specific file paths and implementation notes
   - Provides acceptance criteria for each task

5. **Team Recommendations**
   - Analyzes task dependencies
   - Recommends parallel vs sequential approaches
   - Groups tasks by agent teams
   - Suggests multi-phase strategies for large requirements

6. **Output & Next Steps**
   - Saves detailed breakdown to `.claude/breakdowns/`
   - Shows summary in terminal
   - Offers to start implementation or create GitHub issues

## Example Workflows

### Workflow 1: New Requirement from Scratch

```bash
# User describes a requirement
/breakdown Add real-time notifications using WebSockets

# Plugin responds:
# "Should I add this requirement to requirements.md before breaking it down?"
# User: Yes

# Plugin creates REQ-004, adds to requirements.md, breaks it down:
# - 3 infrastructure tasks
# - 4 backend tasks
# - 3 frontend tasks
# - 2 testing tasks
# Total: 12 tasks across 3 parallel agent teams
```

### Workflow 2: Existing Requirement

```bash
# User has requirements.md with REQ-001 already defined
/breakdown REQ-001

# Plugin reads REQ-001, analyzes codebase, generates:
# - Detailed task breakdown
# - Agent team recommendations
# - Saves to docs/breakdowns/REQ-001-breakdown.md
```

### Workflow 3: Context-Based

```bash
# In conversation:
# User: "I need to implement dark mode for the application"
# Claude: "That sounds like a new feature requirement..."

/breakdown

# Plugin infers from context:
# "I understand you want to implement dark mode.
#  Should I add this as a requirement to requirements.md?"
```

### Workflow 4: Iterative Requirement Review

```bash
/breakdown REQ-003

# Plugin reads requirement, analyzes codebase, then:

# "I've analyzed the requirement and codebase. I found some areas
#  where more clarity would help:
#
# Missing Information:
# - No acceptance criteria for how theme preference should persist
# - Unclear if this should support system theme detection
#
# Technical Decisions Needed:
# - Should we use CSS variables or CSS-in-JS for theme switching?
# - Should theme preference sync across devices?
#
# Questions:
# 1. Should the theme toggle be in settings or the navigation bar?
# 2. Do we need to support per-component theme overrides?
#
# Would you like to:
# 1. Add this information to the requirement now
# 2. Proceed with breakdown and note these as assumptions"

# User provides clarifications, plugin updates REQ-003, then proceeds
# with a more accurate breakdown
```

## requirements.md Format

The plugin supports flexible requirement formats but recommends:

```markdown
# Requirements

## [REQ-XXX] Requirement Title

**Description**: What needs to be built

**Priority**: High | Medium | Low

**Acceptance Criteria**:
- [ ] Criterion 1
- [ ] Criterion 2

**Context/Notes**: Additional information

---
```

Key features:
- **Requirement ID**: `[REQ-XXX]`, `[FEAT-XXX]`, `[US-XXX]` (flexible format)
- **Checkboxes**: Track completion of acceptance criteria
- **Separators**: `---` between requirements for clarity

## Configuration

### Custom requirements.md Location

Edit `commands/breakdown.md` and modify Step 1 to check your preferred locations:

```markdown
1. Look for `requirements.md` in the root directory
2. Look for `docs/requirements.md`
3. Look for `.claude/requirements.md`
4. Look for `specifications/requirements.md`  # Add custom location
```

### Custom Breakdown Output Location

Set the output base path in your project's `CLAUDE.md`:

```markdown
## Dev-Flow
output-base: .claude
```

The default is `docs/`. Breakdown files are saved as `{output-base}/breakdowns/{REQ-ID}-breakdown.md`.

### Custom Task Complexity Thresholds

Adjust agent team recommendations in Step 6:

```markdown
### For Small Requirements (1-5 tasks):    # Modify threshold
### For Medium Requirements (6-15 tasks):  # Modify threshold
### For Large Requirements (16+ tasks):    # Modify threshold
```

### Custom Task Categories

Add or remove task categories in Step 5:

```markdown
1. **Infrastructure/Setup Tasks**: ...
2. **Backend Tasks**: ...
3. **Frontend Tasks**: ...
4. **Security Tasks**: ...  # Add custom category
5. **Testing Tasks**: ...
```

## Review and Fixes

```bash
# Review the PR and post inline comments
/pr-review <PR number or URL>

# Address the review comments
/fix-pr-comments <PR number or URL>
```

## Integration with Other Plugins

### With GitHub Integration

After breaking down a requirement:

```bash
# Create GitHub issues for each task
gh issue create --title "Task 1: ..." --body "..." --label "requirement:REQ-001"
gh issue create --title "Task 2: ..." --body "..." --label "requirement:REQ-001"
```

Or let Claude do it:

```bash
/breakdown REQ-001

# After breakdown completes:
# User: "Create GitHub issues for each task"
# Claude creates issues with proper labels and descriptions
```

## Requirements

- Claude Code
- Git repository (recommended)
- A project with CLAUDE.md (recommended for best results)

## Installation

### Option A: Local testing

```bash
claude --plugin-dir ./dev-flow
```

### Option B: Local marketplace

Add to `.claude-plugin/marketplace.json`:

```json
{
  "name": "local-marketplace",
  "owner": { "name": "Your Name" },
  "plugins": [
    {
      "name": "dev-flow",
      "source": "./dev-flow",
      "description": "Full feature lifecycle plugin for Claude Code"
    }
  ]
}
```

Then:
```bash
/plugin marketplace add ./path-to-marketplace
/plugin install dev-flow@local-marketplace
```

### Option C: From a published marketplace

```bash
/plugin install dev-flow@your-marketplace
```

## Tips

- **Start with requirements.md**: Maintain a central requirements file from the beginning
- **Use clear acceptance criteria**: Specific criteria lead to better task breakdowns
- **Include context**: Add notes about technical constraints, dependencies, or risks
- **Review before implementing**: Always review the breakdown and adjust if needed
- **Leverage agent teams**: For large requirements, parallel teams save significant time
- **Update as you learn**: Refine requirements and tasks as you discover new information
- **Link to designs**: Reference mockups, wireframes, or architecture diagrams in requirements
- **Version control**: Commit requirements.md and breakdowns to track evolution

## Troubleshooting

### "Requirement ID not found"
- Check the exact ID format in requirements.md (REQ-001 vs REQ-1)
- Ensure the ID is in the heading: `## [REQ-001] Title`

### "Too many tasks generated"
- The requirement may be too large; consider splitting it
- Review the breakdown and merge similar tasks
- Focus on high-priority tasks first

### "Tasks missing important steps"
- Add more context to the requirement description
- Include technical constraints in Context/Notes
- Review and manually add missing tasks to the breakdown

### "Agent team recommendations don't make sense"
- Check task dependencies - may need reordering
- Consider project-specific constraints (team size, deployment windows)
- Manually adjust the recommendations in the breakdown document

## Directory Structure

```
dev-flow/
├── .claude-plugin/
│   └── plugin.json              # Plugin metadata
├── agents/                      # 12 team roles used by generate/execute-agent-team
├── skills/
│   ├── _shared/
│   │   ├── project-layout.md       # dev-flow/v1 contract: paths, sections, IDs, statuses
│   │   ├── templates/              # AGENTS/CLAUDE templates; en/ and pt-BR/ doc templates; en/goal-brief.md
│   │   ├── scripts/                # check_layout.py validator and its tests
│   │   ├── goal-quality-bar.md     # Bar every goal objective and brief meets
│   │   ├── design-doc-format.md    # Design document structure
│   │   ├── ui-ux-design.md         # Journey sketch, screen spec and HTML prototype for UI flows
│   │   ├── requirements-format.md  # Canonical requirements.md entry format
│   │   └── output-paths.md         # Configurable output path convention
│   ├── project-setup/
│   │   └── SKILL.md             # /project-setup skill (AGENTS.md, CLAUDE.md, docs/ tree)
│   ├── prd/
│   │   └── SKILL.md             # /prd skill (product and feature PRDs)
│   ├── brainstorming/
│   │   └── SKILL.md             # /brainstorming skill (explore and challenge an idea → draft PRD)
│   ├── breakdown/
│   │   └── SKILL.md             # /breakdown skill (tasks, stories, approval wall)
│   ├── define-goal/
│   │   ├── SKILL.md             # /define-goal skill (one goal brief per REQ; ad-hoc goals)
│   │   ├── agents/openai.yaml   # Codex metadata
│   │   └── LICENSE.txt
│   ├── generate-agent-team/     # /generate-agent-team skill, its README and examples/
│   ├── execute-agent-team/      # /execute-agent-team skill
│   ├── pr-review/                # /pr-review skill (PR review), references/ and scripts/
│   ├── fix-pr-comments/         # /fix-pr-comments skill
│   ├── bug-triage/
│   │   └── SKILL.md             # /bug-triage skill (Fix-First policy)
│   ├── story-refine/
│   │   └── SKILL.md             # /story-refine skill (falsifiable acceptance criteria)
│   ├── test-intent/
│   │   └── SKILL.md             # /test-intent skill (intent-driven test stubs)
│   └── progress/
│       └── SKILL.md             # /progress skill
└── README.md                    # This file
```

## Future Enhancements

Potential additions for future versions:

- **Agent definitions** for specialized breakdown strategies
- **Template support** for common requirement patterns (CRUD, auth, etc.)
- **Estimation models** based on historical task completion
- **GitHub issue integration** built-in
- **Progress tracking** commands to mark tasks complete
- **Dependency visualization** for complex requirements
- **Risk analysis** agent for identifying high-risk tasks

## Contributing

This plugin is customizable - edit `skills/breakdown/SKILL.md` to:
- Add domain-specific task categories
- Customize the requirements.md format
- Adjust agent team recommendations
- Add project-specific analysis steps

## License

Same as Claude Code
