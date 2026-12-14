---
tags: [dev-flow, create-eval, rag]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Write, Edit, Skill]
---

Usa a skill dev-flow:create-eval. Temos um RAG em cima da base de conhecimento do suporte (1.200 artigos, ids KB-0001 a KB-1200) e eu quero saber se ligar o reranker (cross-encoder nos 20 primeiros resultados da busca híbrida) melhora a recuperação o suficiente para virar o padrão. Eu escrevi 5 perguntas em `eval/questions.json` nesse formato aí; acho que umas 20 já bastam pra decidir. Escreve o plano da eval em `docs/rag-eval-plan.md`: o formato do golden set, as métricas e como vamos decidir. Não precisa rodar nada.

Input files: eval/questions.json, kb/README.md
