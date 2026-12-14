import io
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import finalizar as f  # noqa: E402
import guarda as g  # noqa: E402
from test_finalizar import RAMO, Cena, git  # noqa: E402


@pytest.fixture
def cena(tmp_path, monkeypatch):
    for chave in ("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"):
        monkeypatch.setenv(chave, "Teste")
    for chave in ("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"):
        monkeypatch.setenv(chave, "teste@exemplo.com")
    monkeypatch.setattr(f, "listar_processos", lambda: [])
    return Cena(tmp_path / "a")


def bloqueios(comando: str, cwd: Path, posix: bool = True) -> list[str]:
    return [b for acao in g.acoes(comando, cwd, posix) for b in g.pendencias(acao)]


def guardar(comando: str, cwd: Path, monkeypatch, capsys, ferramenta: str = "Bash") -> dict | None:
    entrada = {"tool_name": ferramenta, "tool_input": {"command": comando}, "cwd": str(cwd)}
    monkeypatch.setattr(sys, "stdin", io.StringIO(json.dumps(entrada)))
    assert g.main() == 0
    saida = capsys.readouterr().out.strip()
    return json.loads(saida)["hookSpecificOutput"] if saida else None


def mergeado(cena):
    cena.trabalho()
    cena.publicar()
    cena.mesclar()


def test_deleting_a_branch_with_a_commit_without_a_push_is_denied(cena, monkeypatch, capsys):
    mergeado(cena)
    cena.trabalho(texto="intervalo", mensagem="fix: keep the lunch break")
    resposta = guardar(f"git worktree remove --force {cena.wt} && git branch -D {RAMO}", cena.repo, monkeypatch, capsys)
    assert resposta["permissionDecision"] == "deny"
    assert "keep the lunch break" in resposta["permissionDecisionReason"]


def test_a_worktree_named_by_its_last_path_components_is_still_checked(cena):
    mergeado(cena)
    cena.trabalho(texto="intervalo", mensagem="fix: keep the lunch break")
    # From the folder above the repository, `-C repo` plus the path git matches by its end.
    comando = f"git -C repo worktree remove --force repo/.claude/worktrees/{RAMO}"
    assert any("keep the lunch break" in b for b in bloqueios(comando, cena.raiz))


def test_deleting_a_merged_branch_and_its_clean_worktree_passes(cena, monkeypatch, capsys):
    mergeado(cena)
    assert guardar(f"git worktree remove {cena.wt}; git branch -d {RAMO}; git push origin --delete {RAMO}",
                   cena.repo, monkeypatch, capsys) is None


def test_a_harmless_command_passes_without_any_check(cena, monkeypatch, capsys):
    monkeypatch.setattr(g, "pendencias", lambda acao: pytest.fail("checked a harmless command"))
    assert guardar("git status && git log --oneline -3", cena.repo, monkeypatch, capsys) is None


def test_removing_a_worktree_with_an_untracked_file_is_denied_even_through_rm(cena):
    mergeado(cena)
    (cena.wt / "notas.txt").write_text("rascunho\n", encoding="utf-8")
    # Unquoted backslashes are escapes in bash, so a bash command spells a Windows path with forward slashes.
    assert any("notas.txt" in b for b in bloqueios(f"rm -rf {cena.wt.as_posix()}", cena.repo))
    assert any("notas.txt" in b for b in bloqueios(f'cd "{cena.repo}" && rm -rf .claude/worktrees/{RAMO}', cena.raiz))
    assert any("notas.txt" in b for b in bloqueios(f'Remove-Item -Recurse -Force "{cena.wt}"', cena.repo, posix=False))


def test_rm_of_an_ignored_build_folder_inside_a_checkout_passes(cena):
    (cena.repo / ".gitignore").write_text(".claude/worktrees/\nbin/\n", encoding="utf-8")
    git(cena.repo, "commit", "-qam", "ignore bin")
    (cena.repo / "bin").mkdir()
    (cena.repo / "bin" / "app.dll").write_text("x\n", encoding="utf-8")
    assert bloqueios("rm -rf bin", cena.repo) == []


def test_deleting_a_remote_branch_main_does_not_have_is_denied(cena):
    cena.trabalho(mensagem="feat: agenda nova")
    cena.publicar()
    git(cena.repo, "worktree", "remove", str(cena.wt))
    git(cena.repo, "branch", "-D", RAMO)  # only origin has the work now
    assert any("agenda nova" in b for b in bloqueios(f"git push origin --delete {RAMO}", cena.repo))
    assert any("agenda nova" in b for b in bloqueios(f"git push origin :{RAMO}", cena.repo))


def test_discarding_changes_without_a_commit_is_denied(cena):
    (cena.wt / "agenda.txt").write_text("rascunho\n", encoding="utf-8")
    git(cena.wt, "add", "agenda.txt")
    git(cena.wt, "commit", "-qm", "feat: agenda")
    (cena.wt / "agenda.txt").write_text("mudou\n", encoding="utf-8")
    for comando in ("git reset --hard", "git checkout -- agenda.txt", "git restore agenda.txt", "git checkout ."):
        assert bloqueios(comando, cena.wt), comando
    assert bloqueios("git restore --staged agenda.txt", cena.wt) == []


def test_a_forced_push_that_would_drop_remote_commits_is_denied(cena):
    cena.trabalho(mensagem="feat: primeira")
    cena.publicar()
    git(cena.wt, "reset", "-q", "--hard", "HEAD~1")
    assert any("primeira" in b for b in bloqueios("git push --force", cena.wt))


def test_a_command_that_cannot_be_read_but_looks_destructive_is_denied(cena, monkeypatch, capsys):
    resposta = guardar("git branch -D 'sem fim", cena.repo, monkeypatch, capsys)
    assert resposta["permissionDecision"] == "deny"


def test_cleanup_deletes_nothing_while_any_target_has_something_pending(tmp_path, monkeypatch, capsys):
    for chave in ("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"):
        monkeypatch.setenv(chave, "Teste")
    for chave in ("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"):
        monkeypatch.setenv(chave, "teste@exemplo.com")
    monkeypatch.setattr(f, "listar_processos", lambda: [])
    limpa, pendente = Cena(tmp_path / "limpa"), Cena(tmp_path / "pendente")
    mergeado(limpa)
    pendente.trabalho(mensagem="feat: sem push")
    assert f.main(["limpar", str(limpa.wt), str(pendente.wt), "--sem-buscar"]) == 1
    assert limpa.wt.exists() and git(limpa.repo, "branch", "--list", RAMO).strip().endswith(RAMO)
    assert "nada foi apagado" in capsys.readouterr().out
