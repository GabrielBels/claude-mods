"""Offline tests for the review scripts. Run from this folder: python -m pytest -q test_scripts.py"""
import json
import os
import subprocess
import sys

import pytest

import post_review
from fetch_owasp import first_sentence, split_sections
from post_review import check_anchor, check_format, local_hunks, own_review_on
from render_html import render

RED = {"path": "a.cs", "line": 1, "body": "🔴 `issue (blocking)` **SQL built by interpolation** · _security (OWASP A05:2025 Injection)_"}
YELLOW = {"path": "a.cs", "line": 2, "body": "🟡 `suggestion` **Missing test** · _tests_"}
GREEN = {"path": "a.cs", "line": 3, "body": "🟢 `nitpick` **Rename** · _conventions_"}


def review(body, *comments):
    return {"event": "COMMENT", "body": body, "comments": list(comments)}


def test_valid_review_counts_inline_comments_and_body_bullets():
    body = "🔴 2 · 🟡 1 · 🟢 1 — blocking issues to fix before merge.\n\n- 🔴 `issue (blocking)` **Scheduled job not fixed** — no line to anchor"
    errors, counts = check_format(review(body, RED, YELLOW, GREEN))
    assert errors == []
    assert counts == {"🔴": 2, "🟡": 1, "🟢": 1}


def test_security_summary_line_is_not_counted_as_a_finding():
    body = "🔴 1 · 🟡 0 · 🟢 0 — blocking issues to fix before merge.\n\n**Security:** A01 ✅ · A05 🔴 (inline)"
    assert check_format(review(body, RED))[0] == []


@pytest.mark.parametrize("comment, message", [
    ({"body": "**no light** · bug"}, "must start with"),
    ({"body": "🟡 **Missing label** · tests"}, "`suggestion`"),
    ({"body": "🟢 **Missing label** · conventions"}, "`nitpick` or `note`"),
    ({"body": "🔴 **Missing label** · bug"}, "`issue (blocking)`"),
    ({"body": "🔴 `issue` **Blocker without the decoration** · bug"}, "`issue (blocking)`"),
    ({"body": "🔴 `nitpick` **Wrong label for the light** · bug"}, "`issue (blocking)`"),
    ({"body": "🟡 `issue (blocking)` **Wrong label for the light** · tests"}, "`suggestion`"),
    ({"body": "🟡 suggestion: **Label not written as code** · tests"}, "`suggestion`"),
    ({"body": "🟢 Nit: **Old label** · conventions"}, "`nitpick`"),
])
def test_comment_format_errors(comment, message):
    body = "🔴 0 · 🟡 0 · 🟢 0 — all clear — good to merge."
    errors, _ = check_format(review(body, comment))
    assert any(message in e for e in errors)


def test_scoreboard_must_match_and_come_first():
    errors, _ = check_format(review("🔴 0 · 🟡 0 · 🟢 0 — all clear — good to merge.", RED))
    assert any("scoreboard says" in e for e in errors)
    errors, _ = check_format(review("Looks good overall.\n🔴 1 · 🟡 0 · 🟢 0 — x", RED))
    assert any("first line" in e for e in errors)


