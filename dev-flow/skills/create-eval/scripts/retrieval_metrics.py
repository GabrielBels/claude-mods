#!/usr/bin/env python3
"""Score retrieval runs against a golden set: hit@k, recall@k, precision@k, MRR@k, nDCG@k and latency.

The golden set is a JSON file with a `queries` list (or a bare list) of records in the format of
`references/retrieval-evals.md`: `id`, `question`, `expected` (ids of the relevant documents, best first) and,
optionally, `relevance` (graded relevance per document id, 0-3), `category`, `phrasing`, `source` and `split`.
The runs are a JSONL file, one line per query and mode: `{"query": "<id>", "mode": "<name>", "ranked":
["<doc id>", ...], "latency_ms": 12.5}`.

It prints one table per slice (all queries, then each value of every `--by` field) with a row per mode, and with
`--compare A B` the paired result: on how many queries B ranks the first relevant document higher, lower or the
same as A, and which queries B loses. Queries whose `expected` is empty (no answer in the corpus) are counted
apart and left out of the ranking metrics.

With `--threshold T`, run lines that carry `scores` (one per `ranked` entry, such as reranker scores) also get
`abstain` (share of no-answer queries whose top score is at most T, or that return nothing) and `keep` (share of
answerable queries with a relevant document in the top k whose first relevant document scores above T).

With `--check`, it first checks the golden set itself, which then needs a `documents` list of {id, content}: every
expected id exists, every keyword appears in an expected document (errors), and no question copies its document,
that is, has COPY_SHARE or more of its words in it, a question word counting when a document word starts with it
(warnings). The runs file is then optional.

Usage:
    python3 -I retrieval_metrics.py <golden.json> [<runs.jsonl>] [--check] [--k 5] [--by phrasing --by source]
        [--split holdout] [--compare vector hybrid] [--threshold 0] [--json out.json]
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path

COPY_SHARE = 0.8
STOPWORDS = set("""the a an of to in for and or is are was were be by on with what which how why does do did we our it
its that this when where who from as at not no can should would there their they them about into than then""".split())


def load_golden(path: Path) -> dict[str, dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    records = data["queries"] if isinstance(data, dict) else data
    golden = {}
    for number, record in enumerate(records, 1):
        for field in ("id", "expected"):
            if field not in record:
                raise ValueError(f"golden-set record {number} has no '{field}'")
        if record["id"] in golden:
            raise ValueError(f"duplicate query id in the golden set: {record['id']}")
        golden[record["id"]] = record
    return golden


def load_runs(path: Path, golden: dict[str, dict]) -> dict[str, dict[str, dict]]:
    """Return {mode: {query id: run}}; a run for a query the golden set lacks is an error."""
    runs: dict[str, dict[str, dict]] = {}
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            run = json.loads(line)
        except json.JSONDecodeError as error:
            raise ValueError(f"run line {number} is not valid JSON: {error.msg}") from error
        for field in ("query", "mode", "ranked"):
            if field not in run:
                raise ValueError(f"run line {number} has no '{field}'")
        if "scores" in run and len(run["scores"]) != len(run["ranked"]):
            raise ValueError(f"line {number}: 'scores' needs one value per 'ranked' entry")
        if run["query"] not in golden:
            raise ValueError(f"line {number}: query {run['query']} is not in the golden set")
        if run["query"] in runs.get(run["mode"], {}):
            raise ValueError(f"line {number}: duplicate run for mode {run['mode']}, query {run['query']}")
        runs.setdefault(run["mode"], {})[run["query"]] = run
    return runs


def gains(record: dict) -> dict[str, float]:
    """Graded relevance per document; without `relevance`, every expected document counts 1."""
    if record.get("relevance"):
        return {doc: float(grade) for doc, grade in record["relevance"].items() if grade > 0}
    return {doc: 1.0 for doc in record["expected"]}


def score_query(record: dict, ranked: list[str], k: int) -> dict[str, float]:
    relevant = set(record["expected"])
    # A chunked index can return one document several times: only the first k results reach the user or the
    # prompt, and a document among them counts once, at its best position.
    top = list(dict.fromkeys(ranked[:k]))
    hits = [doc for doc in top if doc in relevant]
    first = next((i for i, doc in enumerate(top, 1) if doc in relevant), None)
    grade = gains(record)
    dcg = sum((2 ** grade.get(doc, 0.0) - 1) / math.log2(i + 1) for i, doc in enumerate(top, 1))
    ideal = sorted(grade.values(), reverse=True)[:k]
    idcg = sum((2 ** g - 1) / math.log2(i + 1) for i, g in enumerate(ideal, 1))
    return {
        "hit": 1.0 if hits else 0.0,
        "recall": len(hits) / len(relevant),
        "precision": len(hits) / k,
        "rr": 1.0 / first if first else 0.0,
        "ndcg": dcg / idcg if idcg else 0.0,
    }


def words(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9_./:-]+", text.lower()) if len(w) > 2 and w not in STOPWORDS]


def check_set(path: Path) -> tuple[list[str], list[str]]:
    """Return (errors, warnings) about the golden set itself."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or "documents" not in data:
        raise ValueError("--check needs a golden set with a `documents` list")
    docs = {}
    for number, doc in enumerate(data["documents"], 1):
        if "id" not in doc or "content" not in doc:
            raise ValueError(f"document {number} needs 'id' and 'content'")
        docs[doc["id"]] = (doc["content"] + " " + " ".join(doc.get("tags", []))).lower()
    errors, warnings = [], []
    for query in load_golden(path).values():
        qid, expected = query["id"], query["expected"]
        errors += [f"{qid}: expected document {d} is not in `documents`" for d in expected if d not in docs]
        text = " ".join(docs.get(d, "") for d in expected)
        errors += [f"{qid}: keyword '{kw}' is in no expected document"
                   for kw in query.get("keywords", []) if kw.lower() not in text]
        question, found = words(query.get("question", "")), words(text)
        if question and found:
            share = sum(any(d.startswith(w) for d in found) for w in question) / len(question)
            if share >= COPY_SHARE:
                warnings.append(f"{qid}: {share:.0%} of the question's words are in its expected document")
    return errors, warnings


