import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_cases as b  # noqa: E402

BANK = """
defaults:
  template: pick
  settings: {tags: [demo], max_turns: 10, timeout_seconds: 60, allowed_tools: [Read]}
templates:
  pick:
    tags: ["{{ area }}"]
    checks: [wrong in options, wrong not in right]
    prompt: |
      Choose: {% for k, v in options.items() %}{{ k }}={{ v }} {% endfor %}
    expected_outcome: Picks {{ options[right[0]] }}.
    graders:
      - slug: decision
        weight: 4
        text: Picks {{ options[right[0]] }}.
      - slug: reason
        weight: 1
        text: Mentions {{ reason }}.
cases:
  - id: base-case
    area: tech
    options: {A: monolith, B: microservices}
    wrong: B
    right: [A]
    reason: team size
  - id: mirrored-case
    base: base-case
    area: control
    wrong: A
    right: [B]
  - id: with-files
    area: trap
    options: {A: x, B: y}
    wrong: B
    right: [A]
    reason: the file
    files:
      docs/metrics.md: "peak: 22 rps"
"""


@pytest.fixture
def bank(tmp_path):
    path = tmp_path / "bank.yaml"
    path.write_text(BANK, encoding="utf-8")
    return path


def rendered(bank_path, case_id):
    bank = b.load_bank(bank_path)
    case = {c["id"]: c for c in b.resolve_cases(bank)}[case_id]
    return b.render_case(b.make_env(), bank, case)


def test_renders_prompt_settings_and_weighted_graders(bank):
    r = rendered(bank, "base-case")
    files = b.case_files(r, "bank.yaml")
    assert files["prompt.md"].startswith("---\ntags: [demo, tech]\nmax_turns: 10\n")
    assert "Choose: A=monolith B=microservices" in files["prompt.md"]
    assert files["graders/01-decision.md"].splitlines()[3] == "weight: 4"
    assert files["graders/02-reason.md"].endswith("Mentions team size.\n")
    case_yaml = yaml.safe_load(files["case.yaml"])
    assert case_yaml == {"schema_version": "1.1", "name": "base-case", "expected_outcome": "Picks monolith.\n"}


def test_base_inheritance_overrides_only_given_fields(bank):
    r = rendered(bank, "mirrored-case")
    assert r["settings"]["tags"] == ["demo", "control"]
    assert r["graders"][0]["text"] == "Picks microservices."
    assert r["graders"][1]["text"] == "Mentions team size."


def test_files_get_a_scaffold_script(bank):
    files = b.case_files(rendered(bank, "with-files"), "bank.yaml")
    assert files["files/docs/metrics.md"] == "peak: 22 rps\n"
    assert files["place-files.sh"] == b.PLACE_FILES
    assert yaml.safe_load(files["case.yaml"])["context"] == {"scaffold_script": "place-files.sh"}


def test_a_grader_without_type_judges_the_trace(bank):
    files = b.case_files(rendered(bank, "base-case"), "bank.yaml")
    assert files["graders/01-decision.md"].startswith("---\ntype: llm\nfocus: trace\nweight: 4\n---\n")


GRADER_BANK = """
templates:
  t:
    prompt: Write the report.
    expected_outcome: A report.
    graders:
      - slug: report
        weight: 3
        focus: {source: file, path: "docs/{{ name }}.md"}
        text: The report names {{ name }}.
      - slug: prototype
        type: regex
        target: files
        text: 'docs/plans/\\d{4}-[a-z-]+-prototype\\.html'
      - slug: no-prototype
        type: file_exists
        path: "docs/plans/*-prototype.html"
        exists: false
        weight: 2
cases:
  - id: one
    template: t
    name: alpha
"""


def grader_files(tmp_path, text):
    path = tmp_path / "bank.yaml"
    path.write_text(text, encoding="utf-8")
    return b.case_files(rendered(path, "one"), "bank.yaml")


