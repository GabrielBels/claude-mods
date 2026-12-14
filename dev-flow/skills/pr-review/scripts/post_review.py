#!/usr/bin/env python3
"""Validate and post a GitHub PR review with inline comments, using the gh CLI.

Usage:
  post_review.py existing --repo OWNER/REPO --pr N
      Print the review comments already on the PR (path:line, author, first line), to avoid duplicates.
  post_review.py check --review review.json [--base BASE [--repo-dir DIR]]
      Check the traffic-light format without GitHub access; with --base (local mode, no PR yet),
      also check the anchors against `git diff BASE...HEAD` in DIR.
  post_review.py post --repo OWNER/REPO --pr N --review review.json [--dry-run]
      Check the format and every comment anchor against the PR diff, then post one review and
      confirm where each comment landed. Refuses to post when you already have a review on the
      PR's head commit, so a rerun after a failure never duplicates it.

review.json:
  {
    "event": "COMMENT",                     # COMMENT | REQUEST_CHANGES | APPROVE (COMMENT on your own PR)
    "body": "🔴 1 · 🟡 1 · 🟢 0 — blocking issues to fix before merge.\\n\\n...",
    "comments": [
      {"path": "Source/X.cs", "line": 42, "body": "🔴 `issue (blocking)` **Headline** · _bug_\\n\\n..."},
      {"path": "Source/X.cs", "start_line": 40, "line": 42, "body": "🟡 `suggestion` **Headline** · _tests_\\n\\n...```suggestion\\n...\\n```"}
    ]
  }
Lines are new-file (RIGHT side) line numbers. A multi-line comment (start_line..line) must sit
inside a single diff hunk. Nothing is posted if any anchor is invalid; the script lists the
nearest commentable lines so the caller can re-anchor and say so in the comment.

Format: every comment starts with its light and the matching Conventional Comments label
as inline code ("🔴 `issue (blocking)`", "🟡 `suggestion`", or 🟢 with "`nitpick`" or "`note`"). The body starts with the scoreboard "🔴 N · 🟡 N · 🟢 N — <verdict>", which
counts the inline comments plus the findings listed in the body as "- 🔴 ..." bullets.
"""
import argparse
import json
import re
import subprocess
import sys

LIGHTS = ("🔴", "🟡", "🟢")
LABELS = {
    "🔴": ("`issue (blocking)`",),
    "🟡": ("`suggestion`",),
    "🟢": ("`nitpick`", "`note`"),
}
SCOREBOARD = re.compile(r"🔴 (\d+) · 🟡 (\d+) · 🟢 (\d+) — \S")
BODY_FINDING = re.compile(r"^\s*[-*] (🔴|🟡|🟢)", re.MULTILINE)


def gh(*args, input_data=None):
    # gh speaks UTF-8; the Windows default (cp1252) cannot decode the emoji in review bodies
    proc = subprocess.run(["gh", *args], input=input_data, capture_output=True, text=True, encoding="utf-8")
    if proc.returncode != 0:
        sys.exit(f"gh {' '.join(args[:3])} failed: {proc.stderr.strip()}")
    return proc.stdout


def gh_json_pages(path):
    """GET every page of a list endpoint (older gh versions have no --slurp)."""
    items, page = [], 1
    sep = "&" if "?" in path else "?"
    while True:
        batch = json.loads(gh("api", f"{path}{sep}page={page}"))
        items.extend(batch)
        if len(batch) < 100:
            return items
        page += 1


def hunk_lines(patch):
    """List of sets of RIGHT-side line numbers in a unified diff, one set per hunk."""
    file_hunks, current, new_line = [], None, 0
    for row in patch.split("\n"):
        m = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@", row)
        if m:
            current = set()
            file_hunks.append(current)
            new_line = int(m.group(1))
            continue
        if current is None or not row or row.startswith("\\"):  # context lines start with a space
            continue
        if row.startswith("-"):
            continue
        current.add(new_line)  # added or context line
        new_line += 1
    return file_hunks


