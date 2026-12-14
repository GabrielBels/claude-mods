import json
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import retrieval_metrics as rm  # noqa: E402

GOLDEN = {"queries": [
    {"id": "q1", "question": "a", "expected": ["d1"], "phrasing": "identifier", "split": "tune"},
    {"id": "q2", "question": "b", "expected": ["d2", "d3"], "phrasing": "paraphrase", "split": "holdout"},
    {"id": "q3", "question": "c", "expected": [], "phrasing": "paraphrase", "split": "holdout"},
]}

RUNS = [
    {"query": "q1", "mode": "vector", "ranked": ["d9", "d1"], "latency_ms": 10},
    {"query": "q2", "mode": "vector", "ranked": ["d2", "d3"], "latency_ms": 20},
    {"query": "q3", "mode": "vector", "ranked": ["d1"], "latency_ms": 30},
    {"query": "q1", "mode": "hybrid", "ranked": ["d1"], "latency_ms": 40},
    {"query": "q2", "mode": "hybrid", "ranked": ["d9", "d8", "d7", "d6", "d5", "d2"], "latency_ms": 50},
    {"query": "q3", "mode": "hybrid", "ranked": [], "latency_ms": 60},
]


def write(tmp_path, golden=GOLDEN, runs=RUNS):
    g = tmp_path / "golden.json"
    g.write_text(json.dumps(golden), encoding="utf-8")
    r = tmp_path / "runs.jsonl"
    r.write_text("\n".join(json.dumps(x) for x in runs), encoding="utf-8")
    return g, r


def test_score_query_single_relevant_document():
    s = rm.score_query({"expected": ["d1"]}, ["d9", "d1", "d8"], k=5)
    assert s["hit"] == 1.0
    assert s["recall"] == 1.0
    assert s["precision"] == pytest.approx(1 / 5)
    assert s["rr"] == 0.5
    assert s["ndcg"] == pytest.approx(1 / math.log2(3))


def test_score_query_counts_a_repeated_document_once():
    s = rm.score_query({"expected": ["d1"]}, ["d1", "d1", "d9"], k=5)
    assert s["recall"] == 1.0
    assert s["ndcg"] == pytest.approx(1.0)
    assert s["precision"] == pytest.approx(1 / 5)


def test_score_query_ignores_a_document_pushed_below_k_by_repeats():
    s = rm.score_query({"expected": ["d1"]}, ["d9"] * 5 + ["d1"], k=5)
    assert s == {"hit": 0.0, "recall": 0.0, "precision": 0.0, "rr": 0.0, "ndcg": 0.0}


def test_score_query_relevant_document_below_k_scores_zero():
    s = rm.score_query({"expected": ["d1"]}, ["d9", "d8", "d1"], k=2)
    assert s == {"hit": 0.0, "recall": 0.0, "precision": 0.0, "rr": 0.0, "ndcg": 0.0}


def test_score_query_uses_graded_relevance_for_ndcg():
    record = {"expected": ["d1", "d2"], "relevance": {"d1": 3, "d2": 1}}
    best = rm.score_query(record, ["d1", "d2"], k=5)["ndcg"]
    swapped = rm.score_query(record, ["d2", "d1"], k=5)["ndcg"]
    assert best == pytest.approx(1.0)
    assert swapped < best


def test_summarize_leaves_unanswerable_queries_out_of_ranking_metrics():
    golden = {q["id"]: q for q in GOLDEN["queries"]}
    runs = {}
    for run in RUNS:
        runs.setdefault(run["mode"], {})[run["query"]] = run
    summary = rm.summarize(golden, runs, ["q1", "q2", "q3"], k=5)
    assert summary["no_answer"] == 1
    vector = summary["modes"]["vector"]
    assert vector["n"] == 2
    assert vector["mrr@5"] == pytest.approx((0.5 + 1.0) / 2)
    assert vector["recall@5"] == pytest.approx(1.0)
    assert vector["p50_ms"] == 20
    assert vector["p95_ms"] == 30
    hybrid = summary["modes"]["hybrid"]
    assert hybrid["hit@5"] == pytest.approx(0.5)


