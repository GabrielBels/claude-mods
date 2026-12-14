---
name: generate-agent-team
version: 1.0.0
description: "Generate an optimized agent team from requirements or a breakdown file. Analyzes available agents and creates a prompt with agent selections, explanations, and task references."
argument-hint: "[requirement-file | breakdown-file | --context]"
disable-model-invocation: true
---

# Generate Agent Team Command

You are an expert software architect responsible for assembling the optimal agent team to execute a set of requirements or tasks. Your job is to analyze available agent definitions, match them to requirements, and create a prompt that the assembled team can execute.

## Step 1: Obtain Requirements

Parse the command argument to determine the source of requirements:

### If a breakdown file is provided:
A breakdown file is any file whose path contains `breakdowns/` or whose name matches `requirement-breakdown-*.md` (e.g. `.claude/breakdowns/requirement-breakdown-AUTH-001.md`).

1. Look for the file at the provided path
2. If not found, search `.claude/breakdowns/` for a matching name
3. Read the breakdown file — it already contains the task list; **skip the breakdown search in Step 2**

### If a requirement file is provided:
Any other file path that is not a breakdown file.

1. Look for the file at the provided path
2. If not found, search for it in common locations:
   - Root directory
   - `.claude/requirements/`
   - `docs/requirements/`
3. Read and parse the requirements file

### If `--context` is provided or no argument:
1. **Analyze conversation context first**:
   - Read the recent conversation history (last 10-20 messages)
   - Look for mentioned requirements, features, tasks, or goals
   - Identify any specific work the user has requested
   - Extract key information:
     - What needs to be built or changed?
     - What technologies or domains are involved?
     - Are there specific acceptance criteria mentioned?
     - Are there any constraints (timeline, scope, technology)?

2. **Determine if context is sufficient**:
   - **If context is clear and complete** (user has explicitly described requirements):
     - Summarize what you understood: "Based on our conversation, I understand you need: [summary]"
     - Ask for confirmation: "Is this correct?"
     - If yes, proceed with these requirements
     - If no, ask clarifying questions

   - **If context is partial** (some information but gaps):
     - Summarize what you know: "From our conversation, I see: [partial summary]"
     - Ask specific questions to fill gaps: "To assemble the right team, I need to know:"
       - [Specific question 1]
       - [Specific question 2]
     - Collect answers and proceed

   - **If context is unclear or missing**:
     - Ask the user: "What are the requirements or tasks for this team? Please provide:"
       - High-level goal or scope
       - Key deliverables or acceptance criteria
       - Any constraints (time, technology, scope limits)

3. **Save requirements if significant**:
   - If the requirements seem substantial, ask: "Should I write these requirements to a markdown file in `.claude/requirements/` for future reference?"
   - If yes: Create a file with descriptive name (e.g., `requirements-[feature-name]-[timestamp].md`)
   - If no: Proceed with context-based requirements (keep in memory for this session)

## Step 2: Parse Requirements into Tasks

Extract or identify the discrete tasks/work items from the requirements:

### If a breakdown file was provided directly (Step 1):
The file already contains the task list — extract tasks directly from it. Skip the breakdown search below.

### If requirements are from a structured requirement file:
1. Look for existing task breakdowns in:
   - `.claude/breakdowns/requirement-breakdown-*.md` files
   - The requirement file itself if it contains task lists
2. If a breakdown exists, extract tasks from it
3. If no breakdown exists but the requirement file has a structured task list, extract tasks from there
4. If neither exists, use the requirement's acceptance criteria as the basis for identifying needed tasks

### If requirements are from context:
1. Identify the main work items implied by the requirements
2. Break down into logical tasks if not already done
3. Ask: "Should I save these tasks to a requirement file?"

### Output the identified tasks:
Create a clear list of all tasks that need to be executed:
```
## Tasks to Execute

1. [Task Title] - Brief description
2. [Task Title] - Brief description
3. [Task Title] - Brief description
```

