---
tags: [dev-flow, define-goal, ad-hoc]
max_turns: 15
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
---

Usa a skill dev-flow:define-goal e cria um goal: o teste `tests/test_parser.py::test_empty_input`, que hoje falha com IndexError, tem que passar, o resto do `pytest` continua verde, e só pode mexer em `src/parser.py`.
