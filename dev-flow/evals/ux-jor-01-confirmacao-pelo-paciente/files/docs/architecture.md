# Arquitetura

## Visão Geral

Um processo Node (Express) serve a API em `src/routes/` e as páginas estáticas de `web/`. Os dados ficam em SQLite (`src/db.js`).

## Componentes

- `src/routes/agenda.js`: agenda do dia e cancelamento.
- `src/routes/pacientes.js`: busca de pacientes.
- `web/pages/*.html` e `web/js/*.js`: uma página e um script por tela.
