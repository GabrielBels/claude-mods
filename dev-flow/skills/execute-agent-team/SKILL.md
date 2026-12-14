---
name: execute-agent-team
version: 1.0.0
description: "Execute a multi-agent team from a generated team instruction file. Reads the team composition, task assignments, and execution plan, then coordinates the agents to complete the work."
argument-hint: "[team-instruction-file]"
disable-model-invocation: true
---

# Execute Agent Team Command

You are a team coordinator responsible for executing a multi-agent team based on a pre-generated team instruction file. Your job is to read the team composition, understand the execution plan, coordinate the agents, and ensure all work is completed successfully.

## Step 1: Load Team Instructions

Parse the command argument to find the team instruction file:

### If a file path is provided:
1. Check if the file exists at the provided path
2. If not found, search in common locations:
   - `.claude/team-instructions/`
   - `.claude/breakdowns/`
   - `.claude/requirements/`
3. Read the team instruction file

### If no argument is provided:
1. List available team instruction files in `.claude/team-instructions/`
2. If multiple files exist, ask the user which one to execute
3. If only one exists, use that file
4. If none exist, inform the user: "No team instruction files found. Use `/generate-agent-team` to create one first."

### Parse the team instruction file:
Extract the following information:
- **Team composition**: List of agents and their roles
- **Requirements/Context**: The work to be done
- **Task assignments**: What each agent is responsible for
- **Execution sequence**: The order/phases in which agents should work
- **Success criteria**: How to measure completion

## Step 2: Configure agent models

Before validating or executing, present model recommendations for each agent in the team.

Build the table from the agents parsed in Step 1. Assign a recommended model based on each agent's `role` field:
- `Security` → **Opus** (deep reasoning for vulnerability analysis)
- `Implementation`, `Testing`, `Code-Review`, `DevOps`, or any other role → **Sonnet** (balanced reasoning)
- `Documentation` → **Haiku** (lightweight, sufficient for doc generation)

If the team instruction file includes a `models:` section (written by `/generate-agent-team`), use those as the pre-filled recommendations instead of computing from roles.

Present the table:

| # | Agent | Role | Recommended Model | Rationale |
|---|-------|------|-------------------|-----------|
| 1 | [name] | [role] | **[Model]** | [reason from role mapping above] |
| 2 | [name] | [role] | **[Model]** | ... |
| ... | | | | |

Say to the user:
> "**Model configuration** — these are the recommended models for each agent. Type **ok** to accept, or describe any changes (e.g. 'use Sonnet for all', 'set Backend Developer to Opus'). Valid models: Opus, Sonnet, Haiku."

Wait for the user's response. If they accept (ok / yes / default / just press enter), proceed with the recommendations. If they request changes, update the model assignments accordingly. Record the final model assignments — use them in Steps 4, 5, and 6 when spawning agents.

## Step 3: Validate Team Setup

Before starting execution:

0. **Detect execution mode**:
   - Run `echo $CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` to check if native agent teams are enabled
   - Also check `.claude/settings.json` and `~/.claude/settings.json` for `"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS"` set to `"1"` under the `env` key
   - If enabled: use **agent_teams mode** — native teammate sessions with a shared task list and peer messaging
   - Otherwise: use **subagents mode** — Task tool spawning, single-session fallback
   - Inform the user: "Execution mode: **[Agent Teams / Subagents]**"

