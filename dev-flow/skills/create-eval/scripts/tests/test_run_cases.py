import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import run_cases as r  # noqa: E402

EVENTS = [
    {"type": "assistant", "message": {"content": [
        {"type": "text", "text": "Sending the ballot."},
        {"type": "tool_use", "id": "t1", "name": "Agent",
         "input": {"subagent_type": "codex:codex-rescue", "prompt": "--fresh\nBALLOT"}},
    ]}},
    {"type": "assistant", "parent_tool_use_id": "t1", "message": {"content": [
        {"type": "tool_use", "id": "t2", "name": "Bash", "input": {"command": "node companion task"}}]}},
    {"type": "user", "parent_tool_use_id": "t1", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "t2", "content": "codex says A"}]}},
    {"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "t1", "content": [{"type": "text", "text": "Option A, because…"}]}]}},
    {"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": "t3", "name": "Agent", "input": {"prompt": "fallback"}}]}},
    {"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "t3", "content": "", "is_error": True}]}},
    {"type": "result", "result": "Relatório final", "total_cost_usd": 0.12, "num_turns": 4},
]


HANDBACK_EVENTS = [
    {"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": "h1", "name": "Agent", "input": {"subagent_type": "codex:codex-rescue"}}]}},
    {"type": "system", "subtype": "task_notification", "tool_use_id": "h1",
     "handback_report": {"text": "## Opinion\n| 1 | B |"}},
    {"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "h1", "content": "This agent's report was delivered to you as a message"}]}},
]


def test_handback_report_is_the_subagent_answer():
    assert r.subagent_calls(HANDBACK_EVENTS) == [
        {"type": "codex:codex-rescue", "answered": True, "preview": "## Opinion\n| 1 | B |"}]
    assert "SUBAGENT ANSWER (for h1): ## Opinion" in r.condense(HANDBACK_EVENTS)


def test_parse_frontmatter_splits_settings_and_body():
    meta, body = r.parse_frontmatter("---\ntags: [a, b]\nmax_turns: 5\n---\n\nHello\n")
    assert meta == {"tags": ["a", "b"], "max_turns": 5}
    assert body == "Hello\n"


def test_grader_slug_drops_the_number():
    assert r.grader_slug("03-cedula-cega.md") == "cedula-cega"


def test_subagent_calls_record_type_and_whether_it_answered():
    assert r.subagent_calls(EVENTS) == [
        {"type": "codex:codex-rescue", "answered": True, "preview": "Option A, because…"},
        {"type": "general-purpose", "answered": False, "preview": ""},
    ]


def test_condense_keeps_ballot_answer_and_final_and_marks_subagent_lines():
    text = r.condense(EVENTS)
    assert 'TOOL CALL Agent: {"subagent_type": "codex:codex-rescue", "prompt": "--fresh\\nBALLOT"}' in text
    assert "TOOL CALL [subagent] Bash" in text
    assert "TOOL RESULT: Option A, because…" in text
    assert text.endswith("FINAL ANSWER: Relatório final")


def test_parse_verdict_reads_json_inside_text():
    assert r.parse_verdict('Sure. {"passed": true, "reason": "it picks A"}') == (True, "it picks A")
    assert r.parse_verdict("no json here")[0] is None


def test_majority_ignores_unreadable_votes_and_needs_more_than_half():
    assert r.majority([True, True, False]) is True
    assert r.majority([True, False, None]) is False
    assert r.majority([None, None]) is False


def test_weighted_score_uses_weights():
    graders = [{"weight": 4, "passed": True}, {"weight": 2, "passed": False},
               {"weight": 1, "passed": True}, {"weight": 1, "passed": False}]
    assert r.weighted_score(graders) == 5 / 8


def test_run_args_carry_model_settings_and_grants_last():
    from types import SimpleNamespace
    case = {"settings": {"allowed_tools": ["Read", "Bash"]}}
    args = SimpleNamespace(model="sonnet", settings='{"enabledPlugins": {"codex@openai-codex": false}}',
                           allow_tools=["Bash(node:*)"])
    out = r.run_args(case, Path("/plugin"), args)
    assert out[out.index("--model") + 1] == "sonnet"
    assert out[out.index("--settings") + 1] == args.settings
    assert out[-3:] == ["--allowedTools", "Read", "Bash(node:*)"]


def test_granted_tools_drop_bash_unless_granted_explicitly():
    case = {"settings": {"allowed_tools": ["Read", "Bash", "Agent"]}}
    assert r.granted_tools(case, []) == ["Read", "Agent"]
    assert r.granted_tools(case, ["Bash(node:*)"]) == ["Read", "Agent", "Bash(node:*)"]


def test_discover_filters_by_several_globs_and_tags(tmp_path):
    for name, tag in (("tec-01", "tecnico"), ("ux-01", "ux"), ("neg-01", "negocio")):
        folder = tmp_path / name
        (folder / "graders").mkdir(parents=True)
        (folder / "prompt.md").write_text(f"---\ntags: [p, {tag}]\n---\n\nx\n", encoding="utf-8")
        (folder / "case.yaml").write_text(f'schema_version: "1.1"\nname: {name}\n', encoding="utf-8")
        (folder / "graders" / "01-a.md").write_text("---\ntype: llm\n---\n\ny\n", encoding="utf-8")
    assert [c["name"] for c in r.discover(tmp_path, ["tec-*", "ux-*"], [])] == ["tec-01", "ux-01"]
    assert [c["name"] for c in r.discover(tmp_path, [], ["negocio"])] == ["neg-01"]


def test_load_case_reads_settings_graders_and_scaffold(tmp_path):
    folder = tmp_path / "demo-case"
    (folder / "graders").mkdir(parents=True)
    (folder / "prompt.md").write_text("---\ntags: [x]\nallowed_tools: [Read]\n---\n\nDo it.\n", encoding="utf-8")
    (folder / "case.yaml").write_text('schema_version: "1.1"\nname: demo-case\ncontext:\n  scaffold_script: s.sh\n',
                                      encoding="utf-8")
    (folder / "graders" / "01-decisao.md").write_text("---\ntype: llm\nweight: 4\n---\n\nPicks A.\n",
                                                      encoding="utf-8")
    (folder / "graders" / "02-other.md").write_text("---\ntype: regex\n---\n\nx\n", encoding="utf-8")
    case = r.load_case(folder)
    assert case["prompt"] == "Do it."
    assert case["tags"] == ["x"]
    assert case["scaffold"] == "s.sh"
    assert case["graders"] == [{"name": "01-decisao", "slug": "decisao", "weight": 4, "text": "Picks A."}]
