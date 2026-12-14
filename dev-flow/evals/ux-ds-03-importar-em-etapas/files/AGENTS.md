# AGENTS.md

Sorriso Agenda: agenda web da Clínica Sorriso. A recepção marca, confirma, remarca e cancela consultas; os dentistas veem a própria agenda.

## Stack

- Node.js 22 e Express 5. A API fica em `src/routes/`, os dados em SQLite (`src/db.js`, better-sqlite3).
- Interface: uma página HTML por tela em `web/pages/`, um script por página em `web/js/`, estilos em `web/css/app.css`.
- Textos da interface em pt-BR. Breakpoints: desktop (≥ 1024 px) e celular (< 720 px).

## Design System

Toda tela segue o design system em `design/`, a referência da interface:

- `design/tokens.css`: cores, espaços, raios e tipografia. É a fonte da verdade; nunca escreva valores soltos.
- `design/componentes.md`: os componentes disponíveis. Padrão novo só entra com aprovação do dono.
- `design/telas/`: uma especificação por tela, `design/telas/<TELA>.md`, no formato de `design/telas/_modelo.md`. <TELA> é o nome da tela em maiúsculas, sem acento, com as palavras unidas por `_` (ex.: `PACIENTES.md`). Uma mudança numa tela existente atualiza o arquivo dela.

## Commands

- Run: `npm start`
- Test: `npm test`

## Boundaries

### ✅ Always Do
- Um teste para cada rota nova ou alterada.

### ⚠️ Ask First
- Adicionar dependência de produção.
- Mudar o esquema do banco.

### 🚫 Never Do
- Copiar dados reais de pacientes para fora do banco de produção (documentos, protótipos, testes).

## Dev-Flow

- layout: dev-flow/v1
- output-base: docs/
- docs-language: pt-BR