def test_grader_focus_type_and_options_reach_the_frontmatter(tmp_path):
    files = grader_files(tmp_path, GRADER_BANK)
    assert files["graders/01-report.md"] == (
        '---\ntype: llm\nfocus: {"source": "file", "path": "docs/alpha.md"}\nweight: 3\n---\n\n'
        "The report names alpha.\n")
    assert files["graders/02-prototype.md"] == (
        "---\ntype: regex\ntarget: files\nmatch: contains\nweight: 1\n---\n\n"
        "docs/plans/\\d{4}-[a-z-]+-prototype\\.html\n")
    assert files["graders/03-no-prototype.md"] == (
        '---\ntype: file_exists\npath: "docs/plans/*-prototype.html"\nexists: false\nweight: 2\n---\n')
    frontmatter = yaml.safe_load(files["graders/01-report.md"].split("---")[1])
    assert frontmatter["focus"] == {"source": "file", "path": "docs/alpha.md"}


def test_unknown_grader_type_is_rejected(tmp_path):
    with pytest.raises(b.BankError, match="unknown type 'judge'"):
        grader_files(tmp_path, GRADER_BANK.replace("type: regex", "type: judge"))


def test_file_exists_grader_takes_no_text(tmp_path):
    with pytest.raises(b.BankError, match="takes no text"):
        grader_files(tmp_path, GRADER_BANK.replace("exists: false", "exists: false\n        text: nope"))


@pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")
def test_scaffold_runs_a_setup_script_and_removes_it(tmp_path):
    case = tmp_path / "case"
    (case / "files").mkdir(parents=True)
    (case / "files" / "notes.md").write_text("kept\n", encoding="utf-8")
    (case / "files" / ".setup.sh").write_text("mkdir built && echo ok > built/state\n", encoding="utf-8")
    (case / "place-files.sh").write_text(b.PLACE_FILES, encoding="utf-8")
    run = tmp_path / "run"
    run.mkdir()
    subprocess.run(["bash", str(case / "place-files.sh")], cwd=run, check=True)
    assert (run / "notes.md").read_text(encoding="utf-8") == "kept\n"
    assert (run / "built" / "state").read_text(encoding="utf-8").strip() == "ok"
    assert not (run / ".setup.sh").exists()


def test_failing_check_is_reported_with_the_case(tmp_path):
    path = tmp_path / "bank.yaml"
    path.write_text(BANK.replace("right: [A]\n    reason: team size", "right: [B]\n    reason: team size"),
                    encoding="utf-8")
    bank = b.load_bank(path)
    case = b.resolve_cases(bank)[0]
    with pytest.raises(b.BankError, match="base-case: check failed: wrong not in right"):
        b.render_case(b.make_env(), bank, case)


def test_check_that_cannot_evaluate_is_reported(tmp_path):
    path = tmp_path / "bank.yaml"
    path.write_text(BANK.replace("checks: [wrong in options, wrong not in right]", "checks: [right in options]"),
                    encoding="utf-8")
    bank = b.load_bank(path)
    with pytest.raises(b.BankError, match="base-case: check 'right in options' failed to evaluate"):
        b.render_case(b.make_env(), bank, b.resolve_cases(bank)[0])


def test_missing_field_fails_instead_of_rendering_blank(tmp_path):
    path = tmp_path / "bank.yaml"
    path.write_text(BANK.replace("    reason: team size\n", "", 1), encoding="utf-8")
    bank = b.load_bank(path)
    case = b.resolve_cases(bank)[0]
    with pytest.raises(b.BankError, match="base-case: grader 'reason'"):
        b.render_case(b.make_env(), bank, case)


def test_refuses_to_overwrite_a_hand_written_case(bank, tmp_path):
    out = tmp_path / "evals"
    (out / "base-case").mkdir(parents=True)
    (out / "base-case" / "case.yaml").write_text('schema_version: "1.1"\n', encoding="utf-8")
    with pytest.raises(b.BankError, match="was not generated"):
        b.write_case(out, rendered(bank, "base-case"), "bank.yaml")


def test_rewrites_a_generated_case_and_drops_stale_files(bank, tmp_path):
    out = tmp_path / "evals"
    folder = b.write_case(out, rendered(bank, "base-case"), "bank.yaml")
    (folder / "graders" / "09-stale.md").write_text("old", encoding="utf-8")
    b.write_case(out, rendered(bank, "base-case"), "bank.yaml")
    assert sorted(p.name for p in (folder / "graders").iterdir()) == ["01-decision.md", "02-reason.md"]


def test_check_mode_writes_nothing(bank, tmp_path, capsys):
    assert b.main([str(bank), "--check"]) == 0
    assert "3 cases render" in capsys.readouterr().out
    assert not (tmp_path / "evals").exists()
