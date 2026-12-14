#!/usr/bin/env python3
"""Check and clean up the git work a session leaves behind (the dev-flow:finalize script).

Usage:
    python finalizar.py conferir ALVO... [--req REQ-012 ...] [--json] [--sem-buscar]
    python finalizar.py limpar   ALVO... [--req REQ-012 ...] [--json]

ALVO is a worktree folder, or `<repository folder>#<branch>` for a branch with no worktree of its own.

`conferir` only reads (it fetches the remote first, unless `--sem-buscar`). For each target it reports, as blockers,
what deleting it would lose: changes without a commit (untracked files included), commits without a push, commits
the default branch does not have, open PRs (drafts too) and processes running from the worktree. As notes that do
not block the cleanup, it reports stashes made on the branch and the REQs whose Status or acceptance boxes on the
default branch do not match a merged branch. `limpar` checks again and, only when no target has a blocker, updates
the main checkout with a fast-forward pull and deletes every target's worktree, local branch and remote branch:
while anything is pending in any target, it deletes nothing at all. It never forces anything that could lose work:
a worktree with changes is not removed, the default branch is never deleted, and a branch is force-deleted only when
every one of its commits is proven to be on the default branch (a squash or rebase merge).

Exit code: 0 when every target is ready (or was cleaned), 1 when at least one is not, 2 for a usage error.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path

REQUISITOS = ("docs/requirements.md", "requirements.md", ".claude/requirements.md")
REQ_NO_RAMO = re.compile(r"req-(\d+[a-z]?)", re.IGNORECASE)
CABECALHO_REQ = re.compile(r"^##\s+\[(REQ-[0-9A-Za-z]+)\]\s*(.*?)\s*$")
FIM_DE_SECAO = re.compile(r"^#{1,2}\s")
CAIXA = re.compile(r"^\s*[-*]\s+\[([ xX])\]")
STATUS = re.compile(r"^\*\*Status\*\*\s*:\s*(.*?)\s*$")
# The same reading of a Status as the dev-flow board's (board/lib/requisitos.mjs).
SITUACOES = (
    ("concluido", re.compile(r"^\**\s*(completed?\b|done\b|resolved\b|delivered\b|conclu)", re.IGNORECASE)),
    ("backlog", re.compile(r"^\**\s*backlog\b", re.IGNORECASE)),
    ("andamento", re.compile(r"^\**\s*(in progress|em andamento|implemented|implementad|partial)", re.IGNORECASE)),
    ("bloqueado", re.compile(r"^\**\s*(blocked|bloquead|on hold|em espera)", re.IGNORECASE)),
    ("cancelado", re.compile(r"^\**\s*cancel", re.IGNORECASE)),
    ("afazer", re.compile(r"^\**\s*(to do\b|todo\b|a fazer\b|not started)", re.IGNORECASE)),
)
NOMES = {"concluido": "concluído", "andamento": "em andamento", "bloqueado": "bloqueado", "cancelado": "cancelado",
         "afazer": "a fazer", "backlog": "no backlog"}


def rodar(args: list[str], cwd: Path | None = None) -> subprocess.CompletedProcess:
    """Runs a command with no terminal to prompt on (a push that needs a password fails instead of hanging)."""
    return subprocess.run(args, cwd=str(cwd) if cwd else None, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})


def git(pasta: Path, *args: str) -> subprocess.CompletedProcess:
    return rodar(["git", "-C", str(pasta), *args])


def saida(pasta: Path, *args: str) -> str:
    feito = git(pasta, *args)
    return feito.stdout.strip() if feito.returncode == 0 else ""


def mesma(a: Path | str, b: Path | str) -> bool:
    return os.path.normcase(os.path.normpath(str(a))) == os.path.normcase(os.path.normpath(str(b)))


@dataclass
class Alvo:
    spec: str
    repo: Path
    ramo: str
    pasta: Path | None  # the worktree, or None for a branch without one


@dataclass
class Resultado:
    alvo: str
    repo: str
    ramo: str
    worktree: str | None
    bloqueios: list[str] = field(default_factory=list)
    avisos: list[str] = field(default_factory=list)
    reqs: list[dict] = field(default_factory=list)
    mergeado: str | None = None  # "ancestral", "equivalente" or None
    ramo_remoto: bool = False
    padrao: bool = False  # the target is the default branch itself: nothing of it is deleted
    acoes: list[str] = field(default_factory=list)

    @property
    def pronto(self) -> bool:
        return not self.bloqueios


def worktrees(repo: Path) -> list[dict[str, str]]:
    blocos, bloco = [], {}
    for linha in saida(repo, "worktree", "list", "--porcelain").splitlines() + [""]:
        if linha == "":
            if bloco:
                blocos.append(bloco)
            bloco = {}
        else:
            chave, _, valor = linha.partition(" ")
            bloco[chave] = valor
    return blocos


def checkout_principal(pasta: Path) -> Path:
    """The main checkout of the repository `pasta` is in: the first entry of `git worktree list`."""
    lista = worktrees(pasta)
    if not lista:
        raise SystemExit(f"{pasta} não está num repositório git.")
    return Path(lista[0]["worktree"])


def resolver(spec: str) -> Alvo:
    """A target as given: a worktree folder, or `<repository>#<branch>`."""
    if "#" in spec:
        caminho, ramo = spec.rsplit("#", 1)
        repo = checkout_principal(Path(caminho).resolve())
        pasta = next((Path(w["worktree"]) for w in worktrees(repo) if w.get("branch") == f"refs/heads/{ramo}"), None)
        return Alvo(spec, repo, ramo, pasta if pasta is not None and not mesma(pasta, repo) else None)
    pasta = Path(spec).resolve()
    if not pasta.exists():
        raise SystemExit(f"{spec}: a pasta não existe.")
    ramo = saida(pasta, "rev-parse", "--abbrev-ref", "HEAD")
    if not ramo or ramo == "HEAD":
        raise SystemExit(f"{spec}: não está num branch (HEAD solto).")
    repo = checkout_principal(pasta)
    return Alvo(spec, repo, ramo, None if mesma(pasta, repo) else pasta)


def ramo_padrao(repo: Path) -> str:
    """The remote's default branch: origin/HEAD, else main, else master."""
    cabeca = saida(repo, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")
    if cabeca.startswith("origin/"):
        return cabeca[len("origin/"):]
    for nome in ("main", "master"):
        if git(repo, "rev-parse", "--verify", "-q", f"refs/remotes/origin/{nome}").returncode == 0:
            return nome
    return "main"


def eh_github(repo: Path) -> str | None:
    """`owner/name` when origin is on github.com."""
    url = saida(repo, "remote", "get-url", "origin")
    achado = re.search(r"github\.com[:/]([^/]+/[^/]+?)(?:\.git)?/?$", url)
    return achado.group(1) if achado else None


def prs_do_ramo(repo_github: str, ramo: str, executar=rodar) -> list[dict] | None:
    """The PRs whose head is `ramo`, through gh; None when gh is missing or fails."""
    if executar is rodar and shutil.which("gh") is None:
        return None
    feito = executar(["gh", "pr", "list", "--repo", repo_github, "--head", ramo, "--state", "all",
                      "--json", "number,state,url,headRefOid,isDraft"])
    if feito.returncode != 0:
        return None
    try:
        return json.loads(feito.stdout or "[]")
    except json.JSONDecodeError:
        return None


def listar_processos() -> list[tuple[int, int, str]] | None:
    """Every process as (pid, parent pid, command line); None when it cannot tell."""
    if os.name == "nt":
        feito = rodar(["powershell", "-NoProfile", "-Command",
                       "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine"
                       " | ConvertTo-Json -Compress"])
        if feito.returncode != 0:
            return None
        try:
            dados = json.loads(feito.stdout or "[]")
        except json.JSONDecodeError:
            return None
        dados = dados if isinstance(dados, list) else [dados]
        return [(int(p["ProcessId"]), int(p["ParentProcessId"] or 0), p.get("CommandLine") or "") for p in dados]
    feito = rodar(["ps", "-eo", "pid=,ppid=,args="])
    if feito.returncode != 0:
        return None
    processos = []
    for linha in feito.stdout.splitlines():
        partes = linha.split(None, 2)
        if len(partes) >= 2 and partes[0].isdigit() and partes[1].isdigit():
            processos.append((int(partes[0]), int(partes[1]), partes[2] if len(partes) > 2 else ""))
    return processos


def processos_na_pasta(pasta: Path, processos: list[tuple[int, int, str]] | None) -> list[str] | None:
    """Processes whose command line names `pasta` (or, on Linux, that work inside it), leaving out this script and
    the shells that started it, whose command lines name the folder too."""
    if processos is None:
        return None
    pai = {pid: ppid for pid, ppid, _ in processos}
    ancestrais, atual = set(), os.getpid()
    while atual and atual not in ancestrais:
        ancestrais.add(atual)
        atual = pai.get(atual, 0)
    nomes = {str(pasta), str(pasta).replace("\\", "/"), str(pasta).replace("/", "\\")}
    nomes = {n.lower() for n in nomes} if os.name == "nt" else nomes
    achados = []
    for pid, _, comando in processos:
        texto = comando.lower() if os.name == "nt" else comando
        if pid not in ancestrais and any(n in texto for n in nomes):
            achados.append(f"{pid} {comando.strip()[:400]}")
    proc = Path("/proc")
    if os.name != "nt" and proc.is_dir():
        for entrada in proc.iterdir():
            if entrada.name.isdigit() and int(entrada.name) not in ancestrais:
                try:
                    if str((entrada / "cwd").resolve()).startswith(str(pasta)):
                        achados.append(f"{entrada.name} (trabalha dentro da worktree)")
                except OSError:
                    continue
    return sorted(set(achados))


def secao_do_req(texto: str, req: str) -> str | None:
    linhas = texto.splitlines()
    for i, linha in enumerate(linhas):
        achado = CABECALHO_REQ.match(linha)
        if achado and achado.group(1).upper() == req.upper():
            fim = next((j for j in range(i + 1, len(linhas)) if FIM_DE_SECAO.match(linhas[j])), len(linhas))
            return "\n".join(linhas[i:fim])
    return None


def ler_req(secao: str) -> dict:
    """The Status (its first line, as the board reads it), the column it means and the acceptance boxes."""
    linhas = secao.splitlines()
    status = [STATUS.match(l).group(1) for l in linhas if STATUS.match(l)]
    caixas = [CAIXA.match(l).group(1) for l in linhas if CAIXA.match(l)]
    feitas = sum(1 for c in caixas if c.lower() == "x")
    primeiro = status[0] if status else None
    situacao = next((nome for nome, regra in SITUACOES if primeiro and regra.match(primeiro)), None)
    if situacao is None:
        situacao = "afazer" if feitas == 0 else ("concluido" if feitas == len(caixas) else "andamento")
    return {"status": primeiro, "situacao": situacao, "caixas": len(caixas), "marcadas": feitas,
            "linhas_de_status": len(status)}


def req_em(repo: Path, ref: str, req: str) -> dict | None:
    for caminho in REQUISITOS:
        feito = git(repo, "show", f"{ref}:{caminho}")
        if feito.returncode == 0:
            secao = secao_do_req(feito.stdout, req)
            if secao is not None:
                return {"arquivo": caminho, **ler_req(secao)}
    return None


def fora_de(repo: Path, base: str, ref: str) -> list[str]:
    """The commits of `ref` whose change `base` does not have, counting a squash or rebase merge as had."""
    return [linha[2:] for linha in saida(repo, "cherry", base, ref).splitlines() if linha.startswith("+ ")]


def conferir(alvo: Alvo, reqs: list[str], buscar: bool = True,
             processos: list[tuple[int, int, str]] | None = None) -> Resultado:
    r = Resultado(alvo.spec, str(alvo.repo), alvo.ramo, str(alvo.pasta) if alvo.pasta else None)
    tem_origin = "origin" in saida(alvo.repo, "remote").split()
    if buscar and tem_origin:
        feito = git(alvo.repo, "fetch", "--prune", "-q", "origin")
        if feito.returncode != 0:
            r.avisos.append(f"não deu para buscar o origin ({feito.stderr.strip()[:120]}); usei o que já estava baixado")
    if git(alvo.repo, "rev-parse", "--verify", "-q", f"refs/heads/{alvo.ramo}").returncode != 0:
        r.bloqueios.append(f"o branch {alvo.ramo} não existe neste repositório")
        return r
    padrao = ramo_padrao(alvo.repo)
    base = f"origin/{padrao}" if tem_origin else padrao
    r.padrao = alvo.ramo == padrao

    # 1. Changes without a commit, untracked files included: removing the worktree would delete them.
    if alvo.pasta is not None:
        # Not through saida(): its strip() would eat the leading space of the first " M <file>" line.
        for linha in git(alvo.pasta, "status", "--porcelain", "--untracked-files=all").stdout.splitlines():
            tipo, arquivo = linha[:2], linha[3:]
            r.bloqueios.append(f"{'arquivo não rastreado' if tipo == '??' else 'mudança sem commit'}: {arquivo}")

    # 2. Commits that no remote branch has.
    remotos = "--remotes=origin" if tem_origin else "--remotes"
    sem_push = saida(alvo.repo, "log", "--format=%H %h %s", alvo.ramo, "--not", remotos).splitlines()
    ja_ditos = {linha.split(" ", 1)[0] for linha in sem_push}
    r.bloqueios += [f"commit sem push: {linha.split(' ', 1)[1]}" for linha in sem_push]

    # 3. Commits the default branch does not have, in the local branch and in its remote copy.
    r.ramo_remoto = tem_origin and git(alvo.repo, "rev-parse", "--verify", "-q",
                                       f"refs/remotes/origin/{alvo.ramo}").returncode == 0
    faltam = [] if r.padrao else fora_de(alvo.repo, base, alvo.ramo)
    if r.ramo_remoto and not r.padrao:
        faltam += [sha for sha in fora_de(alvo.repo, base, f"origin/{alvo.ramo}") if sha not in faltam]
    if git(alvo.repo, "merge-base", "--is-ancestor", alvo.ramo, base).returncode == 0 and not faltam:
        r.mergeado = "ancestral"
    elif not faltam:
        r.mergeado = "equivalente"
    for sha in faltam:
        if sha not in ja_ditos:
            r.bloqueios.append(f"não está na {padrao}: {saida(alvo.repo, 'log', '-1', '--format=%h %s', sha)}")

    # 4. The branch's PRs, when origin is GitHub.
    github = eh_github(alvo.repo) if tem_origin and not r.padrao else None
    if github:
        prs = prs_do_ramo(github, alvo.ramo)
        if prs is None:
            r.avisos.append("não deu para consultar os PRs pelo gh; conferi o merge só pelo git")
        else:
            ponta = saida(alvo.repo, "rev-parse", alvo.ramo)
            for pr in prs:
                if pr.get("state") == "OPEN":
                    tipo = "PR em rascunho aberto" if pr.get("isDraft") else "PR aberto"
                    r.bloqueios.append(f"{tipo}: #{pr['number']} {pr.get('url', '')}")
                elif pr.get("state") == "MERGED" and r.mergeado is None and pr.get("headRefOid") == ponta \
                        and not sem_push:
                    # Merged on GitHub in a way git cannot see (a squash with edits): the PR says it is in.
                    r.mergeado = "equivalente"
                    r.bloqueios = [b for b in r.bloqueios if not b.startswith(f"não está na {padrao}:")]
                elif pr.get("state") == "CLOSED" and r.mergeado is None:
                    r.avisos.append(f"o PR #{pr['number']} foi fechado sem merge")

    # 5. Processes running from the worktree keep it busy; stopping them is the user's call.
    if alvo.pasta is not None:
        achados = processos_na_pasta(alvo.pasta, processos)
        if achados is None:
            r.avisos.append("não deu para listar os processos; confira se algum servidor roda desta worktree")
        r.bloqueios += [f"processo rodando da worktree: {p}" for p in achados or []]

    # 6. Stashes made on the branch survive its deletion, but lose the branch they belong to.
    for linha in saida(alvo.repo, "stash", "list", "--format=%gd %gs").splitlines():
        if f"on {alvo.ramo.lower()}:" in linha.lower():
            r.avisos.append(f"stash feito neste branch: {linha}")

    if r.padrao:
        r.avisos.append(f"o trabalho foi direto na {padrao}: a limpeza só atualiza o checkout, não apaga nada")

    # 7. The REQs, from the branch's name and the ones asked for, on the default branch and in the branch.
    ids = {f"REQ-{n.upper()}" for n in REQ_NO_RAMO.findall(alvo.ramo)} | {q.upper() for q in reqs}
    for req in sorted(ids):
        na_main, no_ramo = req_em(alvo.repo, base, req), req_em(alvo.repo, alvo.ramo, req)
        r.reqs.append({"req": req, "main": na_main, "ramo": no_ramo})
        if na_main is None and no_ramo is None:
            r.avisos.append(f"{req} não está no requirements.md da {padrao} nem do branch")
        elif r.mergeado and na_main is not None and na_main["situacao"] == "backlog":
            # A future idea: being open with unchecked boxes is how it should be.
            r.avisos.append(f"{req} está no backlog na {padrao}: não é para implementar agora, e o status só muda "
                            "se o usuário pedir")
        elif r.mergeado and na_main is not None:
            if na_main["situacao"] != "concluido":
                r.avisos.append(f"{req} está {NOMES[na_main['situacao']]} na {padrao}, mas o branch já está nela")
            if na_main["marcadas"] < na_main["caixas"]:
                r.avisos.append(f"{req} tem {na_main['caixas'] - na_main['marcadas']} de {na_main['caixas']} "
                                f"caixas de critério desmarcadas na {padrao}")
        for onde, versao in ((padrao, na_main), ("branch", no_ramo)):
            if versao and versao["linhas_de_status"] > 1:
                r.avisos.append(f"{req} tem {versao['linhas_de_status']} linhas de Status na {onde}; vale a primeira")
    return r


def limpar(alvo: Alvo, r: Resultado) -> Resultado:
    """Deletes what a ready target leaves; never forces anything that could lose work."""
    if not r.pronto:
        return r
    padrao = ramo_padrao(alvo.repo)
    if saida(alvo.repo, "rev-parse", "--abbrev-ref", "HEAD") == padrao and "origin" in saida(alvo.repo, "remote"):
        feito = git(alvo.repo, "pull", "--ff-only", "-q")
        r.acoes.append("main local atualizada (pull --ff-only)" if feito.returncode == 0
                       else f"não atualizei a main local: {feito.stderr.strip()[:160]}")
    if r.padrao:
        return r
    if alvo.pasta is not None and alvo.pasta.exists():
        feito = git(alvo.repo, "worktree", "remove", str(alvo.pasta))
        if feito.returncode != 0:
            r.bloqueios.append(f"a worktree não saiu: {feito.stderr.strip()[:160]}")
            return r
        r.acoes.append(f"worktree removida: {alvo.pasta}")
    feito = git(alvo.repo, "branch", "-d", alvo.ramo)
    if feito.returncode != 0 and r.mergeado == "equivalente":
        # Every commit of the branch is on the default branch under another hash (squash or rebase): -D loses nothing.
        feito = git(alvo.repo, "branch", "-D", alvo.ramo)
    if feito.returncode != 0:
        r.bloqueios.append(f"o branch local não saiu: {feito.stderr.strip()[:160]}")
        return r
    r.acoes.append(f"branch local apagado: {alvo.ramo}")
    if r.ramo_remoto:
        feito = git(alvo.repo, "push", "-q", "origin", "--delete", alvo.ramo)
        r.acoes.append(f"branch remoto apagado: origin/{alvo.ramo}" if feito.returncode == 0
                       else f"não apaguei origin/{alvo.ramo}: {feito.stderr.strip()[:160]}")
    git(alvo.repo, "worktree", "prune")
    return r


def relatorio(resultados: list[Resultado]) -> str:
    partes = []
    for r in resultados:
        estado = ("limpo" if r.acoes else "pronto para limpar") if r.pronto else "não pode ser apagado ainda"
        partes.append(f"## {r.alvo} (branch {r.ramo}): {estado}")
        partes += [f"- 🔴 {b}" for b in r.bloqueios]
        partes += [f"- ⚠️ {a}" for a in r.avisos]
        partes += [f"- ✅ {a}" for a in r.acoes]
        for item in r.reqs:
            for onde, versao in (("na main", item["main"]), ("no branch", item["ramo"])):
                if versao:
                    partes.append(f"- {item['req']} {onde}: {versao['status']!r} ({NOMES[versao['situacao']]}), "
                                  f"{versao['marcadas']}/{versao['caixas']} caixas")
        partes.append("")
    return "\n".join(partes).rstrip() + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("acao", choices=["conferir", "limpar"])
    parser.add_argument("alvos", nargs="+", help="worktree folders, or <repository>#<branch>")
    parser.add_argument("--req", action="append", default=[], help="a REQ the session worked on (repeatable)")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--sem-buscar", action="store_true", help="do not fetch the remote first")
    args = parser.parse_args(argv)
    alvos = [resolver(spec) for spec in args.alvos]
    processos = listar_processos() if any(a.pasta for a in alvos) else []
    resultados = [conferir(a, args.req, buscar=not args.sem_buscar, processos=processos) for a in alvos]
    if args.acao == "limpar":
        pendentes = [r.alvo for r in resultados if not r.pronto]
        if pendentes:
            # All or nothing: while any target has something pending, nothing at all is deleted or pulled.
            for r in resultados:
                r.avisos.append(f"nada foi apagado: ainda há pendências em {', '.join(pendentes)}")
        else:
            resultados = [limpar(a, r) for a, r in zip(alvos, resultados)]
    if args.json:
        texto = json.dumps([{**asdict(r), "pronto": r.pronto} for r in resultados], ensure_ascii=False, indent=2)
    else:
        texto = relatorio(resultados)
    sys.stdout.buffer.write((texto if texto.endswith("\n") else texto + "\n").encode("utf-8"))
    return 0 if all(r.pronto for r in resultados) else 1


if __name__ == "__main__":
    sys.exit(main())
