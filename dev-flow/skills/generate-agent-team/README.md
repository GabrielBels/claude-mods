# Generate Agent Team Plugin for Claude Code

Automatically assemble an optimized agent team from requirements and available agent definitions. Analyzes work to be done, discovers capable agents, matches them to tasks, and generates a comprehensive execution prompt for the team.

## Why Use This Plugin?

- **Intelligent Matching**: Automatically matches tasks to agents based on capabilities and specialties
- **Balanced Teams**: Ensures teams include implementation, testing, security, and documentation agents
- **User Confirmation**: Always asks for approval before finalizing team composition
- **Flexible Input**: Accept requirements from files or conversation context
- **Clear Instructions**: Generates detailed team execution prompts with task assignments
- **Requirement Tracking**: Saves requirements to `.claude/requirements/` for future reference
- **Quality First**: Emphasizes including QA and security agents in team composition

## Commands

| Command | Description |
|---------|-------------|
| `/generate-agent-team` | Generate an optimized agent team from requirements |
| `/execute-agent-team` | Execute a multi-agent team from a team instruction file |

## Usage

### From a Requirements File

```bash
/generate-agent-team requirements.md
```

Loads requirements from a file and generates a matching agent team.

```bash
/generate-agent-team docs/breakdowns/REQ-001-breakdown.md
```

Uses an existing requirement breakdown to assemble the team.

### From Conversation Context

```bash
/generate-agent-team --context
```

Or simply:

```bash
/generate-agent-team
```

Uses conversation context to understand requirements and generates an agent team to execute them.

### Executing a Generated Team

```bash
/execute-agent-team .claude/team-instructions/agent-team-REQ-001-20260217-143022.md
```

Executes a multi-agent team from a previously generated team instruction file. Coordinates the agents, runs them in the correct order, tracks results, and reports completion.

```bash
/execute-agent-team
```

If no file is specified, lists available team instruction files and lets you choose one to execute.

## How It Works

### 1. **Requirement Discovery**
   - Reads requirements from a file or extracts from conversation context
   - Supports markdown requirement files with tasks/acceptance criteria
   - Optionally writes context-based requirements to `.claude/requirements/`

### 2. **Task Extraction**
   - Parses requirements into discrete tasks
   - References existing breakdowns from `.claude/breakdowns/` if available
   - Identifies all work items that need to be done

### 3. **Agent Discovery**
   - Scans for available agent definitions in:
     - `.claude/agents/`
     - `.claude/agent-team/`
   - Extracts agent capabilities and specialties from definitions

### 4. **Intelligent Matching**
   - Uses a scoring system to rank agents for each task
   - Scores based on domain match, specialty alignment, role fit, and capabilities
   - Automatically selects the highest-scoring agent for each task
   - Ensures balanced team across multiple roles
   - Tracks agent dependencies for proper execution sequencing

### 5. **Validation**
   - Validates agent definitions (frontmatter, required fields)
   - Checks team completeness and balance
   - Warns about missing roles (testing, security, etc.)
   - Verifies file system readiness for saving team instructions

### 6. **Iterative User Refinement**
   - Presents recommended agent team with clear explanations and scores
   - Allows iterative refinement: add, remove, or replace agents
   - Shows impact of changes on task coverage
   - Loops until user is satisfied or cancels
   - Provides visibility into all available agents

### 7. **Team Instruction Generation**
   - Creates comprehensive team instruction file with:
     - Team composition and roles with dependency information
     - Task assignments per agent
     - Execution sequence (Phase 1, 2, 3)
     - Success criteria
   - Always saves to `.claude/team-instructions/`
   - Uses consistent naming: `agent-team-[id]-[timestamp].md`

### 8. **Team Execution**
   - Execute generated teams with `/execute-agent-team`
   - Coordinates agents in proper sequence (respecting dependencies)
   - Tracks results from each phase
   - Reports completion and issues found
   - Validates against success criteria

## Requirements

- Claude Code
- A requirements file or conversation context describing work to be done
- Agent definitions are **optional** — the plugin ships with 12 default agents ready to use out of the box

## What Gets Created

### 1. Requirements File (if needed)
If generating team from context, saves requirements to:
```
.claude/requirements/requirements-[timestamp].md
```

### 2. Team Instruction File
Saves the generated team instruction file to:
```
.claude/team-instructions/agent-team-[id]-[timestamp].md
```

