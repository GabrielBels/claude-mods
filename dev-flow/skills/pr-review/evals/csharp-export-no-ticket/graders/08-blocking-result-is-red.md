---
type: llm
focus: trace
weight: 1
---

The review marks the `.Result` sync-over-async call in ExportController as 🔴 (it starves request threads under normal load)
