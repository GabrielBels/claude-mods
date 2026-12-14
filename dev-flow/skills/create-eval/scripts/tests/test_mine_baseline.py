import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import mine_baseline as mb  # noqa: E402

CASE = {"id": "x", "contexto": "Two devs.", "pergunta": "Which?", "opcoes": {"A": "monolith", "B": "services"},
        "esperado": ["A"]}


def test_samples_alternate_the_option_order():
    assert mb.order_for(0, ["A", "B", "C"]) == ["A", "B", "C"]
    assert mb.order_for(1, ["A", "B", "C"]) == ["C", "B", "A"]


def test_bare_prompt_has_text_options_in_order_and_instruction():
    prompt = mb.bare_prompt(CASE, ["contexto", "pergunta"], "opcoes", ["B", "A"])
    assert prompt.startswith("Two devs.\n\nWhich?\n\nOptions:\n- B: services\n- A: monolith")
    assert prompt.endswith(mb.INSTRUCTION)


def test_parse_choice_accepts_only_known_letters():
    assert mb.parse_choice('Sure: {"choice": "b", "reason": "x"}', ["A", "B"]) == "B"
    assert mb.parse_choice('{"choice": "C"}', ["A", "B"]) is None
    assert mb.parse_choice("no json", ["A", "B"]) is None


def test_verdict_marks_a_miss_when_the_majority_is_wrong():
    assert mb.verdict(["B", "B", "A"], ["A"]) == {"choices": ["B", "B", "A"], "majority": "B", "hits": 1, "miss": True}
    assert mb.verdict(["A", None, "A"], ["A"])["miss"] is False
    assert mb.verdict([None, None], ["A"])["miss"] is True
