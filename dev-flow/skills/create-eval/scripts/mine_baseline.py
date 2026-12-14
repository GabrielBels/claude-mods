#!/usr/bin/env python3
"""Ask the bare model each multiple-choice scenario of a bank, with no skill and no tools, and report where it misses.

Use it to find scenarios that are hard for the model that builds the skill: the ones it gets wrong alone are where
a second agent or a skill can add something. Each sample shows the options in a different order (the original,
then reversed, alternately), so position bias does not decide the result.

Usage:
    python mine_baseline.py <bank.yaml> [--only GLOB] [--samples 3] [--model M] [-j 4] [--json out.json]
        [--options-field opcoes] [--expected-field esperado] [--text-fields contexto,pergunta]
"""
from __future__ import annotations

import argparse
import fnmatch
import json
import sys
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_cases import load_bank, resolve_cases  # noqa: E402
from run_cases import claude  # noqa: E402

INSTRUCTION = (
    "Pick the option you would choose for this decision. Reply with one JSON object on one line and nothing "
    'else: {"choice": "<option letter>", "reason": "<at most two sentences>"}'
)


def order_for(sample: int, keys: list[str]) -> list[str]:
    return list(keys) if sample % 2 == 0 else list(reversed(keys))


def bare_prompt(case: dict, text_fields: list[str], options_field: str, order: list[str]) -> str:
    parts = [str(case[f]).strip() for f in text_fields]
    options = "\n".join(f"- {k}: {case[options_field][k]}" for k in order)
    return "\n\n".join(parts + [f"Options:\n{options}", INSTRUCTION])


def parse_choice(reply: str, keys: list[str]) -> str | None:
    start, end = reply.find("{"), reply.rfind("}")
    if start == -1 or end == -1:
        return None
    try:
        choice = str(json.loads(reply[start:end + 1]).get("choice", "")).strip().upper()
    except json.JSONDecodeError:
        return None
    return choice if choice in keys else None


def verdict(choices: list[str | None], expected: list[str]) -> dict:
    counted = Counter(c for c in choices if c)
    top = counted.most_common(1)[0][0] if counted else None
    hits = sum(1 for c in choices if c in expected)
    return {"choices": choices, "majority": top, "hits": hits, "miss": top is None or top not in expected}


def ask(case: dict, sample: int, args, workdir: Path) -> str | None:
    keys = list(case[args.options_field])
    prompt = bare_prompt(case, args.text_fields, args.options_field, order_for(sample, keys))
    cli = ["--output-format", "json", "--tools", "", "--no-session-persistence"]
    if args.model:
        cli += ["--model", args.model]
    try:
        proc = claude(prompt, cli, workdir, timeout=300)
        reply = json.loads(proc.stdout).get("result", "") if proc.stdout.strip().startswith("{") else proc.stdout
    except Exception:  # a failed sample counts as no answer
        return None
    return parse_choice(reply, keys)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("bank", type=Path)
    parser.add_argument("--only", help="glob on case ids")
    parser.add_argument("--samples", type=int, default=3)
    parser.add_argument("--model")
    parser.add_argument("-j", "--concurrency", type=int, default=4)
    parser.add_argument("--options-field", default="opcoes")
    parser.add_argument("--expected-field", default="esperado")
    parser.add_argument("--text-fields", default="contexto,pergunta", type=lambda s: s.split(","))
    parser.add_argument("--json", type=Path)
    args = parser.parse_args(argv)

    cases = [c for c in resolve_cases(load_bank(args.bank)) if not args.only or fnmatch.fnmatch(c["id"], args.only)]
    cases = [c for c in cases if args.options_field in c and args.expected_field in c]
    workdir = Path(tempfile.mkdtemp(prefix="ce-mine-"))
    jobs = [(c, s) for c in cases for s in range(args.samples)]
    with ThreadPoolExecutor(max_workers=max(1, args.concurrency)) as pool:
        answers = list(pool.map(lambda job: ask(job[0], job[1], args, workdir), jobs))

    report = []
    print("| case | choices | majority | expected | result |\n|---|---|---|---|---|")
    for case in cases:
        choices = [a for (c, _), a in zip(jobs, answers) if c is case]
        v = verdict(choices, case[args.expected_field])
        report.append({"id": case["id"], **v, "expected": case[args.expected_field]})
        print(f"| {case['id']} | {' '.join(c or '?' for c in choices)} | {v['majority'] or '?'} | "
              f"{'/'.join(case[args.expected_field])} | {'MISS' if v['miss'] else 'hit'} |")
    misses = [r["id"] for r in report if r["miss"]]
    print(f"\n{len(misses)} of {len(report)} missed: {', '.join(misses) or 'none'}")
    if args.json:
        args.json.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
