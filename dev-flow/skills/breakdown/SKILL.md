---
name: breakdown
version: 1.1.1
description: "Break down a requirement into discrete implementation tasks and goal-sized story units, designing the UI and UX (screen spec and HTML prototype) of every flow that touches the interface, settling every Ask First decision and environment gap with the owner up front, and ending at an explicit approval (Status: Approved) that dev-flow:define-goal requires. References requirements.md or creates it if needed. Use with a PRD ID (e.g., PRD-004) to design an approved PRD and split it into requirements first, or with a requirement ID (e.g., REQ-001) or description."
argument-hint: "[PRD-NNN | requirement-id | description]"
---

# Requirement Breakdown Command

You are an expert software architect and project planner. Your job is to break down requirements into discrete, actionable tasks that can be implemented by agents or agent teams.

## Step 1: Locate or Create requirements.md

Read `skills/_shared/output-paths.md` to resolve the output base path `{base}` (check the project's `AGENTS.md`, then `CLAUDE.md`, for a `## Dev-Flow` / `output-base:` override; default is `docs/`).

Look for `requirements.md` at `{base}/requirements.md`. If not found, also check the root directory and `.claude/requirements.md` as fallbacks for projects that pre-date the output-path convention.

If no `requirements.md` file exists, you will need to create one in Step 3.

## Step 2: Parse the Command Argument

The user may provide the requirement in one of these formats:
- **PRD ID**: e.g., `PRD-004` — go to Step 2.5
- **Requirement ID**: e.g., `REQ-001`, `FEAT-42`, `US-123`
- **Inline description**: e.g., "Add user authentication" or "Implement dark mode toggle"
- **No argument**: Break down whatever the user mentioned in context

### If a requirement ID was provided:

1. Read the `requirements.md` file
2. Search for the requirement by ID using exact match
3. Extract the full requirement description, acceptance criteria, and any context
4. If `{base}/breakdowns/{REQ-ID}-breakdown.md` already exists, read it completely and resume it as `skills/_shared/durable-workflow-state.md` (Resuming) describes: continue from its `Current stage` and `Next action`, keep every recorded answer, decision, and assumption, and ask only what is still open. Do not recreate the file, and change an `Approved` breakdown only under Step 8's material-change rule.

If the requirement ID is not found in the file:
- Inform the user that the requirement ID was not found
- Ask if they want to add it to requirements.md first
- If yes, proceed to Step 3

### A REQ in Backlog

A REQ whose `**Status**` starts with `Backlog` is a future idea, not to be implemented now. However it reached this skill (its ID, a description that matches it, the context, or a PRD that already has it as a REQ), do not break it down: say it is in Backlog and ask the owner whether to take it out. Only on their explicit yes, move it with `node "<plugin>/board/cli.mjs" move REQ-NNN todo --reason "<why>"` (`<plugin>` is two folders up from this skill) and continue; otherwise leave it as it is, and continue with the other REQs, if any.

### If an inline description was provided:

1. If `requirements.md` exists, check if this requirement already exists in the file
2. If it exists, use that version
3. If it doesn't exist, ask the user: "Should I add this requirement to requirements.md before breaking it down?"
4. If yes, proceed to Step 3 to add it
5. If no, proceed to Step 4 using the inline description

### If no argument was provided:

Look at the conversation context to infer what requirement should be broken down. If unclear, ask the user: "Which requirement would you like me to break down?"

## Step 2.5: From an Approved PRD (`PRD-NNN`)

A PRD settles what to build and why; this step settles how, then hands each slice to the per-requirement steps below.

1. Read `{base}/prds/PRD-NNN-*.md`. It must have `Status: Approved`; otherwise stop and point the owner to `/prd PRD-NNN`. Its functional requirements, non-goals, non-functional requirements, and release criteria are settled input, not questions.
2. Analyze the codebase as Step 4 describes, once for the whole PRD; every slice reuses the findings.
3. Propose 2-3 technical approaches with trade-offs and your recommendation, and flag every Ask First rule each one touches. One question per message; the owner picks.
4. Present the design section by section and get explicit approval. Write it to `{base}/plans/YYYY-MM-DD-<prd-slug>-design.md` using `skills/_shared/design-doc-format.md`, with a link to the PRD in its Overview. When the PRD touches the UI, the design includes the screen spec and the HTML prototype of each flow that touches it (`skills/_shared/ui-ux-design.md`), approved with the rest of the design. Write an ADR for each architecture-significant decision (`skills/_shared/project-layout.md`, When to Write an ADR), add new domain terms to `{base}/glossary.md`, and update `{base}/architecture.md` when the design changes it, all in the project's `docs-language`.
5. Split the PRD into requirements: one REQ entry per independently shippable slice, in the `skills/_shared/requirements-format.md` format, each with `**Source**: PRD-NNN (FR-n, ...)` and, when it touches the UI, a `**UI design**:` line. A REQ never has more than one goal, so size each slice for one goal run and one reviewable pull request; work that does not fit becomes more REQs. Every FR of the PRD appears in exactly one Source; name any FR left out and get the owner's decision. Present the slices and their order, and get approval before writing them to `{base}/requirements.md`.
6. Fill the PRD's Traceability section with the REQ IDs, the design doc, and the ADRs.
7. Run Steps 4 to 8 for each REQ in dependency order. Reuse the analysis and the decisions approved in this step; they become each story's Approved decisions. Reuse the UI design too: Step 4.7 designs only what it leaves open. Present the breakdowns together; the owner may approve them in one answer or one at a time.

## Step 3: Add Requirement to requirements.md (if needed)

If the requirement needs to be added to `requirements.md`:

### If requirements.md doesn't exist:

Create it at `{base}/requirements.md`. Use the entry format defined in `skills/_shared/requirements-format.md`. Start with a `# Requirements` heading, then write the first entry.

### If requirements.md exists:

1. Read the file to understand the existing structure and numbering scheme
2. Determine the next available requirement ID (e.g., if REQ-003 exists, use REQ-004)
3. Gather requirement details from the user using AskUserQuestion if needed:
   - Requirement title/description
   - Priority (High/Medium/Low)
   - Acceptance criteria
   - Any technical constraints or context
4. Add the requirement to the file following the existing format
5. Confirm with the user: "Added [REQ-XXX] to requirements.md. Proceeding with breakdown."

## Step 4: Analyze the Requirement

Before breaking down the requirement, thoroughly analyze it:

1. **Read the full requirement** including description, acceptance criteria, and context
2. **Search the codebase** to understand:
   - Existing architecture and patterns
   - Similar features already implemented
   - Key files and directories that will be affected
   - Testing patterns and conventions
   - Build and deployment configurations
3. **Read the source PRD** when the requirement has a `**Source**: PRD-NNN` line: its non-goals, non-functional requirements, and release criteria constrain the tasks
4. **Check for AGENTS.md** (or legacy CLAUDE.md or SPEC.md) at the repo root for:
   - Project-specific conventions
   - Technology stack
   - Architectural patterns
   - Testing requirements
   - Deployment process
   - **Boundaries section** — extract the ⚠️ "Ask First" tier rules. Every task that requires an action in that tier (e.g., adding a dependency, changing the database schema) is settled with the owner in Step 4.5, before approval, so no executing agent has to stop for it.
5. **Identify dependencies**:
   - External libraries that may be needed
   - Database changes
   - API changes
   - Configuration changes
   - Infrastructure changes
6. **Check whether it touches the UI**, as `skills/_shared/ui-ux-design.md` (When a Flow Touches the UI) defines. When it does, read the project's design system (The Project's Design System, in the same file) and the closest sibling screens.