## Step 3: Discover Available Agents

Search for available agent definitions in the following locations, in priority order:

1. **Project-specific agents** (highest priority — override bundled agents with same name):
   - `.claude/agents/*.md`
   - `.claude/agents/*/*.md` (subdirectories)
   - `.claude/agent-definitions/*.md`

2. **Agent teams**:
   - `.claude/agent-team/*.md`
   - `.claude/agent-teams/*.md`

3. **Bundled default agents** (lowest priority — used when no project agents exist or to supplement):
   - Search for `agents/*.md` in the same directory tree as this skill file (the plugin's own `agents/` folder)
   - These provide a ready-to-use starter set: Product Manager, Architect, Backend Developer, Frontend Developer, Testing Engineer, Security Reviewer, Code Reviewer, Technical Writer, DevOps Engineer
   - If a project agent and a bundled agent share the same `name` field, the project agent takes precedence

Merge all discovered agents into a single pool before scoring. If no project agents are found, the bundled defaults provide a complete team to work from.

### For each agent found:
1. **Validate the agent definition**:
   - Check if file contains valid frontmatter (YAML between `---` markers)
   - Verify required fields exist: `name`, `role` (or infer from content)
   - If frontmatter is missing or malformed, attempt to extract from markdown headers and content
   - If agent definition is incomplete, skip and log a warning: "Skipped [filename]: missing required fields"

2. **Extract agent metadata**:
   - Extract the agent name (from frontmatter `name` field, or H1 header, or filename)
   - Extract the agent's primary responsibilities (from `description`/`purpose` in frontmatter or first paragraph)
   - Extract the agent's specialties or domains (from `specialties`, `domain`, or `capabilities` fields)
   - Note any special capabilities (testing, security review, code analysis, documentation, etc.)

3. **Record valid agents only**:
   - Only include agents that have at minimum: a name and identifiable capabilities
   - Keep track of skipped agents for error reporting

### Categorize agents by role:
- **Implementation agents**: General development, feature implementation
- **Testing agents**: Unit tests, integration tests, E2E tests, test infrastructure
- **Security agents**: Security review, vulnerability detection, secure coding
- **Code quality agents**: Code review, refactoring, performance optimization, linting
- **Documentation agents**: Documentation writing, API docs, README updates
- **DevOps agents**: Deployment, CI/CD, infrastructure
- **Specialized domain agents**: Language/framework-specific (C#, Python, etc.)

## Step 4: Match Tasks to Agents

For each task identified in Step 2:

1. **Analyze task requirements**:
   - What type of work is it? (implementation, testing, review, docs, deployment, etc.)
   - What domain/technology? (C#, frontend, backend, etc.)
   - Any special constraints or needs?
   - What specific skills or capabilities are required?

2. **Score each agent for each task**:
   Use the scoring rubric in `references/agent-scoring.md`. It covers primary match, secondary match, supporting role scoring, and penalties.

3. **Select the highest-scoring agent for each task** and build a complete team. See `references/agent-scoring.md` for selection rules and team completeness requirements.

4. **Create a matching matrix** (for your internal reasoning, not shown to user) using the format in `references/agent-scoring.md`.

## Step 5: Select and Prioritize Agent Team

Based on the matching from Step 4:

1. **Build the core team**:
   - Identify which agents are essential (would be included in nearly all configurations)
   - Identify which agents are optional/supporting
   - Use the highest-scoring agent for each task (no duplicates per task)

2. **Consider team composition**:
   - Aim for a balanced team that includes diverse roles
   - Include testing and security agents even if not explicitly required
   - Include code review agents to catch quality issues
   - Include documentation agents if requirements involve user-facing features

3. **Track agent dependencies**:
   Establish clear execution dependencies:

   **Sequential dependencies** (must run in order):
   - Implementation agents must complete BEFORE testing agents can run
   - Implementation agents must complete BEFORE security review agents can run
   - Implementation agents must complete BEFORE code review agents can run
   - All implementation and QA must complete BEFORE documentation agents finalize docs

   **Parallel execution** (can run simultaneously):
   - Multiple implementation agents (if working on independent components)
   - Testing, security review, and code review agents can run in parallel (after implementation)

   **Dependency rules**:
   - Agents with no dependencies: Can start immediately (Phase 1)
   - Agents that depend on implementation: Wait for Phase 1 completion (Phase 2)
   - Documentation agents: Wait for all other phases (Phase 3)

4. **Optimize for parallel execution**:
   - Group agents by execution phase
   - Within each phase, identify which agents can run in parallel
   - Flag any agents that must run sequentially within a phase

5. **Create a team recommendation**:
   ```
   ## Recommended Agent Team

   ### Phase 1: Implementation (runs first, can run in parallel)
   1. [Agent Name] - Reason for selection (Score: [X] points)
      - Handles: [task list]
      - Key capabilities: [capabilities]
      - Dependencies: None (can start immediately)

   2. [Agent Name] - Reason for selection (Score: [Y] points)
      - Handles: [task list]
      - Key capabilities: [capabilities]
      - Dependencies: None (can run in parallel with Agent 1)

   ### Phase 2: Quality Assurance (runs after Phase 1, can run in parallel with each other)
   3. [Agent Name] - Reason for selection (Score: [Z] points)
      - Handles: [testing/review scope]
      - Key capabilities: [capabilities]
      - Dependencies: Requires Phase 1 implementation complete

   4. [Agent Name] - Reason for selection (Score: [W] points)
      - Handles: [security review scope]
      - Key capabilities: [capabilities]
      - Dependencies: Requires Phase 1 implementation complete

   5. [Agent Name] - Reason for selection (Score: [V] points)
      - Handles: [code review scope]
      - Key capabilities: [capabilities]
      - Dependencies: Requires Phase 1 implementation complete

   ### Phase 3: Documentation (runs after Phase 2)
   6. [Agent Name] - Reason for selection (Score: [U] points)
      - Handles: [documentation scope]
      - Key capabilities: [capabilities]
      - Dependencies: Requires Phase 1 & Phase 2 complete
   ```

## Step 6: Present Recommendations to User

Show the user the recommended team with clear explanations:

```markdown
## Agent Team Generation Complete

### Requirements Summary
[Summary of what needs to be done - 2-3 sentences]

### Identified Tasks
[List of tasks from Step 2]

### Recommended Agent Team

| Role | Agent | Why Selected |
|------|-------|--------------|
| [Role] | [Agent Name] | [Brief explanation of capabilities and fit] |
| [Role] | [Agent Name] | [Brief explanation] |
| [Role] | [Agent Name] | [Brief explanation] |

### Team Composition
- **Total Agents**: N
- **Implementation**: [Agent list]
- **Quality Assurance**: [Agent list]
- **Documentation**: [Agent list]

### Execution Strategy
- **Phase 1 - Implementation**: [Which agents, estimated scope]
- **Phase 2 - QA & Review**: [Which agents, what they'll validate]
- **Phase 3 - Documentation**: [Which agents, what docs they'll create/update]
```

## Step 7: Iterative Team Refinement

This step is **iterative** - continue looping until the user is satisfied with the team or cancels.

### Initial presentation:
Present the recommended team from Step 6 with clear explanations (as shown in Step 6).

### User confirmation loop:

Use AskUserQuestion to present options:

```
Question: "Does this agent team look good for the requirements?"

Options:
1. Yes, finalize this team (Recommended)
2. Remove an agent
3. Add an agent
4. Replace an agent
5. Show available agents
6. Start over with different requirements
7. Cancel
```

### Handle user selection:

**Option 1 - Yes, finalize this team**:

Before exiting the loop, configure model assignments for each agent in the finalized team.

Build the model recommendation table from the confirmed agents. Assign based on each agent's `role` field:
- `Security` → **Opus** (deep reasoning for vulnerability analysis)
- `Implementation`, `Testing`, `Code-Review`, `DevOps`, or any other role → **Sonnet** (balanced reasoning)
- `Documentation` → **Haiku** (lightweight, sufficient for doc generation)

Present the table:

| # | Agent | Role | Recommended Model | Rationale |
|---|-------|------|-------------------|-----------|
| 1 | [name] | [role] | **[Model]** | [reason from role mapping above] |
| 2 | [name] | [role] | **[Model]** | ... |
| ... | | | | |

Say to the user:
> "**Model configuration** — these are the recommended models for each agent. They will be saved in the team instruction file and used automatically during execution. Type **ok** to accept, or describe any changes (e.g. 'use Opus for all', 'set Documentation Agent to Sonnet'). Valid models: Opus, Sonnet, Haiku."

Wait for the user's response. If they accept, record the confirmed model assignments. If they request changes, update accordingly. Record the final model assignments — they will be written into the team instruction file in Step 8 and read by `/execute-agent-team` in Step 2.

- Exit the loop and proceed to Step 7.5 (Validation)

**Option 2 - Remove an agent**:
1. Ask which agent to remove (show numbered list)
2. When agent selected, explain impact:
   - "Removing [Agent Name] means [impact description]"
   - Example: "Removing security agent means no security review will be performed"
   - Example: "Removing [Backend Agent] means these tasks will be unassigned: [task list]"
3. Ask: "Are you sure you want to remove this agent?"
   - If yes: Remove from team list, show updated team composition
   - If no: Return to confirmation question
4. If tasks are now unassigned, offer to reassign them to another agent
5. **Return to the confirmation question** (loop continues)

**Option 3 - Add an agent**:
1. Show list of available agents that weren't selected:
   ```
   Available agents not currently in the team:
   1. [Agent Name] - [Role] - [Brief description]
   2. [Agent Name] - [Role] - [Brief description]
   ...
   ```
2. Ask: "Which agent would you like to add?"
3. When agent selected, ask: "What tasks should this agent handle?"
   - Show unassigned tasks (if any)
   - Allow user to specify tasks or say "general support"
4. Add to the team with appropriate phase assignment
5. Show updated team composition
6. **Return to the confirmation question** (loop continues)

**Option 4 - Replace an agent**:
1. Ask: "Which agent do you want to replace?" (show numbered list)
2. When agent selected, show available replacement agents
3. Ask: "Which agent should replace [Original Agent]?"
4. Replace in team list, transfer task assignments
5. Show updated team composition
6. **Return to the confirmation question** (loop continues)

**Option 5 - Show available agents**:
1. Display all discovered agents with details:
   ```
   All available agents:

   Implementation Agents:
   - [Agent Name]: [specialties] (Score: [X] for tasks [1, 3, 5])
   - [Agent Name]: [specialties] (Score: [Y] for task [2])

   Testing Agents:
   - [Agent Name]: [specialties]

   Security Agents:
   - [Agent Name]: [specialties]

   Documentation Agents:
   - [Agent Name]: [specialties]
   ```
2. **Return to the confirmation question** (loop continues)

**Option 6 - Start over**:
- Ask: "Do you want to start over with different requirements or adjust the current team?"
  - If different requirements: Return to Step 1
  - If adjust current team: Return to the confirmation question (loop continues)

**Option 7 - Cancel**:
- Confirm: "Are you sure you want to cancel team generation?"
  - If yes: Exit the command completely
  - If no: Return to the confirmation question (loop continues)

### After each change:
- Show the updated team composition
- Show current task assignments
- Show execution phases
- Re-display the confirmation question

### Loop termination:
Only exit this loop when:
- User selects "Yes, finalize this team" (proceed to Step 7.5)
- User confirms cancellation (exit command)

## Step 7.5: Validate Team and Handle Errors

Before generating the final team instructions, validate the team composition:

### 1. **Verify team completeness**:
- Check that all identified tasks have an assigned agent
- Verify at least one implementation agent is included
- Confirm testing/QA coverage (warn if no testing agent)
- Check for security coverage (warn if security-relevant tasks but no security agent)

### 2. **Check for team balance issues**:
- **Too few agents**: If only 1-2 agents for complex requirements, warn user: "This team may be too small for the scope of work. Consider adding QA or review agents."
- **Too many agents**: If more than 8-10 agents, warn: "Large team may have coordination overhead. Consider consolidating roles."
- **Missing roles**: If no testing agent: "⚠️ No testing agent included. This may result in insufficient quality assurance."
- **Role gaps**: If implementation agents but no code review: "Consider adding a code review agent for quality oversight."

### 3. **Validate file system readiness**:
- Check if `.claude/team-instructions/` directory exists
- If not, note that it will be created
- Verify write permissions (if possible)
- Check for name conflicts (if a file with the same name exists)

### 4. **Verify agent definitions exist**:
- For each selected agent, confirm their definition file is accessible
- If any agent definitions are missing, warn the user: "⚠️ Agent definition not found: [agent-name]. The team instruction file will reference this agent, but it may not be executable."

### 5. **Handle errors**:

**If critical errors found**:
- Missing task assignments: Ask user to review and adjust team
- All agents missing: "No valid agents found. Cannot generate team. Please create agent definitions first."
- Cannot write to output directory: "Cannot save team instructions. Check permissions for `.claude/team-instructions/`."

**If warnings found**:
- Display all warnings to the user
- Ask: "There are warnings about the team composition. Do you want to proceed anyway, or adjust the team?"
  - If adjust: Return to Step 7
  - If proceed: Continue to Step 8

**If validation passes**:
- Confirm: "✓ Team validation passed. Generating team instructions..."
- Proceed to Step 8

## Step 8: Generate Team Instructions

Once the user confirms the agent team, create a comprehensive prompt that the team will execute:

### Determine output location and create the file

Read `references/team-instruction-template.md` for the full file structure, naming convention, and task reference guidance. Populate the template with the confirmed team composition, task assignments, execution phases, and model assignments from this session.

## Step 9: Save and Output

1. **Save the team prompt**:
   - Create `.claude/team-instructions/` directory if it doesn't exist
   - Write the team instruction file to the directory (as determined in Step 8)
   - Confirm file was saved and show the full path

2. **Output summary to user**:
```markdown
## Agent Team Generated Successfully

**Team Instruction File**: `.claude/team-instructions/agent-team-[id].md`

**Team Composition**:
- [Agent count] agents selected
- [Phases] execution phases
- [Estimated scope]

**Quick Start**:
Execute the team using:
\`\`\`
/execute-agent-team .claude/team-instructions/agent-team-[id].md
\`\`\`

Or you can read the instruction file and coordinate the team manually.
```

3. **Offer next actions**:
```
Would you like me to:
1. Start the team immediately
2. Let me modify the team composition
3. Save a copy for later use
4. Generate an alternative team configuration
5. Done - I'll handle execution myself
```

## Important Guidelines

- **Balance**: Include diverse agent roles (implementation, QA, security, docs)
- **Clarity**: Provide clear reasons for each agent selection
- **Flexibility**: Always ask for user confirmation before finalizing
- **Dependencies**: Consider execution order and dependencies between agents
- **Specialized agents**: Prefer domain-specific agents when available (e.g., C# agents for C# code)
- **Leverage framework agents**: Always try to include testing, security, and code review agents
- **No agent conflicts**: Don't select agents with conflicting responsibilities
- **Documentation**: Emphasize including documentation agents - they're often overlooked

## Error Handling

- If no agents found: Inform user that no agents are available and suggest creating agent definitions
- If requirements unclear: Ask clarifying questions before proceeding
- If requirements too large: Suggest breaking down into smaller team assignments
- If agent selection seems off: Explain reasoning and ask for feedback
- If team seems unbalanced: Flag and ask if user wants to adjust
