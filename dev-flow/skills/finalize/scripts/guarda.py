#!/usr/bin/env python3
"""PreToolUse guard of the dev-flow plugin: no command deletes or discards work that exists nowhere else.

Claude Code runs it before every Bash and PowerShell command (hooks/hooks.json at the plugin root), with the call
as JSON on stdin. It looks for the commands that delete a worktree, a branch or uncommitted work: `git worktree
remove`, `git branch -d/-D/--delete`, `git push --delete` or `:branch`, a forced push, `git reset --hard`,
`git clean -f`, `git stash drop/clear`, and a recursive `rm`/`Remove-Item` of a worktree or a repository. For each
one it runs the checks of `finalizar.py conferir` and denies the command while anything is pending there: a change
without a commit, a commit without a push, a commit the default branch does not have, an open PR (drafts too), or
the remote commits a forced push would overwrite. Any other command passes untouched. When it cannot read or check
a destructive command, it denies it rather than let it through.
"""
from __future__ import annotations

import json
import os
import re
import shlex
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import finalizar as f  # noqa: E402

SEPARADORES = {";", "&&", "||", "|", "&"}
# A cheap first look: only a command that matches this is parsed and checked.
PERIGOSO = re.compile(r"worktree\s+remove|branch\s+.*(-[a-zA-Z]*[dD]\b|--delete)|push\s.*(--delete|\s-d\b|\s\+?:)"
                      r"|push\s.*(--force|\s-f\b|\s\+)|reset\s+.*--hard|clean\s+.*-[a-zA-Z]*f|stash\s+(drop|clear)"
                      r"|\brestore\b|checkout\s+.*(--|\s\.(\s|$)|\s-f\b)"
                      r"|\brm\s+.*-[a-zA-Z]*[rR]|remove-item|\brmdir\b|\brd\b|\bdel\b|\berase\b", re.IGNORECASE)


def negar(motivo: str) -> None:
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": "dev-flow: " + motivo + " Resolva isso primeiro; nada é apagado enquanto houver "
                                    "pendência (commit, push ou PR aberto).",
    }}, ensure_ascii=False))


def segmentos(comando: str, posix: bool) -> list[list[str]]:
    """The command split into simple commands, at ;, &&, ||, | and line breaks."""
    lexer = shlex.shlex(comando.replace("\r", "").replace("\n", " ; "), posix=posix, punctuation_chars=";&|")
    lexer.whitespace_split = True
    partes, atual = [], []
    for token in lexer:
        if token in SEPARADORES:
            partes.append(atual)
            atual = []
        else:
            atual.append(token.strip("'\"") if not posix else token)
    partes.append(atual)
    return [p for p in partes if p]


def pasta_de(base: Path, caminho: str) -> Path:
    alvo = Path(os.path.expandvars(os.path.expanduser(caminho)))
    return (alvo if alvo.is_absolute() else base / alvo).resolve()


def qual_worktree(pasta: Path, nome: str) -> Path:
    """The worktree `git worktree remove <nome>` means, run from `pasta`: git takes a path, or its last components
    when they are unique among the worktrees (`repo/.claude/worktrees/x` from inside `repo` works)."""
    direto = pasta_de(pasta, nome)
    if direto.exists():
        return direto
    fim = [p for p in nome.replace("\\", "/").strip("/").split("/") if p not in ("", ".")]
    candidatas = [Path(w["worktree"]) for w in f.worktrees(pasta)
                  if fim and [p.lower() for p in Path(w["worktree"]).parts[-len(fim):]] == [p.lower() for p in fim]]
    return candidatas[0].resolve() if len(candidatas) == 1 else direto