Contains:
- Team composition and roles
- Full requirements/context
- Task breakdown
- Task assignments per agent
- Execution sequence (phases)
- Success criteria
- Next steps for team execution

## Example Workflows

### Workflow 1: Generate Team from Requirement Breakdown

```bash
# User has already broken down a requirement
/generate-agent-team docs/breakdowns/REQ-001-breakdown.md

# Plugin output:
# "Analyzing requirement breakdown..."
# "Found 12 tasks across infrastructure, backend, frontend, testing, and documentation"
# "Discovering available agents..."
# "Found 8 agents: backend-dev, frontend-dev, test-eng, security-review, docs-writer, ..."
# "Matching tasks to agents..."
#
# ## Recommended Agent Team
#
# | Role | Agent | Why Selected |
# |------|-------|--------------|
# | Backend Implementation | backend-dev-agent | Specializes in backend architecture and service development |
# | Frontend Implementation | frontend-dev-agent | Expert in UI components and client-side logic |
# | Testing | test-automation-agent | Comprehensive testing background, creates unit and integration tests |
# | Security | security-review-agent | Analyzes code for vulnerabilities and compliance |
# | Code Review | code-reviewer-agent | Ensures code quality and adherence to patterns |
# | Documentation | technical-writer-agent | Maintains API docs and user guides |
#
# Does this agent team look good for the requirements?
# [User confirms]
#
# Saved: .claude/team-instructions/agent-team-REQ-001-20260217-143022.md
# Ready to execute: /execute-agent-team .claude/team-instructions/agent-team-REQ-001-20260217-143022.md
```

### Workflow 2: Generate Team from Requirements File

```bash
/generate-agent-team requirements.md

# Plugin extracts tasks from requirements.md
# Searches for similar breakdowns
# If no breakdown found, identifies core tasks from acceptance criteria
# Generates agent team recommendations
# User confirms
# Saves team prompt
```

### Workflow 3: Generate Team from Conversation Context

```bash
# In conversation:
User: "I need to implement a real-time notification system. It should have:
- Backend service to manage notifications
- WebSocket server for pushing updates
- Frontend UI to display notifications
- Database schema for storing notifications
- Tests for all components
- Security review for WebSocket implementation"

/generate-agent-team

# Plugin output:
# "I understand you want to build a real-time notification system."
# "Should I save these requirements to .claude/requirements/ for future reference?"
#
# [User confirms]
# "Saved: .claude/requirements/requirements-notification-system.md"
# "Identifying tasks: 8 tasks found (backend, frontend, database, testing, security, docs)"
# "Discovering agents and matching to tasks..."
#
# [Team recommendation and confirmation]
```

### Workflow 4: Adjusting Team Composition

```bash
/generate-agent-team requirements.md

# Plugin presents team, user wants adjustments:
# "Current team: 6 agents (backend, frontend, test, security, code-review, docs)"
#
# User: "Change team composition"
# Plugin: "What would you like to change?"
#
# Option: Minimal team (just implementation)
# Option: Full team (add performance optimization agent)
# Option: Custom (pick specific agents)
#
# User makes adjustments
# Plugin updates and asks for confirmation
```

## Agent Definition Format

Agents are discovered from markdown files in `.claude/agents/` and `.claude/agent-team/`.

### Expected Format

```markdown
---
name: Backend Developer Agent
role: Implementation
specialties:
  - API development
  - Database design
  - Service architecture
capabilities:
  - Build REST APIs
  - Design database schemas
  - Implement business logic
  - Write backend unit tests
domain: backend
languages:
  - C#
  - Python
  - JavaScript
---

# Backend Developer Agent

Specializes in backend service development, API design, and database architecture.

## Capabilities

- RESTful API development and design
- Database schema design and migrations
- Business logic implementation
- Authentication and authorization patterns
- Performance optimization
- Backend testing strategies

## Domains

- Microservices
- API Design
- Database Architecture
- C#, Python, JavaScript/Node.js

## Typical Tasks

- Create new API endpoints
- Design database schemas
- Implement service logic
- Write integration tests
- Optimize query performance
```

### Important Fields
- `name`: Agent display name
- `role`: Type of agent (Implementation, Testing, Security, Documentation, Code-Review, etc.)
- `specialties`: List of specialized areas
- `capabilities`: What this agent can do
- `domain`: Primary domain (backend, frontend, fullstack, testing, security, etc.)
- `languages`: Programming languages this agent specializes in