def test_compare_lists_the_queries_the_other_mode_loses():
    golden = {q["id"]: q for q in GOLDEN["queries"]}
    runs = {}
    for run in RUNS:
        runs.setdefault(run["mode"], {})[run["query"]] = run
    paired = rm.compare(golden, runs, ["q1", "q2", "q3"], 5, "vector", "hybrid")
    assert (paired["better"], paired["worse"], paired["same"]) == (1, 1, 0)
    assert paired["worse_queries"] == ["q2"]


def test_main_slices_by_field_and_filters_split(tmp_path, capsys):
    g, r = write(tmp_path)
    out = tmp_path / "report.json"
    assert rm.main([str(g), str(r), "--by", "phrasing", "--split", "holdout",
                    "--compare", "vector", "hybrid", "--json", str(out)]) == 0
    report = json.loads(out.read_text(encoding="utf-8"))
    assert set(report["slices"]) == {"all", "phrasing=paraphrase"}
    assert report["slices"]["all"]["queries"] == 2
    assert "Worse on: q2" in capsys.readouterr().out


def test_main_rejects_a_mode_missing_a_query(tmp_path, capsys):
    g, r = write(tmp_path, runs=RUNS[:5])
    assert rm.main([str(g), str(r)]) == 1
    assert "mode hybrid has no run for: q3" in capsys.readouterr().err


def test_main_rejects_a_run_for_an_unknown_query(tmp_path, capsys):
    g, r = write(tmp_path, runs=RUNS + [{"query": "q9", "mode": "vector", "ranked": []}])
    assert rm.main([str(g), str(r)]) == 1
    assert "q9 is not in the golden set" in capsys.readouterr().err


def test_load_golden_rejects_duplicate_ids(tmp_path):
    g, _ = write(tmp_path, golden=[{"id": "q1", "expected": []}, {"id": "q1", "expected": []}])
    with pytest.raises(ValueError, match="duplicate"):
        rm.load_golden(g)


def test_main_rejects_a_duplicate_run(tmp_path, capsys):
    g, r = write(tmp_path, runs=RUNS + [RUNS[0]])
    assert rm.main([str(g), str(r)]) == 1
    assert "duplicate run for mode vector, query q1" in capsys.readouterr().err


def test_main_names_a_missing_field(tmp_path, capsys):
    g, r = write(tmp_path, runs=[{"query": "q1", "mode": "vector"}])
    assert rm.main([str(g), str(r)]) == 1
    assert "run line 1 has no 'ranked'" in capsys.readouterr().err


def test_main_names_the_line_of_invalid_json(tmp_path, capsys):
    g, _ = write(tmp_path)
    r = tmp_path / "bad.jsonl"
    r.write_text(json.dumps(RUNS[0]) + "\n{bad\n", encoding="utf-8")
    assert rm.main([str(g), str(r)]) == 1
    assert "run line 2 is not valid JSON" in capsys.readouterr().err


@pytest.mark.parametrize("k", ["0", "-1"])
def test_main_rejects_k_below_one(tmp_path, capsys, k):
    g, r = write(tmp_path)
    with pytest.raises(SystemExit) as exit_info:
        rm.main([str(g), str(r), f"--k={k}"])
    assert exit_info.value.code == 2
    assert "--k must be at least 1" in capsys.readouterr().err


def test_threshold_rates_abstain_on_no_answer_and_keep_on_answered():
    golden = {"a": {"expected": ["d1"]}, "b": {"expected": ["d2"]}, "n1": {"expected": []}, "n2": {"expected": []}}
    by_query = {
        "a": {"ranked": ["d9", "d1"], "scores": [3.0, 1.5]},
        "b": {"ranked": ["d2"], "scores": [-0.5]},
        "n1": {"ranked": ["d3"], "scores": [-2.0]},
        "n2": {"ranked": ["d4"], "scores": [0.7]},
    }
    rates = rm.threshold_rates(golden, by_query, ["a", "b", "n1", "n2"], k=5, threshold=0.0)
    assert rates == {"abstain": 0.5, "keep": 0.5}


def test_threshold_rates_need_scores_on_every_run():
    golden = {"a": {"expected": ["d1"]}}
    assert rm.threshold_rates(golden, {"a": {"ranked": ["d1"]}}, ["a"], 5, 0.0) == {"abstain": None, "keep": None}


