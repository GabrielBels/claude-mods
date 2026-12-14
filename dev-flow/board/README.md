# dev-flow board

A Jira-style kanban for a dev-flow project, as a local web page: the REQs of `requirements.md` in columns by status (Backlog, for future ideas that are not to be implemented now, comes before To do), lanes by PRD epic, drag and drop to move a REQ to another column (its `**Status**`) or to reorder it within one (its `**Rank**`), and a REQ's detail, where its status and its `**Priority**` can be changed. It reads the REQs as they are on `main`, with what each worktree changed on top, flags a REQ whose status differs between worktrees, and refreshes when any of them changes. Columns and blockers follow `main` (with what the main checkout has not committed yet): a worktree only takes a REQ from To do to In progress (when it has it in progress, blocked or done), so Backlog, Blocked, Done and Cancelled show once they reach `main` (a REQ that only a worktree has, written in Backlog, shows there at once), and a blocker stops showing on the card once the REQs it names are done or cancelled there. Moving a card writes its Status in the main checkout and in the worktrees that have the REQ. It commits only when the owner sends: the header's "Enviar para a main" button commits the main checkout's requirements.md, and nothing else, and pushes `main`; when `main` moved on the remote, the commit goes on top of it, and a conflict on the same lines is shown on the page for the owner to pick what stays (see `lib/envio.mjs`). Changes written in a worktree go with its branch.

Node 18 or later, no dependencies and no build.

```bash
node cli.mjs serve --repo <repository> [--port 4317]      # the board on http://localhost:4317
node cli.mjs list  [--repo <repository>] [--json]          # the REQs by column
node cli.mjs show  REQ-NNN [--repo <repository>]           # a REQ's section
node cli.mjs move  REQ-NNN <backlog|todo|in-progress|blocked|done|cancelled> [--reason "<why>"] [--before REQ-NNN | --after REQ-NNN]
```

One server shows several projects: its switcher lists the repository it was opened on, the dev-flow repositories next to it (siblings whose `main` has a requirements.md), and the ones added through the page, kept in `~/.dev-flow/board.json`.

`move` writes in the worktree it runs in (or the main checkout outside one), which is how agents keep the board current: see `skills/board/SKILL.md`. The server only answers on localhost and only takes writes as JSON.

To try it without a real project: `node test/exemplo.mjs <empty folder>` creates a repository with invented REQs, PRDs and a worktree. Tests: `node --test test/envio.test.mjs test/repositorio.test.mjs test/requisitos.test.mjs test/servidor.test.mjs`.

| Path | What it is |
|---|---|
| `cli.mjs` | The command line: serve, list, show, move |
| `lib/requisitos.mjs` | Reads REQ entries and writes their Status and Rank (`skills/_shared/requirements-format.md`) |
| `lib/prds.mjs` | Reads feature PRDs, the epics of the REQs that cite them |
| `lib/repositorio.mjs` | `main`, the worktrees on top of it, divergences, and the writes that move and reorder |
| `lib/envio.mjs` | Sends the board's changes to main: commit, push, and the conflict when main moved |
| `lib/projetos.mjs` | The projects the server knows: registered ones and their dev-flow siblings |
| `lib/servidor.mjs` | The local server: the page and its JSON API |
| `web/` | The page: plain HTML, CSS and JavaScript |
