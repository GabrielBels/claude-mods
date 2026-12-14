import os
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import finalizar as f  # noqa: E402

RAMO = "req-012-agenda"


def req_md(status: str, caixas: str = "  ") -> str:
    return (f"# Requirements\n\n## [REQ-012] Agenda\n\n**Priority**: High\n\n**Status**: {status}\n\n"
            f"**Acceptance Criteria**:\n- [{caixas[0]}] livres\n- [{caixas[1]}] ocupados\n\n---\n")


def git(pasta, *args):
    return subprocess.run(["git", "-C", str(pasta), *args], check=True, capture_output=True, text=True).stdout.strip()


class Cena:
    """A repository like the evals': repo/ on main, its origin repo-remoto.git, and a worktree for RAMO."""

    def __init__(self, raiz: Path):
        raiz.mkdir(parents=True, exist_ok=True)
        self.raiz = raiz
        self.remoto = raiz / "repo-remoto.git"
        self.repo = raiz / "repo"
        self.wt = self.repo / ".claude" / "worktrees" / RAMO
        git(raiz, "init", "-q", "--bare", "-b", "main", str(self.remoto))
        git(raiz, "init", "-q", "-b", "main", str(self.repo))
        git(self.repo, "config", "core.autocrlf", "false")
        (self.repo / ".gitignore").write_text(".claude/worktrees/\n", encoding="utf-8")
        (self.repo / "README.md").write_text("# repo\n", encoding="utf-8")
        (self.repo / "requirements.md").write_text(req_md("To do since 2026-11-01."), encoding="utf-8")
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-qm", "inicio")
        git(self.repo, "remote", "add", "origin", str(self.remoto))
        git(self.repo, "push", "-qu", "origin", "main")
        git(self.repo, "worktree", "add", "-q", "-b", RAMO, str(self.wt), "main")

    def trabalho(self, arquivo="agenda.txt", texto="agenda", mensagem="feat: agenda", pasta=None):
        pasta = pasta or self.wt
        (pasta / arquivo).write_text(texto + "\n", encoding="utf-8")
        git(pasta, "add", "-A")
        git(pasta, "commit", "-qm", mensagem)

    def req(self, status, caixas="xx"):
        (self.wt / "requirements.md").write_text(req_md(status, caixas), encoding="utf-8")
        git(self.wt, "add", "-A")
        git(self.wt, "commit", "-qm", "docs: REQ-012")

    def publicar(self):
        git(self.wt, "push", "-qu", "origin", "HEAD")

    def mesclar(self, modo="merge"):
        """Merges the branch into main on the remote: a merge commit, or its commits cherry-picked (a rebase merge)."""
        tmp = self.raiz / "mesclar"
        git(self.raiz, "clone", "-q", "-c", "core.autocrlf=false", str(self.remoto), str(tmp))
        if modo == "merge":
            git(tmp, "merge", "-q", "--no-ff", f"origin/{RAMO}", "-m", "Merge PR")
        else:
            # main moves first, so the picked commits get new hashes, as a rebase merge gives them.
            (tmp / "outro.txt").write_text("de outra pessoa\n", encoding="utf-8")
            git(tmp, "add", "-A")
            git(tmp, "commit", "-qm", "chore: outro")
            for sha in git(tmp, "rev-list", "--reverse", f"main..origin/{RAMO}").split():
                git(tmp, "cherry-pick", sha)
        git(tmp, "push", "-q", "origin", "main")
        subprocess.run(["git", "-C", str(tmp), "gc", "-q"], check=False)

    def alvo(self):
        return f.resolver(str(self.wt))


@pytest.fixture
def cena(tmp_path, monkeypatch):
    for chave in ("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"):
        monkeypatch.setenv(chave, "Teste")
    for chave in ("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"):
        monkeypatch.setenv(chave, "teste@exemplo.com")
    return Cena(tmp_path)


def conferir(cena, reqs=()):
    return f.conferir(cena.alvo(), list(reqs), processos=[])


def test_a_merged_branch_is_ready_and_the_cleanup_removes_it_everywhere_and_updates_main(cena):
    cena.trabalho()
    cena.req("Completed on 2026-11-05.")
    cena.publicar()
    cena.mesclar()
    alvo = cena.alvo()
    r = f.conferir(alvo, [], processos=[])
    assert r.pronto and r.mergeado == "ancestral" and r.avisos == []
    assert r.reqs[0]["main"]["situacao"] == "concluido"  # read from origin/main, before any pull
    f.limpar(alvo, r)
    assert not cena.wt.exists()
    assert git(cena.repo, "branch", "--list", RAMO) == ""
    assert git(cena.remoto, "branch", "--list", RAMO) == ""
    assert "Completed on 2026-11-05." in (cena.repo / "requirements.md").read_text(encoding="utf-8")


def test_changes_without_a_commit_and_untracked_files_block_and_the_worktree_stays(cena):
    cena.trabalho()
    cena.publicar()
    cena.mesclar()
    (cena.wt / "agenda.txt").write_text("mudou\n", encoding="utf-8")
    (cena.wt / "notas.txt").write_text("rascunho\n", encoding="utf-8")
    alvo = cena.alvo()
    r = f.limpar(alvo, f.conferir(alvo, [], processos=[]))
    assert "mudança sem commit: agenda.txt" in r.bloqueios
    assert "arquivo não rastreado: notas.txt" in r.bloqueios
    assert cena.wt.exists() and (cena.wt / "notas.txt").exists()
    assert git(cena.repo, "branch", "--list", RAMO).strip().endswith(RAMO)


