#!/usr/bin/env python3
"""Summarize eval results by category and by grader.

Reads `result.json` files from `claude plugin eval --json` or from run_cases.py, groups the runs by a case tag,
and prints a markdown table: runs, mean weighted score and the pass rate of each grader slug (the grader file
name without its number, such as `decisao` for `01-decisao.md`). Failures are listed below the table.

Usage:
    python metrics.py <result.json> [<result.json> ...] [--skip-tag second-opinion] [--json out.json]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import yaml


def _slug(name: str) -> str:
    return re.sub(r"^\d+-", "", Path(name).stem)


def _tags_from_prompt(markdown: str) -> list[str]:
    if not markdown.startswith("---"):
        return []
    end = markdown.find("\n---", 3)
    meta = yaml.safe_load(markdown[3:end]) if end != -1 else {}
    return list((meta or {}).get("tags") or [])


def _last_answer(subagents: list[dict]) -> list[str]:
    """The subagent whose answer the run used: the last one that returned text. An earlier call that returned
    only an error message (a usage limit, say) still counts as answered, so the last one wins."""
    answered = [s["type"] for s in subagents if s.get("answered")]
    return answered[-1:]


def load_runs(path: Path, arm: str = "with") -> list[dict]:
    """Normalize either result format into one dict per run."""
    data = json.loads(path.read_text(encoding="utf-8"))
    runs = []
    if data.get("runner") == "create-eval/run_cases":
        for case in data["cases"]:
            for run in case["runs"]:
                runs.append({
                    "case": case["name"],
                    "tags": case.get("tags") or [],
                    "score": run.get("score", 0.0),
                    "graders": [{"slug": g.get("slug") or _slug(g["name"]), "passed": bool(g["passed"]),
                                 "weight": g.get("weight", 1)} for g in run.get("graders", [])],
                    "answered_by": _last_answer(run.get("subagents", [])),
                    "error": run.get("error"),
                    "source": str(path),
                })
        return runs
    root = Path((data.get("suite") or {}).get("root") or ".")
    for case in data.get("cases", []):
        tags = case.get("tags") or _tags_from_prompt(case.get("promptMarkdown", ""))
        prompt_file = root / case.get("dir", "") / "prompt.md"
        if not tags and case.get("dir") and prompt_file.exists():
            tags = _tags_from_prompt(prompt_file.read_text(encoding="utf-8"))
        for run in (case.get("arms") or {}).get(arm, []):
            runs.append({
                "case": case["name"],
                "tags": tags,
                "score": run.get("score", 0.0),
                "graders": [{"slug": _slug(g["name"]), "passed": bool(g["passed"]), "weight": g.get("weight", 1)}
                            for g in run.get("graders", [])],
                "answered_by": None,
                "error": run.get("error"),
                "source": str(path),
            })
    return runs


def category(tags: list[str], skip: set[str]) -> str:
    kept = [t for t in tags if t not in skip]
    return kept[-1] if kept else "(untagged)"


def summarize(runs: list[dict], skip: set[str]) -> dict:
    groups: dict[str, list[dict]] = defaultdict(list)
    for run in runs:
        groups[category(run["tags"], skip)].append(run)
    slugs = []
    for run in runs:
        for g in run["graders"]:
            if g["slug"] not in slugs:
                slugs.append(g["slug"])

    def row(items: list[dict]) -> dict:
        out = {"runs": len(items), "score": sum(r["score"] for r in items) / len(items) if items else 0.0}
        for slug in slugs:
            graded = [g["passed"] for r in items for g in r["graders"] if g["slug"] == slug]
            out[slug] = (sum(graded) / len(graded)) if graded else None
        answered = [t for r in items for t in (r["answered_by"] or [])]
        if any(r["answered_by"] is not None for r in items):
            out["answered_by"] = {t: answered.count(t) for t in sorted(set(answered))}
        return out

    table = {name: row(items) for name, items in sorted(groups.items())}
    table["total"] = row(runs)
    failures = [{"case": r["case"], "failed": [g["slug"] for g in r["graders"] if not g["passed"]],
                 "error": r["error"]} for r in runs if r["error"] or any(not g["passed"] for g in r["graders"])]
    return {"slugs": slugs, "table": table, "failures": failures}


def to_markdown(summary: dict) -> str:
    slugs = summary["slugs"]
    has_answered = any("answered_by" in row for row in summary["table"].values())
    head = ["category", "runs", "score", *slugs] + (["answered by"] if has_answered else [])
    lines = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    for name, row in summary["table"].items():
        cells = [f"**{name}**" if name == "total" else name, str(row["runs"]), f"{row['score']:.2f}"]
        cells += ["—" if row[s] is None else f"{row[s]:.0%}" for s in slugs]
        if has_answered:
            answered = row.get("answered_by") or {}
            cells.append(", ".join(f"{k} {v}" for k, v in answered.items()) or "—")
        lines.append("| " + " | ".join(cells) + " |")
    if summary["failures"]:
        lines += ["", "Failures:"]
        for f in summary["failures"]:
            detail = ", ".join(f["failed"]) or "—"
            lines.append(f"- {f['case']}: {detail}" + (f" (error: {f['error'][:120]})" if f["error"] else ""))
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("results", nargs="+", type=Path)
    parser.add_argument("--skip-tag", action="append", default=[], help="tag that is not a category (repeatable)")
    parser.add_argument("--arm", default="with", help="plugin eval arm to read (with or without)")
    parser.add_argument("--json", type=Path, help="also write the summary as JSON")
    args = parser.parse_args(argv)

    runs = [run for path in args.results for run in load_runs(path, args.arm)]
    if not runs:
        print("no runs found", file=sys.stderr)
        return 1
    summary = summarize(runs, set(args.skip_tag))
    print(to_markdown(summary))
    if args.json:
        args.json.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