Use the Task tool with subagent_type=Explore for broad codebase exploration when needed.

### Step 4.5: Review Requirement Completeness (Iterative)

After analyzing the codebase, review the requirement for completeness:

1. **Check for gaps**:
   - Are acceptance criteria specific and measurable?
   - Is the technical context sufficient for implementation?
   - Are constraints clearly stated (performance, security, compatibility)?
   - Are edge cases or error scenarios addressed?
   - Is the priority justified?

2. **Identify missing information** based on codebase analysis:
   - Does this affect other systems or services? (if so, which ones?)
   - Are there data migration needs? (if existing data structures change)
   - Are there breaking changes? (if so, what's the rollback plan?)
   - Are there dependencies on other requirements? (should be tracked)
   - Are there architectural decisions needed? (e.g., which library, pattern, approach)

3. **Collect every decision up front**: list every Ask First rule the tasks touch and every architecture choice they need, for all tasks at once, and ask them in one round. Record each as the question and the owner's answer in the owner's words; they become the stories' Approved decisions in Step 6.5. When an answer leaves a detail open, record what you infer for it under the story's Assumptions instead, so an inference is never presented as approved. An assumption fills a detail; it never removes, defers, or narrows an acceptance criterion of the requirement, which only the owner changes, explicitly (point 5). An Ask First question the owner leaves unanswered blocks approval in Step 8.

4. **Present findings to user** using AskUserQuestion:

   If significant gaps or questions are found, present them clearly:

   ```
   I've analyzed the codebase and found some areas where the requirement could be more complete:

   **Missing Information**:
   - [List specific gaps, e.g., "No acceptance criteria for error handling"]
   - [e.g., "Unclear if this should support mobile devices"]

   **Technical Decisions Needed**:
   - [e.g., "Should we use WebSockets or Server-Sent Events for real-time updates?"]
   - [e.g., "Should this integrate with the existing AuthService or create a new one?"]

   **Questions**:
   1. [Specific question about approach/scope]
   2. [Specific question about constraints]
   ```

   Then offer options:
   - "Add this information to the requirement now"
   - "Proceed with breakdown and note these as assumptions"
   - "Answer specific questions about [topic]"

5. **Update requirement if needed**:
   - If the user provides clarifications, update requirements.md
   - Add a "**Technical Decisions**:" section if architectural choices were made
   - Add an "**Assumptions**:" section if proceeding with unknowns
   - Update acceptance criteria to be more specific

6. **Confirm before proceeding**:
   - Summarize the requirement scope in 2-3 sentences
   - List key technical decisions or assumptions
   - Ask: "Does this accurately capture the requirement? Should I proceed with the breakdown?"

**If acceptance criteria are absent or unresolved**: Do not proceed. Invoke `dev-flow:story-refine` to generate a complete acceptance brief from the ticket first, then return to this step once ACs are confirmed.

**Important**: Only skip this review step if:
- The requirement is exceptionally clear and complete
- All acceptance criteria are specific and testable
- No architectural decisions are needed
- The user explicitly requests to skip validation

This iterative step prevents wasted effort on incomplete requirements and ensures the breakdown addresses the actual need.

### Step 4.6: Check Environment Capabilities

List what running the tasks needs beyond the repository: network access, a test database or containers, a browser, external hosts (servers, SSH, third-party APIs), and credentials. Every goal run ends by pushing a branch and opening a pull request, so the list always includes the git remote and the credentials for both (for example `git ls-remote origin` and `gh auth status` on GitHub). For each one:

- Verify what you can from this harness with a quick, read-only command.
- Ask the owner about the rest, including which harness the goals will run in (for example Codex). A check passing here does not prove that harness's sandbox.
- Move anything the goal harness cannot reach to the affected story's Out of scope, with the owner's confirmation (for example: deploying stays with the owner).

Record the result per story under Capabilities in Step 6.5.

### Step 4.7: Design the UI and UX

When the requirement touches the UI (Step 4), design it before any task, as `skills/_shared/ui-ux-design.md` defines: the screen spec and the HTML prototype of each flow it touches. When the requirement comes from a PRD whose design already holds them, reuse them and design only what they leave open. Design every part of the UI the acceptance criteria require, even when the request says nothing changes on screen: name that conflict to the owner instead of leaving a criterion out.

1. Write the screen spec. Ask the owner each UX question the requirement, the PRD, and the design system leave open, one per message, with your recommendation first.
2. Build the prototype from the spec and show it to the owner.
3. Get explicit approval of the spec and the prototype together. Record each UX decision with the owner's answer; they become the stories' Approved decisions in Step 6.5.
4. Add the `**UI design**:` line to the requirement's entry in `requirements.md`.

When the requirement does not touch the UI, say so in one line in the breakdown's Architecture Analysis.

## Step 5: Break Down into Tasks

Create a comprehensive, ordered list of implementation tasks. Each task should be:

- **Specific**: Clearly defined with a single responsibility
- **Actionable**: An agent can implement it independently
- **Testable**: Has clear success criteria
- **Ordered**: Dependencies are respected (database before API before UI)

### Task Categories to Consider:

1. **Infrastructure/Setup Tasks**:
   - Install dependencies
   - Update configuration files
   - Database migrations
   - Environment variable setup

2. **Backend Tasks** (if applicable):
   - Database schema changes
   - API endpoints
   - Business logic
   - Data validation
   - Authentication/authorization

3. **Frontend Tasks** (if applicable):
   - UI components
   - State management
   - API integration
   - User interactions
   - Styling

4. **Testing Tasks**:
   - Unit tests
   - Integration tests
   - E2E tests
   - Test data setup

5. **Documentation Tasks**:
   - API documentation
   - README updates
   - Code comments
   - User documentation

6. **Deployment Tasks**:
   - Build configuration
   - CI/CD updates
   - Deployment scripts
   - Rollback plan

### Task Format:

For each task, provide:

```markdown
### Task N: [Task Title]

**Type**: Infrastructure | Backend | Frontend | Testing | Documentation | Deployment

**Description**: Clear description of what needs to be done.

**Dependencies**: Tasks that must be completed first (if any)

**⚠️ Ask First**: [Only include if this task involves an "Ask First" boundary rule from AGENTS.md (or CLAUDE.md/SPEC.md) — name the rule and the owner's answer from Step 4.5, e.g., "New npm dependency `zod`: approved by the owner."]

**UI design**: [Only for a task that builds part of a flow with a UI design — the spec section and the prototype it implements. Its acceptance criteria cover the states and breakpoints the spec lists for that part.]

**Files to Create/Modify**:
- `path/to/file1.ext` - What changes are needed
- `path/to/file2.ext` - What changes are needed

**Implementation Notes**:
- Key technical decisions
- Patterns to follow
- Pitfalls to avoid
- Example code or references if helpful

**Acceptance Criteria**:
- [ ] Specific criterion 1
- [ ] Specific criterion 2

**Estimated Complexity**: Low | Medium | High
```

A task flagged with **⚠️ Ask First** carries a decision already settled in Step 4.5. The agent executing it follows the recorded answer and does not stop to ask again.

## Step 6: Agent Team Recommendations

After breaking down the tasks, recommend how to organize agent teams:

### For Small Requirements (1-5 tasks):
```markdown
## Agent Team Recommendation

**Single Agent Approach**: These tasks can be completed sequentially by a single agent.

**Suggested Order**:
1. Task 1
2. Task 2
3. Task 3
```

### For Medium Requirements (6-15 tasks):
```markdown
## Agent Team Recommendation

**Parallel Agent Approach**: These tasks can be split across 2-3 agents working in parallel.

**Team A - Backend**:
- Task 1
- Task 2
- Task 5

**Team B - Frontend**:
- Task 3
- Task 4
- Task 6

**Team C - Testing & Docs** (runs after A & B):
- Task 7
- Task 8
```

### For Large Requirements (16+ tasks):
```markdown
## Agent Team Recommendation

**Multi-Phase Approach**: Break this into phases with agent teams per phase.

**Phase 1 - Foundation** (parallel agents):
- Team A: Infrastructure tasks
- Team B: Database tasks

**Phase 2 - Core Implementation** (after Phase 1, parallel agents):
- Team A: Backend tasks
- Team B: Frontend tasks

**Phase 3 - Quality Assurance** (after Phase 2):
- Team A: Testing tasks
- Team B: Documentation tasks
```

## Step 6.5: Group Tasks into Story Units

A REQ never has more than one goal. `dev-flow:define-goal` turns the whole `## Story Units` section into a single goal brief, and one goal run executes every story in order and opens one pull request.

Group the tasks into stories `S1…Sn`, the ordered steps of that single goal. Write them in a `## Story Units` section with the shape defined in `skills/_shared/project-layout.md` (Story Units): the `**Requires**:` line (the REQs that must be merged first, or `None`), then per story Tasks, Depends on (earlier stories of this REQ), Capabilities, Out of scope, Approved decisions, and Assumptions. The stories together must fit one goal run and one reviewable pull request; when they do not, stop and split the REQ into more REQs (Step 2.5 or Step 3) instead of planning more goals. Each story carries everything the run needs for that step.

## Step 7: Output the Breakdown

Create a comprehensive markdown document with:

1. **Metadata block** right under the H1, as defined in `skills/_shared/project-layout.md` (Metadata: Breakdown), starting at `Status: Draft`:

   ```markdown
   > Status: Draft
   > Current stage: Owner review
   > Last checkpoint: 2026-10-26T14:05:00-03:00
   > Next action: Owner approves or adjusts the breakdown
   ```
2. **Requirement Summary** (from requirements.md)
3. **Architecture Analysis** (key findings from codebase exploration)
4. **UI and UX Design** (from Step 4.7: the screen spec, or a link to where it lives, and a link to the prototype; omit when the requirement does not touch the UI)
5. **Task Breakdown** (all tasks with details)
6. **Agent Team Recommendations**
7. **Story Units** (from Step 6.5)
8. **Implementation Notes** (overall strategy, risks, considerations)

Save this as `{base}/breakdowns/[REQ-ID]-breakdown.md` (create the directory if needed). Use `{base}` resolved from `skills/_shared/output-paths.md`. In a dev-flow/v1 project, run `skills/_shared/scripts/check_layout.py` afterwards and fix every error in the breakdown.

**Legacy note**: When locating an existing breakdown to read (e.g., for generate-agent-team), also check `.claude/breakdowns/requirement-breakdown-[REQ-ID].md` as a fallback for projects that pre-date the output-path convention.

Output the summary to the terminal:

```markdown
## Requirement Breakdown Complete

**Requirement**: [REQ-ID] - Title

**Total Tasks**: N tasks across M categories

**Recommended Approach**: [Single Agent | Parallel Teams | Multi-Phase]

**Estimated Effort**: [Low | Medium | High | Very High]

**UI design**: [screen spec and prototype paths | No UI change]

**Key Risks/Considerations**:
- Risk 1
- Risk 2

**Story Units**: S1…Sn in execution order, all run by the REQ's single goal

**Next Steps**:
1. Review the full breakdown: `{base}/breakdowns/[REQ-ID]-breakdown.md`
2. Approve it, or ask for changes
3. Once approved, generate the REQ's single goal brief: `dev-flow:define-goal [REQ-ID]`
```

## Step 8: Approval Wall and Next Actions

After outputting the breakdown, ask the owner with AskUserQuestion whether they approve it. Approval must be explicit; "looks good so far" or silence is not approval. While an Ask First question from Step 4.5 is unanswered, do not offer approval: list the open question instead.

- **On approval**: set `Status: Approved`, update `Current stage`, `Last checkpoint`, and `Next action`, then offer:
  1. Generate the REQ's single goal brief with `dev-flow:define-goal [REQ-ID]` (recommended)
  2. Generate an agent team for this requirement
  3. Create GitHub issues for each task
- **On requested changes**: apply them, keep `Status: Draft`, and ask again.

A material change to an `Approved` breakdown (tasks, stories, decisions, acceptance criteria, or the UI design) sets it back to `Status: Draft` until the owner approves it again, and the goal brief already generated from it must be regenerated.

If the user selects generate agent team, invoke the generate-agent-team skill using the Skill tool, passing the breakdown file path (`{base}/breakdowns/[REQ-ID]-breakdown.md`) as the argument. The skill will read the breakdown and proceed with agent discovery and team selection.

## Important Guidelines

- **Be thorough but practical**: Don't over-engineer the breakdown, but don't skip important steps
- **Consider the codebase context**: Tasks should align with existing patterns and conventions
- **Think about testing**: Every feature task should have corresponding test tasks
- **Account for documentation**: Don't forget README updates, API docs, and code comments
- **Order matters**: Respect dependencies (database before API before UI)
- **Be specific about files**: Help agents know exactly where to work
- **Include rollback considerations**: For risky changes, include rollback or feature flag tasks
- **Validate assumptions**: If unclear about architecture or patterns, explore the code first

## Error Handling

- If `requirements.md` is malformed, inform the user and offer to fix it
- If a requirement ID is ambiguous (multiple matches), ask for clarification
- If the codebase exploration reveals the requirement is already implemented, inform the user
- If critical information is missing (no CLAUDE.md, no similar patterns found), flag this in the breakdown
- If the owner cannot answer an Ask First question now, keep the breakdown at `Status: Draft` and name the question in `Next action`