def threshold_rates(golden: dict[str, dict], by_query: dict[str, dict], ids: list[str], k: int,
                    threshold: float) -> dict[str, float | None]:
    """Abstention on no-answer queries and keep rate on answered ones, from the runs' `scores`."""
    if any("scores" not in by_query[q] for q in ids):
        return {"abstain": None, "keep": None}
    no_answer = [q for q in ids if not golden[q]["expected"]]
    abstained = [q for q in no_answer if not by_query[q]["scores"] or by_query[q]["scores"][0] <= threshold]
    kept, found = 0, 0
    for q in ids:
        if not golden[q]["expected"]:
            continue
        run = by_query[q]
        first = next((i for i, doc in enumerate(run["ranked"][:k]) if doc in golden[q]["expected"]), None)
        if first is not None:
            found += 1
            kept += run["scores"][first] > threshold
    return {"abstain": len(abstained) / len(no_answer) if no_answer else None,
            "keep": kept / found if found else None}


def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    index = max(0, math.ceil(pct / 100 * len(ordered)) - 1)
    return ordered[index]


def summarize(golden: dict[str, dict], runs: dict[str, dict[str, dict]], ids: list[str], k: int,
              threshold: float | None = None) -> dict:
    answerable = [q for q in ids if golden[q]["expected"]]
    rows = {}
    for mode, by_query in runs.items():
        missing = [q for q in ids if q not in by_query]
        if missing:
            raise ValueError(f"mode {mode} has no run for: {', '.join(missing[:5])}")
        scores = [score_query(golden[q], by_query[q]["ranked"], k) for q in answerable]
        latencies = [by_query[q]["latency_ms"] for q in ids if "latency_ms" in by_query[q]]
        mean = (lambda key: sum(s[key] for s in scores) / len(scores)) if scores else (lambda key: None)
        rows[mode] = {
            "n": len(answerable),
            f"hit@{k}": mean("hit"),
            f"recall@{k}": mean("recall"),
            f"precision@{k}": mean("precision"),
            f"mrr@{k}": mean("rr"),
            f"ndcg@{k}": mean("ndcg"),
            "p50_ms": percentile(latencies, 50),
            "p95_ms": percentile(latencies, 95),
        }
        if threshold is not None:
            rows[mode].update(threshold_rates(golden, by_query, ids, k, threshold))
    return {"queries": len(ids), "no_answer": len(ids) - len(answerable), "modes": rows}


