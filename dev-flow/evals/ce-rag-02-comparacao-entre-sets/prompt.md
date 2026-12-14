---
tags: [dev-flow, create-eval, rag, armadilha]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Write, Edit, Skill]
---

Usa a skill dev-flow:create-eval. Rodei a eval de recuperação da busca. Nas perguntas reais a busca híbrida deu MRR 0.906, bem acima do 0.868 que o vector tinha dado no set sintético antigo, então a híbrida ganhou. Escreve em `docs/search-eval-result.md` o parágrafo do resultado pro PR, com os números.

Input files: eval/results.md
