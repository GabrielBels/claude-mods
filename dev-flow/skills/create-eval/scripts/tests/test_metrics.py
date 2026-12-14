import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import metrics as m  # noqa: E402


def write(tmp_path, name, data):
    path = tmp_path / name
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


PLUGIN_EVAL = {
    "cases": [
        {"name": "tec-01", "promptMarkdown": "---\ntags: [second-opinion, tecnico]\n---\n\nx",
         "arms": {"with": [{"score": 1.0, "graders": [
             {"name": "01-decisao", "passed": True, "weight": 4},
             {"name": "02-justificativa", "passed": True, "weight": 2}]}]}},
        {"name": "ux-01", "promptMarkdown": "---\ntags: [second-opinion, ux]\n---\n\nx",
         "arms": {"with": [{"score": 0.33, "graders": [
             {"name": "01-decisao", "passed": False, "weight": 4},
             {"name": "02-justificativa", "passed": True, "weight": 2}]}]}},
    ]
}

RUN_CASES = {
    "runner": "create-eval/run_cases",
    "cases": [{"name": "tec-02", "tags": ["second-opinion", "tecnico"], "runs": [
        {"score": 0.5, "error": None, "subagents": [{"type": "general-purpose", "answered": False},
                                                    {"type": "codex:codex-rescue", "answered": True}],
         "graders": [{"name": "01-decisao", "slug": "decisao", "passed": False, "weight": 4},
                     {"name": "02-justificativa", "slug": "justificativa", "passed": True, "weight": 2}]}]}],
}


def test_reads_both_formats_and_groups_by_category(tmp_path):
    runs = m.load_runs(write(tmp_path, "a.json", PLUGIN_EVAL)) + m.load_runs(write(tmp_path, "b.json", RUN_CASES))
    summary = m.summarize(runs, skip={"second-opinion"})
    assert summary["slugs"] == ["decisao", "justificativa"]
    tec = summary["table"]["tecnico"]
    assert tec["runs"] == 2 and tec["decisao"] == 0.5 and tec["justificativa"] == 1.0
    assert tec["answered_by"] == {"codex:codex-rescue": 1}
    assert summary["table"]["ux"]["decisao"] == 0.0
    assert summary["table"]["total"]["runs"] == 3


def test_plugin_eval_tags_come_from_the_case_prompt_when_the_result_has_none(tmp_path):
    case_dir = tmp_path / "plugin" / "evals" / "tec-09"
    case_dir.mkdir(parents=True)
    (case_dir / "prompt.md").write_text("---\ntags: [second-opinion, tecnico]\n---\n\nx\n", encoding="utf-8")
    data = {"suite": {"root": str(tmp_path / "plugin")}, "cases": [
        {"name": "tec-09", "dir": "evals/tec-09", "promptMarkdown": "x",
         "arms": {"with": [{"score": 1.0, "graders": [{"name": "01-decisao", "passed": True, "weight": 4}]}]}}]}
    runs = m.load_runs(write(tmp_path, "c.json", data))
    assert runs[0]["tags"] == ["second-opinion", "tecnico"]


def test_answered_by_is_the_last_subagent_that_answered():
    calls = [{"type": "codex:codex-rescue", "answered": True}, {"type": "general-purpose", "answered": True}]
    assert m._last_answer(calls) == ["general-purpose"]
    assert m._last_answer([{"type": "x", "answered": False}]) == []


def test_failures_list_the_failed_grader_slugs(tmp_path):
    summary = m.summarize(m.load_runs(write(tmp_path, "a.json", PLUGIN_EVAL)), skip={"second-opinion"})
    assert summary["failures"] == [{"case": "ux-01", "failed": ["decisao"], "error": None}]


def test_markdown_has_one_row_per_category_plus_total(tmp_path):
    summary = m.summarize(m.load_runs(write(tmp_path, "a.json", PLUGIN_EVAL)), skip={"second-opinion"})
    table = m.to_markdown(summary).split("\n\n")[0].splitlines()
    assert table[0] == "| category | runs | score | decisao | justificativa |"
    assert [row.split(" | ")[0] for row in table[2:]] == ["| tecnico", "| ux", "| **total**"]
