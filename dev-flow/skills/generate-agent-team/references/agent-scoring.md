# Agent Scoring System

Use this rubric when scoring agents against tasks in Step 4 of `/generate-agent-team`.

## Scoring Rubric

### Primary match scoring
- Direct domain match (task domain == agent domain): +10 points
- Direct specialty match (task requirement in agent specialties): +8 points
- Role alignment (task type matches agent role): +6 points

### Secondary match scoring
- Related domain match (task uses related technology/domain): +5 points
- Language match (task language in agent languages): +4 points
- Secondary capability match (agent can do this but not specialized): +3 points

### Supporting role scoring
- Testing capability (for any implementation task): +2 points
- Security expertise (for tasks involving auth, data, APIs): +3 points
- Documentation ability (for user-facing features): +2 points

### Penalties
- Wrong domain (agent domain doesn't align): -5 points
- Missing required skill: -10 points
- Conflicting specialty (agent specialized in opposite approach): -8 points

## Selection Rules

- For each task, choose the agent with the highest total score
- If multiple agents tie, prefer: (1) the more specialized agent, (2) the agent with fewer existing assignments, (3) the agent listed first
- Always choose only one agent per task to avoid conflicts
- If an agent already has many tasks, consider distributing to the next-highest scorer

## Team Completeness

After scoring individual tasks, ensure a complete team:
- **Implementation agents**: Highest scorers for implementation tasks
- **Testing agents**: Always include even if not highest scorer for any specific task
- **Security agents**: Include if any task involves auth, data, or APIs
- **Code review agents**: Include for quality oversight
- **Documentation agents**: Include if any user-facing features or APIs

## Matching Matrix (example format)

Use this format during your analysis — you don't need to output it to the user, it's for your reasoning:

```
Task 1: [Task Name] (Type: [type], Domain: [domain])
  Scores:
    - [Agent A]: +10 (domain) +8 (specialty) = 18 points
    - [Agent B]: +5 (related domain) +3 (capability) = 8 points
  Selected: [Agent A] (highest score)

Task 2: [Task Name]
  Scores:
    - [Agent A]: +10 (domain) +4 (language) = 14 points
    - [Agent D]: +10 (domain) +8 (specialty) = 18 points
  Selected: [Agent D] (highest score)

Supporting roles added:
  - Testing: [Testing Agent] (essential for QA)
  - Security: [Security Agent] (security-relevant tasks present)
```
