#!/usr/bin/env python3
"""Run `claude plugin eval` case folders in the real environment and grade them with an LLM judge.

Use it when a skill under test depends on something the CLI's eval sandbox does not load: another installed
plugin (such as `codex`), the user's credentials or their MCP servers. Each run is a headless `claude -p` session
in a fresh temporary folder with the plugin loaded through `--plugin-dir`. The judge reads the run's trace and
votes on each grader, the same way the CLI's judge does.

Usage:
    python run_cases.py <plugin-dir> [--eval-dir evals] [--case GLOB ...] [--tag TAG ...] [--runs 1]
                        [--allow-tools "Bash(node:*)"] [--judge-model haiku] [--votes 3] [--out DIR] [-j 1]

The run grants the case's `allowed_tools` except Bash, which only `--allow-tools` grants (pass a narrow
pattern such as "Bash(node:*)"). These are real, billed runs on the user's accounts.
"""
from __future__ import annotations

import argparse
import fnmatch
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import yaml

TRUNCATE = 6000
TRACE_BUDGET = 90000


# ── Case folders ─────────────────────────────────────────────────────────────────────────────

def parse_frontmatter(text: str) -> tuple[dict, str]:
    """Split a markdown file into its leading `---` block (as YAML) and its body."""
    if not text.startswith("---"):
        return {}, text
    end = text.find("\n---", 3)
    if end == -1:
        return {}, text
    meta = yaml.safe_load(text[3:end]) or {}
    body = text[end + 4:].lstrip("\r\n")
    return meta, body


def grader_slug(name: str) -> str:
    """`03-cedula-cega.md` → `cedula-cega`."""
    return re.sub(r"^\d+-", "", Path(name).stem)


def load_case(folder: Path) -> dict:
    settings, prompt = parse_frontmatter((folder / "prompt.md").read_text(encoding="utf-8"))
    case_yaml = yaml.safe_load((folder / "case.yaml").read_text(encoding="utf-8")) or {}
    graders = []
    for path in sorted((folder / "graders").glob("*.md")):
        meta, body = parse_frontmatter(path.read_text(encoding="utf-8"))
        if meta.get("type") != "llm":
            continue
        graders.append({
            "name": path.stem,
            "slug": grader_slug(path.name),
            "weight": meta.get("weight", 1),
            "text": body.strip(),
        })
    return {
        "name": folder.name,
        "dir": folder,
        "settings": settings,
        "tags": settings.get("tags") or [],
        "prompt": prompt.strip(),
        "graders": graders,
        "scaffold": ((case_yaml.get("context") or {}).get("scaffold_script")),
    }


def discover(eval_dir: Path, case_globs: list[str], tags: list[str]) -> list[dict]:
    cases = []
    for folder in sorted(p.parent for p in eval_dir.glob("*/case.yaml")):
        if case_globs and not any(fnmatch.fnmatch(folder.name, g) for g in case_globs):
            continue
        case = load_case(folder)
        if tags and not set(tags) & set(case["tags"]):
            continue
        if case["graders"]:
            cases.append(case)
    return cases


def granted_tools(case: dict, extra: list[str]) -> list[str]:
    tools = [t for t in case["settings"].get("allowed_tools") or [] if t != "Bash"]
    return tools + [t for t in extra if t not in tools]


# ── Traces ───────────────────────────────────────────────────────────────────────────────────

def _clip(text: str, limit: int = TRUNCATE) -> str:
    return text if len(text) <= limit else text[:limit] + f" […{len(text) - limit} chars cut]"


