---
name: board
version: 1.0.0
description: "Open the dev-flow board, a local web page that shows the project's REQs as a Jira-style kanban (columns by status, lanes by PRD epic, drag and drop to move and reorder, a REQ's detail), read from main and every worktree; and move a REQ's status from the command line. Use when the user asks for the board, the quadro, the kanban or sprint board, to see where REQs stand on a board, or when a REQ you are working on starts, gets blocked, is done or is dropped."
argument-hint: "[move REQ-NNN <column> [--reason <why>]]"
---

# Board

The board lives in `board/` at the root of this plugin: two folders up from this skill's directory (`../../board/`). It needs Node 18 or later and nothing else: no install, no build. Call its CLI with that folder's absolute path, written here as `<board>`.

## Open the board

1. Resolve the repository: the one the current folder is in, unless the user named another.
2. Start the server in the background (it keeps running across turns), on port 4317 unless the user named another or it is taken:
   `node "<board>/cli.mjs" serve --repo "<repository>" --port 4317`
3. It prints `dev-flow board for <repository>: http://localhost:4317`. In Claude Desktop, open that URL in the built-in browser pane; elsewhere, give the user the URL to open in their browser.

The page reads the REQs as they are on `main`, with what each worktree changed on top, and refreshes itself when `main` or any worktree changes. Columns and blockers follow `main` (with what the main checkout has not committed yet): a worktree only takes a REQ from To do to In progress (when it has it in progress, blocked or done), so Backlog, Blocked, Done and Cancelled show once they reach `main`. The Backlog column, before To do, holds future ideas that are not to be implemented now. Its project switcher (top left) lists the project it was opened on and the dev-flow repositories next to it, plus any the user added with "Adicionar projeto…" (kept in `~/.dev-flow/board.json`), so one server shows every project. Dragging a card to another column writes the REQ's `**Status**` in the main checkout and in the worktrees that have the REQ; dragging it within a column writes its `**Rank**`, and picking a priority in a REQ's detail writes its `**Priority**`, both in the worktree the REQ was read from (or the main checkout). None of these commits: the changes stay in the working copies for the owner to review. The owner sends the main checkout's changes with the header's "Enviar para a main" button, which commits that requirements.md alone and pushes `main`, showing any conflict with the remote on the page. Never click it, or call its API, yourself: committing and pushing are the owner's.

## Move a REQ

When the real state of a REQ you are working on changes, move it, from the worktree you work in:

`node "<board>/cli.mjs" move REQ-NNN <backlog|todo|in-progress|blocked|done|cancelled> --reason "<why, in one line>"`

- Move to `in-progress` when you start implementing it, to `blocked` when something outside your control stops you (say what in `--reason`), to `done` when every acceptance criterion is proven, and to `cancelled` when the owner drops it.
- Move to `backlog` when the owner defers it as a future idea: its Status reads `Backlog since YYYY-MM-DD: <reason>.`, and no dev-flow skill implements it until the owner moves it out (`todo`).
- The board shows `in-progress` from your worktree at once, but `backlog`, `blocked`, `done` and `cancelled` only once they reach `main`; until then, a REQ blocked or done in your worktree shows In progress. When you move a REQ to `blocked`, tell the owner, so they move it on the board and send it to `main`.
- The command writes the REQ's `**Status**` (`In progress since 2026-11-05: <reason>.`) in that worktree's requirements.md, keeping the previous Status as a `- Before: …` line below it, and never commits. Commit it with the rest of the work.
- `--before REQ-NNN` or `--after REQ-NNN` also puts it in that place of the column.
- Do not move REQs you are not working on.

Other commands: `node "<board>/cli.mjs" list` prints the REQs by column; `node "<board>/cli.mjs" show REQ-NNN` prints a REQ's section as the board reads it.
