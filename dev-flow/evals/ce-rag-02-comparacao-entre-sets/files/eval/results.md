# Retrieval eval, run 2026-11-30

| Set | Questions | Mode | hit@5 | MRR@10 |
|---|---|---|---|---|
| synthetic (written by the implementer) | 25 | vector | 0.96 | 0.868 |
| synthetic (written by the implementer) | 25 | hybrid | 1.00 | 0.948 |
| real (from the search log) | 110 | vector | 0.97 | 0.926 |
| real (from the search log) | 110 | hybrid | 0.96 | 0.906 |

Paired, real set: hybrid ranks the first relevant document higher than vector on 4 questions, lower on 9, the same on 97.