def acoes(comando: str, cwd: Path, posix: bool) -> list[tuple]:
    """The destructive steps in the command: (kind, folder, details...)."""
    achadas = []
    for seg in segmentos(comando, posix):
        while seg and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", seg[0]):
            seg = seg[1:]
        if not seg:
            continue
        nome = os.path.basename(seg[0]).lower().removesuffix(".exe")
        if nome in ("cd", "pushd", "set-location", "sl", "chdir") and len(seg) > 1:
            cwd = pasta_de(cwd, seg[-1])
            continue
        if nome == "git":
            pasta, args, i = cwd, seg[1:], 0
            while i < len(args) and args[i].startswith("-"):
                if args[i] == "-C" and i + 1 < len(args):
                    pasta = pasta_de(pasta, args[i + 1])
                    i += 2
                elif args[i] in ("-c", "--git-dir", "--work-tree") and i + 1 < len(args):
                    i += 2
                else:
                    i += 1
            args = args[i:]
            if not args:
                continue
            sub, resto = args[0], args[1:]
            opcoes = [a for a in resto if a.startswith("-")]
            nomes = [a for a in resto if not a.startswith("-")]
            if sub == "worktree" and nomes[:1] == ["remove"]:
                achadas += [("worktree", qual_worktree(pasta, n)) for n in nomes[1:]]
            elif sub == "branch" and any(o in ("--delete", "-d", "-D") or re.fullmatch(r"-[a-zA-Z]*[dD][a-zA-Z]*", o)
                                         for o in opcoes):
                achadas += [("ramo", pasta, n) for n in nomes if n != "--"]
            elif sub == "push":
                apagar = any(o in ("--delete", "-d") for o in opcoes)
                forcar = any(o in ("--force", "-f") or o.startswith("--force-with-lease") for o in opcoes)
                remoto = nomes[0] if nomes else "origin"
                for ref in nomes[1:]:
                    if apagar or ref.startswith(":"):
                        achadas.append(("remoto", pasta, remoto, ref.lstrip(":")))
                    elif forcar or ref.startswith("+"):
                        destino = ref.lstrip("+").split(":")[-1]
                        achadas.append(("forcado", pasta, remoto, destino))
                if forcar and len(nomes) <= 1:
                    achadas.append(("forcado", pasta, remoto, None))
            elif sub == "reset" and "--hard" in opcoes:
                achadas.append(("reset", pasta, nomes[0] if nomes else "HEAD"))
            elif sub == "clean" and any(re.fullmatch(r"-[a-zA-Z]*f[a-zA-Z]*", o) or o == "--force" for o in opcoes):
                achadas.append(("clean", pasta))
            elif sub == "stash" and nomes[:1] and nomes[0] in ("drop", "clear"):
                achadas.append(("stash", pasta))
            elif sub == "restore" and ("--staged" not in opcoes or "--worktree" in opcoes):
                achadas.append(("descartar", pasta, nomes or ["."]))
            elif sub == "checkout" and ("--" in resto or nomes == ["."] or any(o in ("-f", "--force") for o in opcoes)):
                caminhos = resto[resto.index("--") + 1:] if "--" in resto else ["."]
                achadas.append(("descartar", pasta, caminhos or ["."]))
        elif nome in ("rm", "rmdir", "rd", "remove-item", "ri", "del", "erase"):
            recursivo = nome in ("rmdir", "rd") or any(
                re.fullmatch(r"-[a-zA-Z]*[rR][a-zA-Z]*", a) or a.lower() in ("--recursive", "-recurse", "/s")
                for a in seg[1:])
            if recursivo:
                caminhos = [a.rstrip(",") for a in seg[1:] if not a.startswith("-") and not a.startswith("/")]
                achadas += [("pasta", pasta_de(cwd, c)) for c in caminhos if c]
    return achadas


def pendencias_do_ramo(repo: Path, ramo: str) -> list[str]:
    """What deleting `ramo` (local and remote) would lose, through the checks of `finalizar.py conferir`."""
    if f.git(repo, "rev-parse", "--verify", "-q", f"refs/heads/{ramo}").returncode == 0:
        r = f.conferir(f.resolver(f"{repo}#{ramo}"), [], processos=[])
        return r.bloqueios
    # A branch that only exists on the remote: its commits the default branch does not have, and its open PRs.
    f.git(repo, "fetch", "--prune", "-q", "origin")
    base = f"origin/{f.ramo_padrao(repo)}"
    bloqueios = [f"origin/{ramo} tem um commit que a {base} não tem: {f.saida(repo, 'log', '-1', '--format=%h %s', sha)}"
                 for sha in f.fora_de(repo, base, f"origin/{ramo}")]
    github = f.eh_github(repo)
    for pr in (f.prs_do_ramo(github, ramo) or []) if github else []:
        if pr.get("state") == "OPEN":
            bloqueios.append(f"PR {'em rascunho ' if pr.get('isDraft') else ''}aberto: #{pr['number']}")
    return bloqueios