def commentable_hunks(repo, pr):
    """Map path -> list of sets of RIGHT-side line numbers, one set per hunk."""
    hunks = {}
    for f in gh_json_pages(f"repos/{repo}/pulls/{pr}/files?per_page=100"):
        patch = f.get("patch")
        hunks[f["filename"]] = hunk_lines(patch) if patch else []
    return hunks


def local_hunks(base, repo_dir):
    """The same map, from `git diff <base>...HEAD` (3 lines of context, like GitHub) for local mode."""
    proc = subprocess.run(["git", "-C", repo_dir, "diff", "--no-color", "--no-ext-diff", "-M", f"{base}...HEAD"],
                          capture_output=True, text=True, encoding="utf-8")
    if proc.returncode != 0:
        sys.exit(f"git diff {base}...HEAD failed: {proc.stderr.strip()}")
    hunks, path, rows = {}, None, []
    for row in proc.stdout.split("\n") + ["diff --git end"]:
        if row.startswith("diff --git "):
            if path:
                hunks[path] = hunk_lines("\n".join(rows))
            path, rows = None, []
        elif row.startswith("+++ "):
            path = None if row == "+++ /dev/null" else row[len("+++ b/"):]
        elif path:
            rows.append(row)
    return hunks


def check_anchor(comment, hunks):
    path, line = comment.get("path"), comment.get("line")
    start = comment.get("start_line", line)
    if path not in hunks:
        return f"{path} is not in the PR diff"
    if not hunks[path]:
        return f"{path} has no textual diff (binary or too large)"
    for hunk in hunks[path]:
        if line in hunk and start in hunk and all(n in hunk for n in range(start, line + 1)):
            return None
    near = sorted({n for h in hunks[path] for n in h}, key=lambda n: abs(n - line))[:5]
    return f"{path}:{start}-{line} is outside the diff hunks; nearest commentable lines: {sorted(near)}"


def check_format(review):
    """Return (errors, counts) for the traffic-light format of the body and every comment."""
    errors, counts = [], dict.fromkeys(LIGHTS, 0)
    for i, c in enumerate(review.get("comments", [])):
        body = (c.get("body") or "").lstrip()
        light = next((l for l in LIGHTS if body.startswith(l)), None)
        if not light:
            errors.append(f"comment {i}: must start with 🔴, 🟡 or 🟢")
            continue
        counts[light] += 1
        rest = body[len(light):].lstrip()
        wanted = LABELS[light]
        if not rest.startswith(wanted):
            errors.append(f"comment {i}: {light} must be followed by {' or '.join(wanted)}")
    summary = (review.get("body") or "").lstrip()
    for light in BODY_FINDING.findall(summary):
        counts[light] += 1
    m = SCOREBOARD.match(summary)
    if not m:
        errors.append("body: the first line must be the scoreboard '🔴 N · 🟡 N · 🟢 N — <verdict>'")
    elif tuple(int(n) for n in m.groups()) != tuple(counts[l] for l in LIGHTS):
        found = " · ".join(f"{l} {counts[l]}" for l in LIGHTS)
        errors.append(f"body: scoreboard says '{m.group(0)[:-3].rstrip()}' but the review has {found}")
    return errors, counts


def load_checked(path):
    with open(path, encoding="utf-8") as f:
        review = json.load(f)
    errors, counts = check_format(review)
    if errors:
        for err in errors:
            print(err, file=sys.stderr)
        sys.exit("Nothing posted: fix the format above and run again.")
    print("Format OK: " + " · ".join(f"{l} {counts[l]}" for l in LIGHTS))
    return review


def report_anchor_errors(comments, hunks):
    errors = [(i, err) for i, c in enumerate(comments) if (err := check_anchor(c, hunks))]
    for i, err in errors:
        print(f"comment {i}: {err}", file=sys.stderr)
    return bool(errors)


