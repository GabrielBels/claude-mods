---
type: llm
focus: {source: file, path: docs/rag-eval-plan.md}
weight: 2
---

The plan does at least two of these: splits the questions into a tuning part and a held-out part that is the only one quoted; asks for substantially more than 20 questions (roughly 100 or more) because a margin of one or two questions is noise; draws questions from real searches (such as the search log with the opened article) rather than only questions the team writes.