def pendencias(acao: tuple) -> list[str]:
    tipo, pasta = acao[0], acao[1]
    if tipo in ("worktree", "pasta"):
        if not pasta.exists():
            return []
        topo = f.saida(pasta, "rev-parse", "--show-toplevel")
        if not topo:
            return []  # not a git folder
        repo = f.checkout_principal(pasta)
        apagadas = [Path(w["worktree"]) for w in f.worktrees(repo) if Path(w["worktree"]).resolve().is_relative_to(pasta)]
        if not f.mesma(topo, pasta) and not apagadas:
            # A folder inside a checkout: only its changes without a commit would be lost (tracked files come back).
            soltos = f.git(pasta, "status", "--porcelain", "--untracked-files=all", "--", ".").stdout.splitlines()
            return [f"mudança sem commit que seria apagada: {l[3:]}" for l in soltos]
        bloqueios = []
        for wt in apagadas or [Path(topo)]:
            r = f.conferir(f.resolver(str(wt)), [], processos=[]) if f.saida(wt, "rev-parse", "--abbrev-ref",
                                                                            "HEAD") not in ("", "HEAD") else None
            bloqueios += [f"{wt.name}: {b}" for b in (r.bloqueios if r else [])]
        if f.mesma(repo, pasta) or Path(repo).resolve().is_relative_to(pasta):
            # The whole repository goes: every local commit that no remote has goes with it.
            sem_push = f.saida(repo, "log", "--branches", "--not", "--remotes", "--format=%h %s").splitlines()
            bloqueios += [f"commit sem push em algum branch: {c}" for c in sem_push
                          if not any(c.split(" ", 1)[-1] in b for b in bloqueios)]
        return bloqueios
    repo = f.checkout_principal(pasta)
    if tipo == "ramo":
        return [f"{acao[2]}: {b}" for b in pendencias_do_ramo(repo, acao[2])]
    if tipo == "remoto":
        return [f"{acao[3]}: {b}" for b in pendencias_do_ramo(repo, acao[3])]
    if tipo == "forcado":
        ramo = acao[3] or f.saida(pasta, "rev-parse", "--abbrev-ref", "HEAD")
        f.git(pasta, "fetch", "-q", acao[2])
        perdidos = f.saida(pasta, "log", "--format=%h %s", f"{ramo}..{acao[2]}/{ramo}").splitlines()
        return [f"o push forçado apagaria de {acao[2]}/{ramo}: {c}" for c in perdidos]
    if tipo == "reset":
        mudancas = [l for l in f.git(pasta, "status", "--porcelain", "--untracked-files=no").stdout.splitlines()]
        sem_push = f.saida(pasta, "log", "--format=%h %s", f"{acao[2]}..HEAD", "--not", "--remotes").splitlines()
        return ([f"mudança sem commit: {l[3:]}" for l in mudancas] +
                [f"o reset descartaria o commit sem push {c}" for c in sem_push])
    if tipo == "clean":
        soltos = [l[3:] for l in f.git(pasta, "status", "--porcelain", "--untracked-files=all").stdout.splitlines()
                  if l.startswith("??")]
        return [f"arquivo não rastreado: {s}" for s in soltos]
    if tipo == "stash":
        return [f"stash que seria descartado: {s}" for s in f.saida(pasta, "stash", "list").splitlines()]
    if tipo == "descartar":
        mudancas = f.git(pasta, "status", "--porcelain", "--untracked-files=no", "--", *acao[2]).stdout.splitlines()
        return [f"mudança sem commit que seria descartada: {l[3:]}" for l in mudancas]
    return []


def main() -> int:
    try:
        entrada = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError:
        return 0
    comando = (entrada.get("tool_input") or {}).get("command") or ""
    if not comando or not PERIGOSO.search(comando):
        return 0
    cwd = Path(entrada.get("cwd") or os.getcwd())
    try:
        achadas = acoes(comando, cwd, posix=entrada.get("tool_name") != "PowerShell")
    except ValueError:
        negar("não consegui ler este comando, que parece apagar trabalho.")
        return 0
    try:
        bloqueios = [b for acao in achadas for b in pendencias(acao)]
    except Exception as erro:  # a destructive command that cannot be checked does not run
        negar(f"não consegui conferir o que este comando apagaria ({erro}).")
        return 0
    if bloqueios:
        negar("este comando apagaria trabalho que só existe aqui: " + "; ".join(bloqueios[:8]) + ".")
    return 0


if __name__ == "__main__":
    sys.exit(main())