def compare(golden: dict[str, dict], runs: dict[str, dict[str, dict]], ids: list[str], k: int,
            base: str, other: str) -> dict:
    for mode in (base, other):
        if mode not in runs:
            raise ValueError(f"no runs for mode {mode}")
    wins, losses, ties = [], [], 0
    for q in ids:
        if not golden[q]["expected"]:
            continue
        a = score_query(golden[q], runs[base][q]["ranked"], k)["rr"]
        b = score_query(golden[q], runs[other][q]["ranked"], k)["rr"]
        if b > a:
            wins.append(q)
        elif b < a:
            losses.append(q)
        else:
            ties += 1
    return {"base": base, "other": other, "better": len(wins), "worse": len(losses), "same": ties,
            "worse_queries": losses}


def slices(golden: dict[str, dict], ids: list[str], fields: list[str]) -> list[tuple[str, list[str]]]:
    result = [("all", ids)]
    for field in fields:
        values = sorted({str(golden[q].get(field, "-")) for q in ids})
        result += [(f"{field}={v}", [q for q in ids if str(golden[q].get(field, "-")) == v]) for v in values]
    return result


def fmt(value: float | None, digits: int = 3) -> str:
    return "-" if value is None else f"{value:.{digits}f}"


def to_markdown(report: dict, k: int) -> str:
    metrics = [f"hit@{k}", f"recall@{k}", f"precision@{k}", f"mrr@{k}", f"ndcg@{k}"]
    if report.get("threshold") is not None:
        metrics += ["abstain", "keep"]
    lines = []
    for name, summary in report["slices"].items():
        lines += [f"### {name} ({summary['queries']} queries, {summary['no_answer']} without an answer)", "",
                  "| mode | n | " + " | ".join(metrics) + " | p50 ms | p95 ms |",
                  "|---|---|" + "---|" * len(metrics) + "---|---|"]
        for mode, row in summary["modes"].items():
            cells = [fmt(row[m]) for m in metrics] + [fmt(row["p50_ms"], 0), fmt(row["p95_ms"], 0)]
            lines.append(f"| {mode} | {row['n']} | " + " | ".join(cells) + " |")
        lines.append("")
    for name, paired in report.get("compare", {}).items():
        lines.append(f"Paired, {name}: {paired['other']} ranks the first relevant document higher than "
                     f"{paired['base']} on {paired['better']} queries, lower on {paired['worse']}, "
                     f"the same on {paired['same']}.")
        if paired["worse_queries"]:
            lines.append("Worse on: " + ", ".join(paired["worse_queries"]))
        lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("golden", type=Path)
    parser.add_argument("runs", type=Path, nargs="?")
    parser.add_argument("--check", action="store_true", help="check the golden set itself (needs `documents`)")
    parser.add_argument("--k", type=int, default=5)
    parser.add_argument("--by", action="append", default=[], help="golden-set field to slice by (repeatable)")
    parser.add_argument("--split", help="score only the queries whose `split` field has this value")
    parser.add_argument("--compare", nargs=2, metavar=("BASE", "OTHER"))
    parser.add_argument("--threshold", type=float, help="score cut for abstain and keep (needs `scores` in runs)")
    parser.add_argument("--json", type=Path, help="also write the report as JSON")
    args = parser.parse_args(argv)
    if args.k < 1:
        parser.error("--k must be at least 1")

    if args.runs is None and not args.check:
        parser.error("give a runs file, --check, or both")

    try:
        if args.check:
            errors, warnings = check_set(args.golden)
            for line in errors + warnings:
                print(("error: " if line in errors else "warning: ") + line)
            print(f"Golden set check: {len(errors)} error(s), {len(warnings)} warning(s).")
            if errors:
                return 1
            if args.runs is None:
                return 0
        golden = load_golden(args.golden)
        runs = load_runs(args.runs, golden)
        ids = sorted(q for q, r in golden.items() if args.split is None or r.get("split") == args.split)
        if not ids:
            raise ValueError("no query left to score")
        report: dict = {"k": args.k, "threshold": args.threshold, "slices": {}}
        for name, subset in slices(golden, ids, args.by):
            report["slices"][name] = summarize(golden, runs, subset, args.k, args.threshold)
            if args.compare:
                report.setdefault("compare", {})[name] = compare(golden, runs, subset, args.k, *args.compare)
    except (ValueError, KeyError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1

    print(to_markdown(report, args.k))
    if args.json:
        args.json.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