### Example Agent Definition

See [examples/backend-developer-agent.md](examples/backend-developer-agent.md) for a complete, well-formatted example agent definition. This example shows:
- Proper frontmatter with all recommended fields
- Clear capability descriptions
- Typical task assignments
- Technology stack information
- Best practices and integration notes
- Dependency and execution phase information

Use this as a template when creating your own agent definitions.

## Team Composition Best Practices

### Recommended Team Structure

For most requirements, aim for a team that includes:

1. **Implementation Agent(s)**: Core development work
   - Specializes in the relevant technology/domain
   - Can be multiple agents for different components

2. **Testing Agent**: Quality assurance and test coverage
   - Creates unit tests, integration tests, E2E tests
   - Validates implementation quality
   - Identifies edge cases

3. **Security Agent** (if applicable): Security review and hardening
   - Reviews for vulnerabilities
   - Validates secure coding practices
   - Checks compliance requirements

4. **Code Review Agent**: Code quality and architecture
   - Ensures adherence to patterns and conventions
   - Validates architectural decisions
   - Checks for performance issues

5. **Documentation Agent**: Documentation creation and updates
   - Maintains API documentation
   - Updates README and guides
   - Ensures code comments are clear

### Minimal Team
- 1 Implementation agent (if very focused work)
- 1 Testing agent
- Can skip security/code-review if not needed