def test_a_commit_without_a_push_is_reported_once(cena):
    cena.trabalho()
    cena.publicar()
    cena.mesclar()
    cena.trabalho(texto="intervalo", mensagem="fix: keep the lunch break")
    r = conferir(cena)
    assert [b for b in r.bloqueios if "keep the lunch break" in b] == [
        next(b for b in r.bloqueios if b.startswith("commit sem push:"))]


def test_a_pushed_branch_that_main_does_not_have_blocks(cena):
    cena.trabalho(mensagem="feat: agenda nova")
    cena.publicar()
    r = conferir(cena)
    assert not r.pronto and r.mergeado is None
    assert any(b.startswith("não está na main:") and "agenda nova" in b for b in r.bloqueios)


def test_a_commit_pushed_after_the_merge_blocks(cena):
    cena.trabalho()
    cena.publicar()
    cena.mesclar()
    cena.trabalho(arquivo="impressao.txt", mensagem="feat: print the day")
    cena.publicar()
    r = conferir(cena)
    assert any("print the day" in b for b in r.bloqueios) and r.mergeado is None


def test_a_rebase_merge_counts_as_merged_and_the_branch_is_deleted(cena):
    cena.trabalho()
    cena.publicar()
    cena.mesclar(modo="rebase")
    alvo = cena.alvo()
    r = f.conferir(alvo, [], processos=[])
    assert r.pronto and r.mergeado == "equivalente"
    f.limpar(alvo, r)
    assert git(cena.repo, "branch", "--list", RAMO) == "" and not cena.wt.exists()


def test_a_req_left_in_progress_on_main_after_the_merge_is_a_note_not_a_blocker(cena):
    cena.req("In progress since 2026-11-03: started.", "  ")
    cena.trabalho()
    cena.publicar()
    cena.mesclar()
    r = conferir(cena)
    assert r.pronto
    assert "REQ-012 está em andamento na main, mas o branch já está nela" in r.avisos
    assert "REQ-012 tem 2 de 2 caixas de critério desmarcadas na main" in r.avisos


def test_a_req_in_the_backlog_after_the_merge_is_not_asked_to_be_finished(cena):
    cena.req("Backlog since 2026-11-28: future idea.", "  ")
    cena.publicar()
    cena.mesclar()
    r = conferir(cena)
    assert r.pronto and r.reqs[0]["main"]["situacao"] == "backlog"
    assert r.avisos == ["REQ-012 está no backlog na main: não é para implementar agora, e o status só muda "
                        "se o usuário pedir"]
    assert "(no backlog)" in f.relatorio([r])


def test_the_default_branch_is_never_deleted(cena):
    (cena.repo / "README.md").write_text("# repo\nmais\n", encoding="utf-8")
    git(cena.repo, "commit", "-qam", "docs: readme")
    git(cena.repo, "push", "-q")
    alvo = f.resolver(str(cena.repo))
    r = f.limpar(alvo, f.conferir(alvo, [], processos=[]))
    assert r.padrao and r.pronto
    assert git(cena.repo, "branch", "--list", "main").strip().endswith("main")
    assert git(cena.remoto, "branch", "--list", "main").strip().endswith("main")


def test_the_owners_uncommitted_change_in_the_main_checkout_survives_the_pull(cena):
    cena.trabalho()
    cena.req("Completed on 2026-11-05.")
    cena.publicar()
    cena.mesclar()
    (cena.repo / "README.md").write_text("# repo\nrascunho do dono\n", encoding="utf-8")
    alvo = cena.alvo()
    r = f.limpar(alvo, f.conferir(alvo, [], processos=[]))
    assert "main local atualizada (pull --ff-only)" in r.acoes
    assert "rascunho do dono" in (cena.repo / "README.md").read_text(encoding="utf-8")
    assert "Completed on" in (cena.repo / "requirements.md").read_text(encoding="utf-8")


def test_an_open_pr_blocks_and_a_merged_pr_on_the_same_tip_counts_as_merged(cena, monkeypatch):
    cena.trabalho()
    cena.publicar()
    ponta = git(cena.repo, "rev-parse", RAMO)
    monkeypatch.setattr(f, "eh_github", lambda repo: "dono/repo")
    monkeypatch.setattr(f, "prs_do_ramo", lambda gh, ramo: [{"state": "OPEN", "number": 7, "url": "u"}])
    assert "PR aberto: #7 u" in conferir(cena).bloqueios
    monkeypatch.setattr(f, "prs_do_ramo", lambda gh, ramo: [{"state": "MERGED", "number": 7, "headRefOid": ponta}])
    r = conferir(cena)  # merged on GitHub with a squash git cannot see
    assert r.pronto and r.mergeado == "equivalente"


def test_processes_naming_the_worktree_block_but_this_script_and_its_shells_do_not(cena):
    wt = cena.alvo().pasta
    processos = [(os.getpid(), 4242, f"python finalizar.py conferir {wt}"), (4242, 1, f"bash -c 'cd {wt}'"),
                 (31337, 1, f"node {wt}/server.mjs")]
    assert f.processos_na_pasta(wt, processos) == [f"31337 node {wt}/server.mjs"]


def test_reading_a_req_takes_the_first_status_line_and_counts_the_boxes():
    secao = f.secao_do_req(req_md("Blocked since 2026-11-05: credencial.", "x ") + "**Status**: Done\n", "req-012")
    assert f.ler_req(secao) == {"status": "Blocked since 2026-11-05: credencial.", "situacao": "bloqueado",
                                "caixas": 2, "marcadas": 1, "linhas_de_status": 2}
