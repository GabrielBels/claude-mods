---
name: progress
version: 2.0.0
description: "Show where the project's REQs stand and what to do next: the REQs to implement next, in the order the user picks (ascending number, board rank, priority first, or unblocks the most); the waves of REQs that can run in parallel, with what blocks each one; and the REQs that look done but are not marked right in requirements.md (no Status, Status out of format, open boxes, work that landed on main while the REQ is still open), with the option to fix the marking in a worktree before the next wave starts. Reads requirements.md, breakdowns and main's history the way the dev-flow board does."
argument-hint: "[REQ-ID] [--ordem numero|rank|prioridade|desbloqueio]"
disable-model-invocation: true
---

# Progress

Answer three questions about the project's REQs, read from `main` and its worktrees the way the dev-flow board
reads them:

1. **What comes next**: the REQs that can start now, in the order the user picks.
2. **What runs in parallel**: the waves of REQs. Only dependencies between REQs keep two of them apart; two
   REQs that touch the same files can still run in parallel, and the report warns that the second to merge
   rebases.
3. **What is done but marked wrong**: REQs whose `requirements.md` entry (or breakdown) does not match their
   real state, with the option to fix them before the next wave starts.

Write the report in the language the user writes in. Nothing is written until the user accepts a fix
(Step 5).

## Arguments

- **No REQ**: the whole report.
- **`REQ-NNN`**: the single-REQ view (Step 6).
- **`--ordem <numero|rank|prioridade|desbloqueio>`** (or the same idea in words, like "por prioridade" or
  "o que desbloqueia mais"): the order inside each wave. When the request names none, ask before running
  (Step 1): the user picks the order each time.

## Step 1: Pick the order

When the request does not name an order, ask one question (AskUserQuestion when available) offering the four,
each in one line, and wait for the answer:

| Order | `--ordem` | What decides |
|---|---|---|
| Ascending number | `numero` | REQ-161 before REQ-173 |
| Board rank | `rank` | the order the owner dragged the cards into (`**Rank**`), then priority |
| Priority first | `prioridade` | High, Medium, Low, then rank |
| Unblocks the most | `desbloqueio` | the REQ the most open REQs wait for, directly or not, then rank |

Every tie ends in the REQ number.

## Step 2: Run the script

The script is `scripts/progresso.mjs` in this skill's folder; call it with that file's absolute path, written
here as `<progress>`. It needs Node 18 or later and git, and reuses the board's reader (`board/lib/` at the
plugin root, two folders up from this skill), so a REQ sits in the same column on the board and in this
report. From the project's repository (the main checkout or any worktree of it):

```bash
node "<progress>" --ordem <order>
```

It prints JSON and writes nothing:

- `totais`: REQs per column (`backlog`, `afazer`, `andamento`, `bloqueado`, `concluido`, `cancelado`). A REQ
  in Backlog is a future idea, not to be implemented now: it is only counted here. It is in no list below, and a
  REQ that waits for it has no wave (`semOnda`, with `motivo` saying the Backlog).
- `proximos`: the REQs of wave 1 that can start now (approved breakdown), in the chosen order.
- `ondas`: wave 1 can start now; wave n waits only for REQs of earlier waves. Each wave has `emAndamento`
  (REQs already being worked; they hold the wave, so what they block lands in the next one), `reqs` (to start,
  in order: `pronto` says the breakdown is approved, `bloqueadores` what it waits for and where that came
  from, `desbloqueia` the open REQs waiting for it) and `sobreposicoes` (pairs whose breakdowns name the same
  files, or that both add a migration).
- `semOnda`: REQs blocked by something outside the board (Status blocked or on hold with no open REQ to wait
  for, or a blocker missing from requirements.md) and what waits for them, with `motivo`. `ciclos`:
  dependency cycles, which also leave their REQs without a wave.
- `precisamDeBreakdownAprovado`: open REQs without an approved breakdown (`> Status: Approved`).
- `marcacao`: the marking problems (Step 4).

Blockers come from the REQ's `**Blocked by**` in requirements.md, the `Blocked by …` of its breakdown's
`> Next action`, and the `**Blocks**` lines of other breakdowns. Only for a breakdown without the
durable-state header does the script read the prose of its `**Blocked by**` line (source
`breakdown (Blocked by)`). For each such blocker that is still open, read that sentence in the breakdown; when
it does not say the REQ waits for that one (it names it for context, or says it is not a blocker), run the
script again with `--ignorar <REQ>:<blocker>` and say so in the report.

## Step 3: The report

Lead with the next REQs, then the waves, then the marking. One line per REQ; tables only where columns help.
This shape, with headings in the user's language:

```markdown
## Progresso — <repository> (main @ <short commit>) · ordem: <order>

**REQs**: <N> — <done> concluídos | <in progress> em andamento | <blocked> bloqueados | <to do> a fazer | <backlog> no backlog | <cancelled> cancelados

### Próximos a implementar
1. **REQ-173** — Dashboard opens on totals (High, rank 180)
2. **REQ-168** — Alert for each overdue invoice (Medium, rank 190) · libera REQ-166

### Ondas
**Onda 1 — pode começar agora, em paralelo**
| REQ | Título | Prioridade | Rank | Breakdown | Libera |
|---|---|---|---|---|---|
| REQ-173 | Dashboard opens on totals | High | 180 | aprovado | — |
| REQ-168 | Alert for each overdue invoice | Medium | 190 | aprovado | REQ-166 |
Já em andamento nesta onda: REQ-134 (10/11 critérios).
⚠ Mesmos arquivos: REQ-173 × REQ-174 — `Pages/Index.cshtml`, `pt-BR.json`. Podem rodar juntos; o segundo a mergear faz rebase.

**Onda 2 — depois de REQ-168**
| REQ | Título | Prioridade | Rank | Breakdown | Espera |
|---|---|---|---|---|---|
| REQ-166 | Recurso response deadlines | Medium | 200 | aprovado | REQ-168 |

**Sem onda**: REQ-153 — bloqueado fora do board: "On hold since 2026-10-20, waiting for the clinic's unit data".
**Precisam de breakdown aprovado**: REQ-153.

### Em andamento
- REQ-134 — End-to-End Flow Catalog (10/11 critérios) · <worktree branch, when there is one>

### Concluídos com marcação a corrigir
<the groups of Step 4>
```

When no REQ can start now, say why in place of the list ("todos os REQs abertos esperam REQ-168"). Leave out
any other empty section; "Concluídos com marcação a corrigir" says "nenhum" when the marking is right. Name
the blocker of every REQ outside wave 1. When an overlap is a migration on both sides, say both add a
migration and the second to merge regenerates it. When a REQ has an agent-team instruction file
(`.claude/team-instructions/agent-team-*.md` naming it), add the file to its line.

## Step 4: Done but marked wrong

Show every REQ number of every kind, grouped, with its count; never "and N more". The kinds in `marcacao`:

| Kind | Meaning | Fix |
|---|---|---|
| `semStatus` | every box checked, no `**Status**` line | mechanical: `Completed on <date>` |
| `foraDoFormato` | a Status the board reads but did not write (`Done — …`, `Merged on …`, `Open on …`, `On hold since …`) | mechanical: the same column in the board's format, the old text kept as `- Before: …` |
| `breakdownComCaixasAbertas` | done, and its breakdown still has open boxes outside the owner's sections (owner operations, release, follow-ups); `abertas` counts every open box, `corrigiveis` the ones a fix checks | mechanical: check the `corrigiveis` boxes |
| `concluidoComCaixasAbertas` | the Status says done, some criteria are unchecked | the owner decides: prove and check them, or reopen the REQ |
| `caixasCompletasStatusAberto` | every box checked, the Status says to do, in progress or blocked | the owner decides: move it to done, or uncheck what is not proven |
| `talvezConcluido` | still open, but a merge or PR that cites it landed on main (`data`, `assunto`) | the owner decides: check its criteria and move it, or it was one phase of the REQ |
| `divergencias` | a worktree has it in another column than main | none: it settles when that branch merges |

List the mechanical kinds first, then the ones that need the owner, each with the board command that would
apply the likely decision (`node "<plugin>/board/cli.mjs" move REQ-NNN done --reason "…"`).

## Step 5: Offer to fix before the next wave

When there is any mechanical problem, end the report with one question: fix the marking before starting the
next wave? Offer: everything mechanical; only the Status lines; not now. The user may also name REQs.
Nothing that needs the owner's decision is fixed this way.

When the user accepts:

1. Create a worktree on its own branch from an updated `main` (for example `chore/marcacao-reqs-<YYYY-MM-DD>`),
   following the project's worktree rules in `AGENTS.md`. The main checkout stays untouched.
2. Run the fix there:
   `node "<progress>" corrigir --pasta "<worktree>" --tipos <sem-status,fora-do-formato,breakdown> [--ids REQ-1,REQ-2]`.
   It refuses a folder on `main` or `master`, writes only requirements.md and the breakdowns, and prints one
   line per change. A Status takes its date from the old Status, else from the newest commit on main that
   cites the REQ, else today, and then says the date is unknown.
3. Show `git diff --stat` and a few of the new Status lines, run the report again in the worktree to confirm
   the fixed kinds are empty, and commit (`docs(requirements): sync REQ markings`).
4. Ask before pushing or opening the PR: both reach outside the machine.

## Step 6: Single-REQ view

For `REQ-NNN`, run the script as in Step 2 and show for that REQ: title, column, Status, priority, rank,
criteria (`node "<plugin>/board/cli.mjs" show REQ-NNN` prints its section), its breakdown (file, `Status`,
`Next action`), what blocks it and the column of each blocker, its wave (or why it has none), the REQs that
wait for it, the files it shares with the REQs of its wave, its own marking problems, and one next step
(approve the breakdown, wait for REQ-X, run `dev-flow:define-goal REQ-NNN`, fix the Status; for a REQ in
Backlog, the only next step is the owner taking it out, if they want it implemented).

## Guidelines

- **Read-only until a fix is accepted.** The report writes nothing; the fix writes only in its worktree.
- **Fast.** Read the script's JSON and the breakdown sentences Step 2 asks for, nothing else.
- **Main is the truth.** The script reads `main` plus its worktrees like the board does; a REQ worked in a
  worktree shows as in progress. Do not infer a state the artifacts do not show.
- **Every number, no padding.** The user wants every REQ of every marking kind, and nothing they did not ask
  for: no recap of the method, no list of what was read.