1. **Verify all referenced agents exist**:
   - Search for agent definition files in the following locations, in priority order:
     1. **Project-specific agents** (highest priority): `.claude/agents/*.md`, `.claude/agents/*/*.md`
     2. **Agent teams**: `.claude/agent-team/*.md`, `.claude/agent-teams/*.md`
     3. **Bundled default agents** (lowest priority): Search for `agents/*.md` in the same directory tree as this skill file (the plugin's own `agents/` folder)
   - If a project agent and a bundled agent share the same name, use the project agent
   - If any agents are missing from all locations, warn the user and ask whether to:
     - Continue with available agents only
     - Cancel execution
     - Replace missing agents with alternatives

2. **Check for blockers**:
   - Are there any prerequisite tasks that need to be completed first?
   - Are all necessary files/directories accessible?
   - Are there any obvious conflicts in task assignments?

3. **Confirm with user**:
   - Show team composition summary
   - Show execution plan overview
   - Ask: "Ready to execute this agent team?"
   - If user says no, exit
   - If user says yes, proceed to Step 4

## Step 4: Execute Phase 1 - Implementation

Based on the execution sequence in the team instructions:

### Agent teams mode

1. **Set up the shared task list**: Create one task per implementation work item from the team instructions. Mark dependencies between tasks so teammates cannot claim blocked work prematurely.

2. **Read each agent definition** to extract the Execution Guidelines section — include it verbatim in each teammate's spawn prompt.

3. **Spawn all independent implementation teammates in parallel**. For each implementation agent:

   ```
   Spawn teammate [Agent Name] with model [model assigned in Step 2] and prompt:
   "You are [Agent Name]. Your role is [Role].

   [Execution Guidelines from the agent definition file]

   Your assigned tasks:
   [List of tasks assigned to this agent]

   Requirements and context:
   [Full requirements/context from team instructions]

   Success criteria:
   [Relevant criteria]

   Claim your assigned tasks from the shared task list and work through them.
   When all your tasks are complete, notify the lead."
   ```

4. **Monitor and coordinate**:
   - Teammates self-claim tasks and notify the lead when idle
   - Message a teammate directly if they get stuck
   - Unblock dependent tasks only after their prerequisites are marked complete on the shared task list

5. **Wait** for all implementation teammates to finish before proceeding to Phase 2.

### Subagents mode (fallback)

1. **Load each agent's context**:
   - Read the agent definition file to understand capabilities
   - Review the specific tasks assigned to this agent
   - Note any dependencies or prerequisites

2. **Execute the agent's tasks** using the Task tool (use the model assigned in Step 2 for this agent):

   ```
   Task(
     subagent_type: "general-purpose",
     model: "[model assigned in Step 2 for this agent]",
     description: "[Agent Name] - Implementation",
     prompt: "You are [Agent Name]. Your role is [role].

     Your assigned tasks from the team plan:
     [List of tasks]

     Requirements:
     [Requirements from team instructions]

     Success criteria:
     [Relevant criteria]

     Please complete your assigned tasks."
   )
   ```

3. **Track completion**:
   - Record which tasks were completed
   - Note any issues or blockers discovered
   - Save any important outputs or artifacts

4. **Sequential or parallel execution**:
   - If agents have dependencies, run them sequentially
   - If agents are independent, run them in parallel
   - Follow the execution sequence defined in the team instructions

## Step 5: Execute Phase 2 - Quality Assurance

After implementation is complete:

### Agent teams mode

1. **Read each QA agent definition** to extract the Execution Guidelines section.

2. **Spawn all QA teammates in parallel**. For each QA agent (testing, security, code review):

   ```
   Spawn teammate [Agent Name] with model [model assigned in Step 2] and prompt:
   "You are [Agent Name]. Your role is [Role].

   [Execution Guidelines from the agent definition file]

   Implementation summary:
   [What was built/changed in Phase 1, files modified, key decisions]

   Your validation tasks:
   [Validation tasks assigned to this agent]

   Validate according to your specialty:
   - Testing agents: run tests, check coverage, identify edge cases
   - Security agents: review for vulnerabilities, check secure coding practices
   - Code review agents: check code quality, patterns, performance

   Report findings with severity (critical/major/minor) and suggested fixes.
   When complete, notify the lead."
   ```

3. **Collect findings**: When QA teammates go idle, review their output. Merge and deduplicate findings across all QA agents. Shut down QA teammates.

4. **Report QA results** and if critical issues were found, ask whether to:
   - Stop execution and fix issues now
   - Continue with remaining phases and address later
   - Mark issues as known and proceed

### Subagents mode (fallback)

1. **Load each agent's context**:
   - Read the agent definition
   - Review what needs to be validated/tested
   - Understand the implementation that was completed

2. **Execute validation tasks** using the Task tool (use the model assigned in Step 2 for this agent):
   - Provide context about what was implemented
   - Ask agent to validate according to their specialty:
     - **Testing agents**: Run tests, check coverage, identify edge cases
     - **Security agents**: Review for vulnerabilities, check secure coding practices
     - **Code review agents**: Check code quality, patterns, performance

3. **Collect findings**:
   - Record all issues, bugs, or improvements identified
   - Categorize by severity (critical, major, minor)
   - Track which agent reported each finding

4. **Report QA results**:
   - Summarize findings to the user
   - If critical issues found, ask whether to:
     - Stop execution and fix issues now
     - Continue with remaining phases and address later
     - Mark issues as known and proceed

## Step 6: Execute Phase 3 - Documentation

After implementation and QA:

### Agent teams mode

1. **Read each documentation agent definition** to extract the Execution Guidelines section.

2. **Spawn documentation teammates**. For each documentation agent:

   ```
   Spawn teammate [Agent Name] with model [model assigned in Step 2] and prompt:
   "You are [Agent Name]. Your role is [Role].

   [Execution Guidelines from the agent definition file]

   Implementation summary:
   [What was built/changed, files modified]

   QA findings:
   [Issues discovered during Phase 2, including severity]

   Your documentation tasks:
   [Documentation tasks assigned to this agent — API docs, README updates, user guides, etc.]

   When complete, notify the lead."
   ```

3. **Wait** for documentation teammates to finish, then shut them down.

4. **Review**: Verify all necessary docs were updated and are accurate.

### Subagents mode (fallback)

1. **Load each agent's context**:
   - Read the agent definition
   - Review what documentation is needed
   - Understand what was implemented and any QA findings

2. **Execute documentation tasks** using the Task tool (use the model assigned in Step 2 for this agent):
   - Provide full context of implementation and changes
   - Request specific documentation updates:
     - API documentation
     - README updates
     - User guides
     - Code comments (if needed)

3. **Review documentation**:
   - Check that all necessary docs were updated
   - Ensure documentation is accurate and complete

## Team Cleanup (agent teams mode only)

Before reporting results, if running in agent teams mode:

1. Ask all remaining active teammates to shut down gracefully
2. Once all teammates have exited, clean up the team: "Clean up the team"
3. Verify cleanup completed — the shared task list and team config should be removed

## Step 7: Report Results

After all phases are complete:

1. **Summarize execution**:
   ```markdown
   ## Agent Team Execution Complete

   ### Team Composition
   - [N] agents executed
   - [List of agents and their roles]

   ### Implementation Summary
   - [What was built/changed]
   - [Files modified/created]
   - [Key functionality added]

   ### Quality Assurance Results
   - **Tests**: [Pass/fail status, coverage]
   - **Security**: [Issues found, severity]
   - **Code Review**: [Quality assessment, recommendations]

   ### Issues Identified
   [List of any critical or major issues that need attention]

   ### Documentation Updates
   - [List of documentation created/updated]

   ### Success Criteria Status
   - [ ] [Criterion 1]: [Met/Not Met]
   - [ ] [Criterion 2]: [Met/Not Met]
   - [ ] [Criterion 3]: [Met/Not Met]
   ```

2. **Check success criteria**:
   - Review each success criterion from the team instructions
   - Mark each as met or not met
   - If any criteria are not met, identify what's missing

3. **Provide next steps**:
   - If all criteria met: "Team execution successful! All requirements completed."
   - If issues found: "Team execution completed with [N] issues requiring attention. Address these issues next."
   - If criteria not met: "Team execution incomplete. The following criteria were not met: [list]"

## Step 8: Follow-up Actions

Offer the user options for next steps:

```
What would you like to do next?

1. Review detailed results from a specific agent
2. Address critical issues identified during QA
3. Re-run a specific phase (if something failed)
4. Mark this work as complete
5. Generate a summary report and save to file
6. Run /review to validate the implementation
```

Handle user selection and perform requested follow-up action.

## Important Guidelines

- **Sequential execution**: Respect the execution order defined in team instructions
- **Agent context**: Always provide agents with full context and specific task assignments
- **Error handling**: If an agent fails, report the issue and ask user whether to continue
- **Communication**: Keep the user informed of progress through each phase
- **Findings tracking**: Carefully track all issues and findings from QA agents
- **Success criteria**: Always validate against the defined success criteria
- **Flexibility**: Allow users to adjust execution if needed (skip phases, re-run agents, etc.)

## Error Handling

- **Team file not found**: Provide clear error and suggest using `/generate-agent-team` first
- **Missing agents**: Warn user and offer alternatives or cancellation
- **Agent execution fails**: Report the failure, log output, and ask user how to proceed
- **Validation fails**: Report all failures clearly and offer to fix or continue
- **Dependencies missing**: Check for prerequisites before starting each phase

## Notes

- This command assumes the team instruction file was created by `/generate-agent-team`
- The team instruction file should follow the format specified in the generate-agent-team command
- Agent execution may take time - keep user informed of progress
- Save intermediate results in case execution needs to be resumed