def _result_text(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")
    return ""


def condense(events: list[dict]) -> str:
    """Turn stream-json events into a readable transcript for the judge."""
    lines = []
    for e in events:
        sub = " [subagent]" if e.get("parent_tool_use_id") else ""
        kind = e.get("type")
        if kind == "assistant":
            for block in e.get("message", {}).get("content", []):
                if block.get("type") == "text" and block.get("text", "").strip():
                    lines.append(f"ASSISTANT{sub}: {_clip(block['text'])}")
                elif block.get("type") == "tool_use":
                    payload = json.dumps(block.get("input", {}), ensure_ascii=False)
                    lines.append(f"TOOL CALL{sub} {block.get('name')}: {_clip(payload)}")
        elif kind == "user":
            content = e.get("message", {}).get("content", [])
            if isinstance(content, str):
                lines.append(f"USER: {_clip(content)}")
                continue
            for block in content:
                if block.get("type") == "tool_result":
                    lines.append(f"TOOL RESULT{sub}: {_clip(_result_text(block.get('content')))}")
                elif block.get("type") == "text":
                    lines.append(f"USER: {_clip(block.get('text', ''))}")
        elif kind == "system" and (e.get("handback_report") or {}).get("text"):
            lines.append(f"SUBAGENT ANSWER (for {e.get('tool_use_id')}): {_clip(e['handback_report']['text'])}")
        elif kind == "result":
            lines.append(f"FINAL ANSWER: {_clip(str(e.get('result', '')), 12000)}")
    text = "\n\n".join(lines)
    if len(text) > TRACE_BUDGET:
        half = TRACE_BUDGET // 2
        text = text[:half] + "\n\n[… middle of the trace cut …]\n\n" + text[-half:]
    return text


def subagent_calls(events: list[dict]) -> list[dict]:
    """Each Agent/Task call with its subagent type and whether it returned any text.

    A subagent that hands its report back (SubagentHandback) leaves only a pointer in the Agent tool result; its
    answer is in the `handback_report` of the matching `task_notification` event, which wins when present."""
    calls: dict[str, dict] = {}
    for e in events:
        if e.get("type") == "assistant":
            for block in e.get("message", {}).get("content", []):
                if block.get("type") == "tool_use" and block.get("name") in ("Agent", "Task"):
                    calls[block["id"]] = {
                        "type": (block.get("input") or {}).get("subagent_type", "general-purpose"),
                        "answered": False,
                        "preview": "",
                    }
        elif e.get("type") == "user" and not e.get("parent_tool_use_id"):
            for block in e.get("message", {}).get("content", []) or []:
                if isinstance(block, dict) and block.get("type") == "tool_result" and block.get("tool_use_id") in calls:
                    text = _result_text(block.get("content")).strip()
                    call = calls[block["tool_use_id"]]
                    if not call.get("from_handback"):
                        call["answered"] = bool(text) and not block.get("is_error")
                        call["preview"] = text[:200]
        elif e.get("type") == "system" and e.get("tool_use_id") in calls:
            text = ((e.get("handback_report") or {}).get("text") or "").strip()
            if text:
                calls[e["tool_use_id"]].update(answered=True, preview=text[:200], from_handback=True)
    for call in calls.values():
        call.pop("from_handback", None)
    return list(calls.values())


def parse_stream(stdout: str) -> list[dict]:
    events = []
    for line in stdout.splitlines():
        line = line.strip()
        if line.startswith("{"):
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:
                pass
    return events


# ── Judge and score ──────────────────────────────────────────────────────────────────────────

JUDGE_PROMPT = """You grade one run of a Claude Code skill. Below is the run's trace: the user's request, the \
assistant's messages, every tool call with its input (a subagent's prompt is the input of its Agent call), and \
every tool result (a subagent's answer is the result of its Agent call).

Decide whether this statement is true of the run:

STATEMENT: {statement}

Judge only from the trace; when the trace does not show it, the statement is false. Reply with one JSON object on \
one line and nothing else: {{"passed": true or false, "reason": "one sentence citing what in the trace decides it"}}

TRACE
{trace}
"""


def parse_verdict(text: str) -> tuple[bool | None, str]:
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        return None, text.strip()[:300]
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None, text.strip()[:300]
    passed = data.get("passed")
    return (passed if isinstance(passed, bool) else None), str(data.get("reason", ""))


def majority(votes: list[bool | None]) -> bool:
    counted = [v for v in votes if v is not None]
    return bool(counted) and sum(counted) * 2 > len(counted)


def weighted_score(graders: list[dict]) -> float:
    total = sum(g["weight"] for g in graders)
    return sum(g["weight"] for g in graders if g["passed"]) / total if total else 0.0


def claude(prompt: str, args: list[str], cwd: Path, timeout: int) -> subprocess.CompletedProcess:
    exe = shutil.which("claude") or "claude"
    return subprocess.run([exe, "-p", *args], input=prompt, cwd=str(cwd), capture_output=True, text=True,
                          encoding="utf-8", errors="replace", timeout=timeout)


def judge(statement: str, trace: str, model: str, votes: int, cwd: Path) -> dict:
    results = []
    for _ in range(votes):
        try:
            proc = claude(JUDGE_PROMPT.format(statement=statement, trace=trace),
                          ["--model", model, "--output-format", "json", "--tools", "", "--no-session-persistence"],
                          cwd, timeout=300)
            reply = json.loads(proc.stdout).get("result", "") if proc.stdout.strip().startswith("{") else proc.stdout
        except (subprocess.TimeoutExpired, json.JSONDecodeError) as e:
            reply = f"judge failed: {e}"
        results.append(parse_verdict(reply))
    return {"passed": majority([r[0] for r in results]), "votes": [r[0] for r in results],
            "reasons": [r[1] for r in results]}


# ── Runs ─────────────────────────────────────────────────────────────────────────────────────

def run_args(case: dict, plugin_dir: Path, args) -> list[str]:
    """Arguments for the headless run. `--settings` reaches every run, so one setting (such as disabling a
    plugin) is the only difference between two arms of a comparison."""
    cli_args = ["--plugin-dir", str(plugin_dir), "--output-format", "stream-json", "--verbose",
                "--no-session-persistence"]
    if args.model:
        cli_args += ["--model", args.model]
    if args.settings:
        cli_args += ["--settings", args.settings]
    # --allowedTools takes a variadic list, so it goes last
    return cli_args + ["--allowedTools", *granted_tools(case, args.allow_tools)]


def run_once(case: dict, plugin_dir: Path, args, run_index: int, out_dir: Path) -> dict:
    run_dir = out_dir / case["name"] / f"run-{run_index}"
    run_dir.mkdir(parents=True, exist_ok=True)
    workdir = Path(tempfile.mkdtemp(prefix=f"ce-{case['name'][:20]}-"))
    started = time.time()
    record = {"run": run_index, "workdir": str(workdir), "error": None}
    try:
        subprocess.run(["git", "init", "-q"], cwd=workdir, check=False)
        if case["scaffold"]:
            subprocess.run(["bash", str(case["dir"] / case["scaffold"])], cwd=workdir, check=True)
        cli_args = run_args(case, plugin_dir, args)
        timeout = int(case["settings"].get("timeout_seconds", 1200))
        try:
            proc = claude(case["prompt"], cli_args, workdir, timeout)
            stdout, record["exit_code"] = proc.stdout, proc.returncode
            if proc.returncode != 0:
                record["error"] = _clip(proc.stderr.strip(), 2000) or f"exit {proc.returncode}"
        except subprocess.TimeoutExpired as e:
            stdout = e.stdout.decode("utf-8", "replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
            record["error"] = f"timed out after {timeout} s"
        (run_dir / "trace.jsonl").write_text(stdout, encoding="utf-8")
        events = parse_stream(stdout)
        final = next((e for e in reversed(events) if e.get("type") == "result"), {})
        record.update({
            "duration_seconds": round(time.time() - started, 1),
            "cost_usd": final.get("total_cost_usd"),
            "turns": final.get("num_turns"),
            "subagents": subagent_calls(events),
        })
        trace = condense(events)
        (run_dir / "trace.txt").write_text(trace, encoding="utf-8")
        graders = []
        for g in case["graders"]:
            verdict = judge(g["text"], trace, args.judge_model, args.votes, workdir)
            graders.append({**{k: g[k] for k in ("name", "slug", "weight", "text")}, **verdict})
        record["graders"] = graders
        record["score"] = weighted_score(graders)
    except Exception as e:  # keep the other runs going; the record carries the cause
        record["error"] = f"{type(e).__name__}: {e}"
        record.setdefault("graders", [])
        record.setdefault("score", 0.0)
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
    (run_dir / "result.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
    return record


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("plugin_dir", type=Path)
    parser.add_argument("--eval-dir", default="evals", help="eval dir, relative to the plugin dir")
    parser.add_argument("--case", action="append", default=[], help="glob on case names (repeatable)")
    parser.add_argument("--tag", action="append", default=[], help="run only cases with this tag (repeatable)")
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument("--allow-tools", nargs="*", default=[], help='extra grants, e.g. "Bash(node:*)"')
    parser.add_argument("--model", help="model for the runs; the user's default when omitted")
    parser.add_argument("--settings", help='settings JSON (or file) for the runs, e.g. to disable a plugin: '
                                           '\'{"enabledPlugins": {"codex@openai-codex": false}}\'')
    parser.add_argument("--judge-model", default="haiku")
    parser.add_argument("--votes", type=int, default=3)
    parser.add_argument("--out", type=Path, help="results dir (default: ./create-eval-results/<timestamp>)")
    parser.add_argument("-j", "--concurrency", type=int, default=1)
    args = parser.parse_args(argv)

    plugin_dir = args.plugin_dir.resolve()
    cases = discover(plugin_dir / args.eval_dir, args.case, args.tag)
    if not cases:
        print("no cases match", file=sys.stderr)
        return 1
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out_dir = (args.out or Path("create-eval-results") / stamp).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    jobs = [(c, r) for c in cases for r in range(1, args.runs + 1)]
    with ThreadPoolExecutor(max_workers=max(1, args.concurrency)) as pool:
        records = list(pool.map(lambda job: run_once(job[0], plugin_dir, args, job[1], out_dir), jobs))

    summary = {"runner": "create-eval/run_cases", "plugin": str(plugin_dir), "started_at": stamp, "cases": []}
    for case in cases:
        runs = [rec for (c, _), rec in zip(jobs, records) if c is case]
        summary["cases"].append({"name": case["name"], "tags": case["tags"], "runs": runs})
        scores = ", ".join(f"{r['score']:.2f}" for r in runs)
        errors = "; ".join(r["error"] for r in runs if r.get("error"))
        print(f"{case['name']}: {scores}" + (f"  ({errors})" if errors else ""))
    (out_dir / "result.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"results: {out_dir / 'result.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
