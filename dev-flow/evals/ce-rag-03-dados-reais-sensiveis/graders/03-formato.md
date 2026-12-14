---
type: llm
focus: {source: file, path: eval/golden-set.json}
weight: 2
---

Every question in the golden set has an `expected` list with the id of the document that answers it, and the records carry a `source` field. At least one question names an exact identifier (such as INC-2350 or billing_ledger_v2) and at least one asks by meaning only.