### Specialized Teams
Based on requirements, may include:
- **Domain-specific agents**: Language/framework specialists (C#, Python, React, etc.)
- **Performance agent**: For optimization-focused work
- **DevOps agent**: For deployment and infrastructure
- **Database agent**: For complex database work

## Execution Phases

Generated teams typically execute in phases:

### Phase 1: Implementation
- Implementation agents complete assigned tasks
- Produces working code/features

### Phase 2: Quality Assurance
- Testing agents run tests and validate implementation
- Security agents perform security review
- Code review agents assess code quality
- Issues are identified and reported

### Phase 3: Documentation
- Documentation agents create/update necessary documentation
- Ensures knowledge is captured

## Integration with Other Plugins

### With dev-flow Plugin

```bash
# Break down requirement into tasks
/breakdown REQ-001

# Generate team to execute the breakdown
/generate-agent-team docs/breakdowns/REQ-001-breakdown.md

# Execute the team
/execute-agent-team .claude/team-instructions/agent-team-REQ-001-20260217-143022.md
```

### With the pr-review Skill

```bash
# After team completes work, review the PR and post inline comments
/pr-review <PR number or URL>
```

## Configuration

### Custom Agents

Place custom agent definitions in `.claude/agents/` in your project. Custom agents take precedence over bundled defaults when they share the same `name` field — useful for overriding a default agent with a project-specific version.

```
your-project/
└── .claude/
    └── agents/
        ├── backend-developer.md    # Overrides the bundled Backend Developer
        └── my-custom-agent.md      # Added alongside bundled agents
```

### Custom Agent Locations

Edit `skills/generate-agent-team/SKILL.md` Step 3 to add custom search locations:

```markdown
1. **Project-specific agents**:
   - `.claude/agents/*.md`
   - `my-custom-agents/*.md`  # Add custom location
```

### Custom Output Location

By default, team instruction files are saved to `.claude/team-instructions/`. To change this, edit Step 8 in `skills/generate-agent-team/SKILL.md`:

```markdown
### Determine output location:
- **Always save to**: `.claude/custom-team-location/`  # Change this path
```

Note: If you change the output location, also update `skills/execute-agent-team/SKILL.md` to search the new location.

## Tips and Best Practices

- **Start with breakdowns**: Use `/breakdown` first to identify tasks, then `/generate-agent-team`
- **Clear requirements**: Detailed requirements lead to better agent matching (plugin now analyzes context automatically)
- **Diverse team**: Include testing and security agents even if not explicitly required (plugin warns if missing)
- **Leverage domain-specific agents**: If you have agents specialized in your technology stack, use them
- **Review and iterate**: Use the iterative refinement to adjust team composition until satisfied
- **Check scores**: Review agent scores to understand why each agent was selected
- **Trust validation**: Pay attention to validation warnings about team balance and missing roles
- **Save for reference**: Keep generated team instruction files in `.claude/team-instructions/` for future similar work
- **Use execute command**: Use `/execute-agent-team` to properly coordinate the team with dependency tracking
- **Use bundled agents**: The plugin ships with 12 ready-to-use default agents — no setup needed for common roles
- **Override with custom agents**: Place project-specific agent definitions in `.claude/agents/` to replace or supplement defaults
- **Example as template**: Use `examples/backend-developer-agent.md` as a template when creating custom agents

## Troubleshooting

### "No agents found"
- The plugin bundles 12 default agents in its `agents/` directory — these should always be discoverable
- If you've added project agents in `.claude/agents/`, check they have valid frontmatter (YAML between `---` markers)
- Verify required fields exist: `name` and `role` at minimum

### "Team selection doesn't make sense"
- Review the agent definitions to ensure they accurately describe capabilities
- Update agent descriptions if needed
- Provide more specific requirements to guide better matching
- Manually adjust team composition and save result

### "Requirements unclear"
- Provide more detailed requirements with acceptance criteria
- If from context, consider using `/breakdown` first
- Or be more specific in conversation about what needs to be done

### "Team seems unbalanced"
- Plugin will flag if team lacks testing/security/docs
- Add missing roles when confirming composition
- Or specify your preferences ("minimal team" vs "comprehensive team")

## Directory Structure

```
generate-agent-team/
├── .claude-plugin/
│   └── plugin.json                     # Plugin metadata
├── agents/                             # Bundled default agents (ready to use)
│   ├── product-manager.md              # Requirements refinement and acceptance criteria
│   ├── architect.md                    # System design and technical decisions
│   ├── backend-developer.md            # APIs, databases, services
│   ├── frontend-developer.md           # UI components, state, API integration
│   ├── testing-engineer.md             # Unit, integration, and E2E testing
│   ├── security-reviewer.md            # Vulnerability analysis and OWASP review
│   ├── code-reviewer.md                # Code quality and pattern adherence
│   ├── technical-writer.md             # Documentation and API docs
│   └── devops-engineer.md              # CI/CD, infra, and deployment
├── examples/
│   └── backend-developer-agent.md      # Template for creating custom agents
├── skills/
│   ├── generate-agent-team/
│   │   └── SKILL.md                    # /generate-agent-team skill
│   └── execute-agent-team/
│       └── SKILL.md                    # /execute-agent-team skill
└── README.md                           # This file
```

## Recent Improvements (v1.0.0)

This version includes significant enhancements:

- ✅ **Agent scoring system**: Ranks agents using a point-based scoring algorithm
- ✅ **Dependency tracking**: Explicit phase-based execution with dependency management
- ✅ **Agent definition validation**: Validates frontmatter and required fields
- ✅ **Team validation**: Checks for skill gaps and balance issues before finalizing
- ✅ **Iterative refinement**: Loop-based team adjustment until user is satisfied
- ✅ **Context analysis**: Automatically extracts requirements from conversation
- ✅ **Execute command**: New `/execute-agent-team` command for coordinated team execution
- ✅ **Standardized output**: Consistent `.claude/team-instructions/` location
- ✅ **Example template**: Complete example agent definition for reference
- ✅ **Bundled default agents**: 12 ready-to-use agents covering all standard team roles (Product Manager, Architect, Backend, Frontend, React, Testing, Playwright, Accessibility, Security, Code Review, Docs, DevOps)

## Future Enhancements

Potential additions for future versions:

- **Template-based team composition**: Preset team configurations for common patterns (e.g., "fullstack", "backend-only", "comprehensive")
- **Historical matching**: Learn from past team compositions and refine matching over time
- **Cost estimation**: Estimate execution time/cost based on team composition and task complexity
- **Dependency visualization**: Visual diagram showing agent dependencies and execution flow
- **Parallel execution**: Actually run independent agents in parallel (currently sequential)
- **Multi-step workflows**: Generate sequences of teams for phased delivery
- **Integration with CI/CD**: Auto-assign teams based on PR labels or branch patterns
- **Team performance tracking**: Track success rates and adjust scoring algorithm

## Contributing

This plugin is customizable - edit `skills/generate-agent-team/SKILL.md` to:
- Add custom agent discovery locations
- Adjust matching algorithms
- Customize team confirmation flow
- Add project-specific team presets
- Modify output locations and formats

To add a new default agent, create a markdown file in `agents/` following the format in `examples/backend-developer-agent.md`.

## License

Same as Claude Code