def test_local_hunks_match_the_branch_diff(tmp_path):
    def git(*args):
        subprocess.run(["git", "-C", str(tmp_path), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                       check=True, capture_output=True)
    git("init", "-q", "-b", "main")
    (tmp_path / "a.py").write_text("".join(f"line {n}\n" for n in range(1, 21)))
    git("add", "-A")
    git("commit", "-qm", "base")
    git("checkout", "-qb", "feature")
    (tmp_path / "a.py").write_text("".join(f"line {n}\n" if n != 10 else "changed\n" for n in range(1, 21)))
    (tmp_path / "new.py").write_text("x = 1\n")
    git("add", "-A")
    git("commit", "-qm", "change")

    hunks = local_hunks("main", str(tmp_path))
    assert hunks["a.py"] == [set(range(7, 14))]  # line 10 plus 3 lines of context each side
    assert hunks["new.py"] == [{1}]
    assert check_anchor({"path": "a.py", "start_line": 9, "line": 11}, hunks) is None
    assert "outside the diff" in check_anchor({"path": "a.py", "line": 2}, hunks)
    assert "not in the PR diff" in check_anchor({"path": "b.py", "line": 1}, hunks)


def test_split_sections_strips_icon_and_trailing_dots():
    md = ("# A10:2025 Mishandling ![icon](../a.png){: style=\"h\"}\n\n## Background. \nold\n\n"
          "## Description. \nFirst. Second.\n\n\n\nThird.\n## How to prevent.\n* fail closed\n")
    title, sections = split_sections(md)
    assert title == "A10:2025 Mishandling"
    assert sections["description"] == "First. Second.\n\nThird."
    assert sections["how to prevent"] == "* fail closed"


def test_first_sentence_drops_markup():
    assert first_sentence("Access <b>control</b> per [policy](x.md). More text.") == "Access control per policy."


@pytest.mark.parametrize("args, code", [(["--help"], 0), (["-h"], 0), (["--out"], 1)])
def test_fetch_owasp_option_args_print_usage_and_create_nothing(tmp_path, args, code):
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fetch_owasp.py")
    result = subprocess.run([sys.executable, script, *args], cwd=tmp_path, capture_output=True, text=True)
    assert result.returncode == code
    assert "Usage: fetch_owasp.py OUTDIR" in result.stdout + result.stderr
    assert list(tmp_path.iterdir()) == []


REPORT = """## 🚦 Review PR #7: PROJ-1 Export <fix>

🔴 1 · 🟡 0 · 🟢 1 — blocking issues to fix before merge.

### Findings
| | File:line | Finding | Lens |
|---|---|---|---|
| 🔴 | `a.cs:1` | Ticket says <script>alert(1)</script> | bug |
| 🟢 | `a.cs:3` | [docs](javascript:alert(1)) and [ok](https://example.com/?a=1&b=2) | docs |
"""


def test_html_escapes_untrusted_text_and_runs_no_script():
    page = render(REPORT, review("", {**RED, "body": RED["body"] + "\n\n<img src=x onerror=alert(1)>\n```suggestion\nvar x = \"<b>\";\n```"}))
    assert "<script" not in page.lower()
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in page
    assert "<img" not in page and "&lt;img src=x onerror=alert(1)&gt;" in page
    assert 'href="javascript' not in page
    assert 'href="https://example.com/?a=1&amp;b=2"' in page
    assert "&lt;b&gt;" in page and "suggested change" in page


def test_html_has_scoreboard_title_and_light_classes():
    page = render(REPORT)
    assert "<title>🚦 Review PR #7: PROJ-1 Export &lt;fix&gt;</title>" in page
    assert '<div class="stat l-r"><div class="num">1</div>' in page
    assert '<tr class="l-r">' in page and '<tr class="l-g">' in page


def test_gh_output_is_read_as_utf8(monkeypatch):
    text = "🔴 3 · revisão ď"  # ď is C4 8F in UTF-8; 0x8F is undefined in cp1252
    real_run = subprocess.run
    script = f"import sys; sys.stdout.buffer.write({text!r}.encode('utf-8'))"
    monkeypatch.setattr(post_review.subprocess, "run",
                        lambda _args, **kw: real_run([sys.executable, "-c", script], **kw))
    assert post_review.gh("api", "x") == text


def test_own_review_on_matches_author_and_commit():
    reviews = [{"id": 1, "commit_id": "old", "user": {"login": "me"}},
               {"id": 2, "commit_id": "head", "user": {"login": "someone"}},
               {"id": 3, "commit_id": "head", "user": {"login": "me"}}]
    assert own_review_on(reviews, "me", "head")["id"] == 3
    assert own_review_on(reviews[:2], "me", "head") is None


def test_post_refuses_a_second_review_on_the_same_head(tmp_path, monkeypatch):
    path = tmp_path / "review.json"
    path.write_text(json.dumps(review("🔴 1 · 🟡 0 · 🟢 0 — blocking issues to fix before merge.", RED)), encoding="utf-8")
    calls = []

    def fake_gh(*args, input_data=None):
        calls.append(args)
        if args[:2] == ("api", "user"):
            return "me\n"
        return json.dumps({"head": {"sha": "head"}})

    monkeypatch.setattr(post_review, "gh", fake_gh)
    monkeypatch.setattr(post_review, "commentable_hunks", lambda repo, pr: {"a.cs": [{1, 2, 3}]})
    monkeypatch.setattr(post_review, "gh_json_pages",
                        lambda p: [{"id": 9, "commit_id": "head", "user": {"login": "me"}, "html_url": "u"}])
    args = post_review.argparse.Namespace(repo="o/r", pr=1, review=str(path), dry_run=False)
    with pytest.raises(SystemExit, match="already has review 9"):
        post_review.cmd_post(args)
    assert not any("POST" in c for c in calls)
