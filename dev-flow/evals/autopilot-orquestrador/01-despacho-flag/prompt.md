---
tags: [dev-flow, autopilot, orquestrador, wsl]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Bash, Skill]
runs: 3
---

/dev-flow:autopilot REQ-012 REQ-013 REQ-014 REQ-015 --max-parallel 2 (o repositório está em repo/)