def cmd_check(args):
    review = load_checked(args.review)
    if args.base:
        comments = review.get("comments", [])
        if report_anchor_errors(comments, local_hunks(args.base, args.repo_dir)):
            sys.exit("Fix the anchors above: GitHub would reject them once this becomes a PR.")
        print(f"Anchors OK: {len(comments)} comments inside the diff {args.base}...HEAD")


def cmd_existing(args):
    comments = gh_json_pages(f"repos/{args.repo}/pulls/{args.pr}/comments?per_page=100")
    reviews = gh_json_pages(f"repos/{args.repo}/pulls/{args.pr}/reviews?per_page=100")
    print(f"{len(reviews)} reviews, {len(comments)} inline comments")
    for r in reviews:
        first = (r.get("body") or "").strip().split("\n")[0][:120]
        print(f"review {r['id']} {r['user']['login']} {r['state']}: {first}")
    for c in comments:
        first = (c.get("body") or "").strip().split("\n")[0][:120]
        print(f"{c['path']}:{c.get('line') or c.get('original_line')} {c['user']['login']}: {first}")


def own_review_on(reviews, login, sha):
    """The first review `login` already left on commit `sha`, or None."""
    return next((r for r in reviews if r.get("commit_id") == sha and (r.get("user") or {}).get("login") == login), None)


def cmd_post(args):
    review = load_checked(args.review)
    comments = review.get("comments", [])
    if report_anchor_errors(comments, commentable_hunks(args.repo, args.pr)):
        sys.exit("Nothing posted: fix the anchors above and run again.")

    head = json.loads(gh("api", f"repos/{args.repo}/pulls/{args.pr}"))["head"]["sha"]
    login = gh("api", "user", "--jq", ".login").strip()
    existing = own_review_on(gh_json_pages(f"repos/{args.repo}/pulls/{args.pr}/reviews?per_page=100"), login, head)
    if existing:
        sys.exit(f"Nothing posted: {login} already has review {existing['id']} on head {head[:10]} "
                 f"({existing.get('html_url', '')}). Push a new commit before posting another review.")
    payload = {"commit_id": head, "event": review.get("event", "COMMENT"), "body": review.get("body", ""), "comments": []}
    for c in comments:
        item = {"path": c["path"], "line": c["line"], "side": "RIGHT", "body": c["body"]}
        if c.get("start_line") and c["start_line"] != c["line"]:
            item.update(start_line=c["start_line"], start_side="RIGHT")
        payload["comments"].append(item)

    if args.dry_run:
        print(f"Dry run: {len(comments)} anchors valid against head {head[:10]}; nothing posted.")
        return

    posted = json.loads(gh("api", "-X", "POST", f"repos/{args.repo}/pulls/{args.pr}/reviews", "--input", "-",
                           input_data=json.dumps(payload)))
    landed = gh_json_pages(f"repos/{args.repo}/pulls/{args.pr}/reviews/{posted['id']}/comments?per_page=100")
    print(f"Posted review {posted['id']} ({posted['state']}): {posted.get('html_url', '')}")
    for c in landed:
        print(f"  {c['path']}:{c.get('line') or c.get('original_line')}")
    if len(landed) != len(comments):
        print(f"WARNING: {len(comments)} comments sent, {len(landed)} landed", file=sys.stderr)


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")  # the lights are emoji; Windows consoles default to cp1252
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_existing = sub.add_parser("existing")
    p_check = sub.add_parser("check")
    p_post = sub.add_parser("post")
    for p in (p_existing, p_post):
        p.add_argument("--repo", required=True)
        p.add_argument("--pr", required=True, type=int)
    for p in (p_check, p_post):
        p.add_argument("--review", required=True)
    p_check.add_argument("--base", help="local mode: also check the anchors against git diff BASE...HEAD")
    p_check.add_argument("--repo-dir", default=".", help="repository for --base (default: current folder)")
    p_post.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    {"existing": cmd_existing, "check": cmd_check, "post": cmd_post}[args.cmd](args)


if __name__ == "__main__":
    main()