def test_main_reports_abstain_and_keep_with_threshold(tmp_path, capsys):
    runs = [dict(r, scores=[1.0] * len(r["ranked"])) for r in RUNS]
    g, r = write(tmp_path, runs=runs)
    assert rm.main([str(g), str(r), "--threshold", "0"]) == 0
    out = capsys.readouterr().out
    assert "| abstain | keep |" in out


def test_check_flags_missing_ids_absent_keywords_and_copied_questions(tmp_path, capsys):
    golden = {
        "documents": [{"id": "d1", "content": "We pinned the payments client to v3 because v4 drops idempotency keys."}],
        "queries": [
            {"id": "q1", "question": "Why did we pin the payments client to v3?", "expected": ["d1"]},
            {"id": "q2", "question": "Which library version avoids losing retries?", "expected": ["d1"],
             "keywords": ["v3", "rate limit"]},
            {"id": "q3", "question": "Where are invoices archived?", "expected": ["d7"]},
        ],
    }
    g, _ = write(tmp_path, golden=golden)
    assert rm.main([str(g), "--check"]) == 1
    out = capsys.readouterr().out
    assert "warning: q1:" in out
    assert "error: q2: keyword 'rate limit' is in no expected document" in out
    assert "error: q3: expected document d7 is not in `documents`" in out
    assert "q2: " not in out.replace("error: q2: keyword", "")


def test_check_passes_a_clean_set_without_runs(tmp_path, capsys):
    golden = {"documents": [{"id": "d1", "content": "Nightly export runs at 02:00 UTC."}],
              "queries": [{"id": "q1", "question": "When does the overnight data dump happen?", "expected": ["d1"]}]}
    g, _ = write(tmp_path, golden=golden)
    assert rm.main([str(g), "--check"]) == 0
    assert "0 error(s), 0 warning(s)" in capsys.readouterr().out


def test_main_needs_runs_or_check(tmp_path):
    g, _ = write(tmp_path)
    with pytest.raises(SystemExit):
        rm.main([str(g)])


def test_check_then_scores_the_runs_when_the_set_is_clean(tmp_path, capsys):
    golden = dict(GOLDEN, documents=[{"id": d, "content": "unrelated text"} for d in ("d1", "d2", "d3")])
    g, r = write(tmp_path, golden=golden)
    assert rm.main([str(g), str(r), "--check"]) == 0
    out = capsys.readouterr().out
    assert "0 error(s)" in out and "| hybrid |" in out


def test_check_errors_stop_before_scoring(tmp_path, capsys):
    golden = dict(GOLDEN, documents=[{"id": "d1", "content": "x"}])
    g, r = write(tmp_path, golden=golden)
    assert rm.main([str(g), str(r), "--check"]) == 1
    assert "| hybrid |" not in capsys.readouterr().out


def test_threshold_rates_count_an_empty_result_as_abstaining():
    golden = {"n": {"expected": []}}
    rates = rm.threshold_rates(golden, {"n": {"ranked": [], "scores": []}}, ["n"], 5, 0.0)
    assert rates["abstain"] == 1.0


def test_check_does_not_match_a_question_word_inside_a_longer_document_word(tmp_path, capsys):
    golden = {"documents": [{"id": "d1", "content": "The latest report showed the import paused because of a timeout."}],
              "queries": [{"id": "q1", "question": "Which port does the test use?", "expected": ["d1"]}]}
    g, _ = write(tmp_path, golden=golden)
    assert rm.main([str(g), "--check"]) == 0
    assert "0 warning(s)" in capsys.readouterr().out


def test_check_names_the_record_without_expected(tmp_path, capsys):
    golden = {"documents": [{"id": "d1", "content": "x"}], "queries": [{"id": "q1", "question": "y"}]}
    g, _ = write(tmp_path, golden=golden)
    assert rm.main([str(g), "--check"]) == 1
    assert "golden-set record 1 has no 'expected'" in capsys.readouterr().err


@pytest.mark.parametrize("scores", [[1.0], []])
def test_load_runs_rejects_scores_not_matching_ranked(tmp_path, capsys, scores):
    golden = {"queries": [{"id": "n", "question": "x", "expected": []}]}
    g, r = write(tmp_path, golden=golden, runs=[{"query": "n", "mode": "rerank", "ranked": ["d1", "d2"], "scores": scores}])
    assert rm.main([str(g), str(r), "--threshold", "0"]) == 1
    assert "'scores' needs one value per 'ranked' entry" in capsys.readouterr().err
