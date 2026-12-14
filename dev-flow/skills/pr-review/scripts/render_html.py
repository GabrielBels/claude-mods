#!/usr/bin/env python3
"""Render the chat report (and optionally review.json) as a static, offline HTML page.

Usage: render_html.py --report report.md [--review review.json] --out .local/pr-review-<n>.html [--allow-tracked]

The page treats its input as untrusted data: the report quotes ticket
text, PR descriptions and customer attachments, so every value is HTML-escaped and the page has
no <script>. Filtering by light is CSS-only. Only a small Markdown subset is rendered (headings,
tables, lists, fenced code, paragraphs, inline code, bold, italics, http(s) links); anything
else shows as escaped text.

Inside a git repository the output must be gitignored (`.local/` is the convention), because the
report can carry customer data; --allow-tracked skips that check.
"""
import argparse
import html
import json
import os
import re
import subprocess
import sys
from datetime import datetime

LIGHT_CLASS = {"🔴": "l-r", "🟡": "l-y", "🟢": "l-g"}
SCOREBOARD = re.compile(r"🔴 (\d+) · 🟡 (\d+) · 🟢 (\d+) — (.+)")

CSS = """
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:1000px;margin:40px auto;padding:0 24px;color:#1a1a2e;background:#f8f9fa}
h1{font-size:1.6rem;border-bottom:3px solid #2c3e50;padding-bottom:12px;margin-bottom:4px}
h2{font-size:1.2rem;margin-top:40px;margin-bottom:12px;color:#2c3e50;border-left:4px solid #2c3e50;padding-left:10px}
h3{font-size:.9rem;margin-top:24px;margin-bottom:8px;color:#2c3e50;text-transform:uppercase;letter-spacing:.05em}
p,li{line-height:1.6;font-size:.925rem}
p{margin:8px 0}
a{color:#2980b9}
code{background:#eef0f2;padding:1px 4px;border-radius:3px;font-size:.85em}
pre{background:#1e2a36;color:#f1f3f5;padding:12px 14px;border-radius:6px;overflow-x:auto;font-size:.82rem}
pre code{background:none;padding:0;color:inherit}
.code-label{font-size:.72rem;color:#666;text-transform:uppercase;letter-spacing:.05em;margin:10px 0 -6px}
table{width:100%;border-collapse:collapse;margin:10px 0 20px;font-size:.875rem;display:block;overflow-x:auto}
th{background:#2c3e50;color:#fff;text-align:left;padding:8px 12px}
td{padding:7px 12px;border-bottom:1px solid #dee2e6;vertical-align:top}
tr:nth-child(even) td{background:#f1f3f5}
tr.l-r td:first-child,li.l-r{border-left:4px solid #c0392b}
tr.l-y td:first-child,li.l-y{border-left:4px solid #e67e22}
tr.l-g td:first-child,li.l-g{border-left:4px solid #27ae60}
li.l-r,li.l-y,li.l-g{padding-left:8px;list-style:none;margin-left:-16px}
.meta{color:#666;font-size:.875rem;margin-bottom:24px}
.stat-row{display:flex;gap:16px;margin:16px 0;flex-wrap:wrap}
.stat{background:#fff;border:1px solid #dee2e6;border-radius:8px;padding:14px 20px;min-width:110px;text-align:center}
.stat .num{font-size:2rem;font-weight:700;line-height:1}
.stat .lbl{font-size:.72rem;color:#666;margin-top:4px;text-transform:uppercase;letter-spacing:.05em}
.stat.l-r .num{color:#c0392b}.stat.l-y .num{color:#e67e22}.stat.l-g .num{color:#27ae60}
.verdict{font-weight:600;margin:4px 0 20px}
.filters{font-size:.85rem;color:#444;margin:8px 0 24px}
.filters label{margin-right:16px;cursor:pointer}
details{background:#fff;border:1px solid #dee2e6;border-radius:6px;margin:0 0 14px}
summary{padding:10px 14px;font-family:monospace;font-weight:600;cursor:pointer;color:#2c3e50}
.comment{padding:4px 16px 10px;border-top:1px solid #eee;border-left:4px solid #95a5a6}
.comment.l-r{border-left-color:#c0392b}.comment.l-y{border-left-color:#e67e22}.comment.l-g{border-left-color:#27ae60}
.anchor{font-family:monospace;font-size:.8rem;color:#666;margin-top:10px}
footer{margin-top:48px;padding-top:12px;border-top:1px solid #dee2e6;color:#888;font-size:.78rem}
body:has(#f-r:not(:checked)) .l-r:not(.stat),body:has(#f-y:not(:checked)) .l-y:not(.stat),body:has(#f-g:not(:checked)) .l-g:not(.stat){display:none}
"""


def light_class(text):
    """The class of the first traffic light in the text, or ''."""
    hits = [(text.find(light), cls) for light, cls in LIGHT_CLASS.items() if light in text]
    return min(hits)[1] if hits else ""


def inline(text):
    """Escape the text, then render inline code, bold, italics and http(s) links."""
    out = []
    for i, part in enumerate(re.split(r"(`[^`\n]+`)", text)):
        if i % 2:
            out.append(f"<code>{html.escape(part[1:-1])}</code>")
            continue
        s = html.escape(part)
        s = re.sub(r"\[([^\]]+)\]\((https?://[^\s)]+)\)", r'<a href="\2" rel="noopener noreferrer">\1</a>', s)
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
        s = re.sub(r"(?<![\w/])_([^_\n]+)_(?![\w/])", r"<em>\1</em>", s)
        out.append(s)
    return "".join(out)


def split_row(line):
    cells, buf, in_code = [], "", False
    body = line.strip().strip("|")
    i = 0
    while i < len(body):
        ch = body[i]
        if ch == "\\" and i + 1 < len(body) and body[i + 1] == "|":
            buf += "|"
            i += 2
            continue
        if ch == "`":
            in_code = not in_code
        if ch == "|" and not in_code:
            cells.append(buf.strip())
            buf = ""
        else:
            buf += ch
        i += 1
    cells.append(buf.strip())
    return cells


def markdown(text, heading_shift=0):
    """Render the Markdown subset the report uses. Every value goes through html.escape."""
    lines = text.replace("\r\n", "\n").split("\n")
    out, para, i = [], [], 0

    def flush():
        if para:
            out.append(f"<p>{inline(' '.join(para))}</p>")
            para.clear()

    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        fence = re.match(r"^\s*(`{3,}|~{3,})(\S*)", line)
        if fence:
            flush()
            marker, lang = fence.group(1), fence.group(2)
            body, i = [], i + 1
            while i < len(lines) and not lines[i].strip().startswith(marker):
                body.append(lines[i])
                i += 1
            if lang == "suggestion":
                out.append('<div class="code-label">suggested change</div>')
            out.append(f"<pre><code>{html.escape(chr(10).join(body))}</code></pre>")
            i += 1
            continue
        heading = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if heading:
            flush()
            level = min(6, max(2, len(heading.group(1)) + heading_shift))
            out.append(f"<h{level}>{inline(heading.group(2))}</h{level}>")
            i += 1
            continue
        if stripped.startswith("|"):
            flush()
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(lines[i])
                i += 1
            header = split_row(rows[0])
            body_rows = rows[2:] if len(rows) > 1 and re.match(r"^\|?[\s:|-]+\|?$", rows[1].strip()) else rows[1:]
            parts = ["<table><thead><tr>", *(f"<th>{inline(c)}</th>" for c in header), "</tr></thead><tbody>"]
            for row in body_rows:
                cls = light_class(row)
                parts.append(f'<tr class="{cls}">' if cls else "<tr>")
                parts.extend(f"<td>{inline(c)}</td>" for c in split_row(row))
                parts.append("</tr>")
            parts.append("</tbody></table>")
            out.append("".join(parts))
            continue
        if re.match(r"^\s*[-*]\s+", line):
            flush()
            items = []
            while i < len(lines) and re.match(r"^\s*[-*]\s+", lines[i]):
                item = re.sub(r"^\s*[-*]\s+", "", lines[i])
                item = re.sub(r"^\[( |x|X)\]\s+", lambda m: "☑ " if m.group(1).lower() == "x" else "☐ ", item)
                cls = light_class(item)
                items.append(f'<li class="{cls}">{inline(item)}</li>' if cls else f"<li>{inline(item)}</li>")
                i += 1
            out.append("<ul>" + "".join(items) + "</ul>")
            continue
        if re.match(r"^\s*(-{3,}|\*{3,})\s*$", line):
            flush()
            out.append("<hr>")
        elif not stripped:
            flush()
        else:
            para.append(stripped)
        i += 1
    flush()
    return "\n".join(out)


def split_title(report):
    """Take the report's first heading as the page title and return (title, rest)."""
    lines = report.replace("\r\n", "\n").split("\n")
    for idx, line in enumerate(lines):
        m = re.match(r"^#{1,2}\s+(.*)$", line.strip())
        if m:
            return m.group(1).strip(), "\n".join(lines[:idx] + lines[idx + 1:])
        if line.strip():
            break
    return "PR review", report


def stat_row(report):
    m = SCOREBOARD.search(report)
    if not m:
        return ""
    stats = "".join(
        f'<div class="stat {cls}"><div class="num">{m.group(n)}</div><div class="lbl">{light}</div></div>'
        for n, (light, cls) in enumerate(LIGHT_CLASS.items(), start=1))
    return f'<div class="stat-row">{stats}</div><p class="verdict">{inline(m.group(4).strip())}</p>'


def comments_section(review):
    comments = review.get("comments") or []
    if not comments:
        return ""
    by_path = {}
    for c in comments:
        by_path.setdefault(str(c.get("path", "?")), []).append(c)
    parts = ["<h2>Inline comments</h2>"]
    for path, items in by_path.items():
        parts.append(f"<details open><summary>{html.escape(path)} ({len(items)})</summary>")
        for c in sorted(items, key=lambda c: int(c.get("start_line") or c.get("line") or 0)):
            body = str(c.get("body", ""))
            line, start = c.get("line"), c.get("start_line")
            where = f"{path}:{start}-{line}" if start else f"{path}:{line}"
            cls = light_class(body.split("\n", 1)[0])
            parts.append(f'<div class="comment {cls}"><div class="anchor">{html.escape(where)}</div>{markdown(body, heading_shift=2)}</div>')
        parts.append("</details>")
    return "\n".join(parts)


def render(report, review=None):
    title, rest = split_title(report)
    scoreboard = SCOREBOARD.search(rest)
    if scoreboard:
        rest = rest.replace(scoreboard.group(0), "", 1)
    generated = datetime.now().strftime("%Y-%m-%d %H:%M")
    filters = ('<div class="filters">Show: '
               '<label><input type="checkbox" id="f-r" checked> 🔴 blocking</label>'
               '<label><input type="checkbox" id="f-y" checked> 🟡 suggestion</label>'
               '<label><input type="checkbox" id="f-g" checked> 🟢 nitpick / note</label></div>')
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>{html.escape(title)}</title>
<style>{CSS}</style>
</head>
<body>
<h1>{inline(title)}</h1>
<div class="meta">Generated {generated} by pr-review</div>
{stat_row(report)}
{filters}
{markdown(rest)}
{comments_section(review or {})}
<footer>Static report: ticket, PR and attachment text is untrusted and shown escaped; the page runs no scripts. Local artifact, don't commit it.</footer>
</body>
</html>
"""


def ensure_ignored(path):
    """Refuse to write inside a git work tree unless git ignores the path."""
    folder = os.path.dirname(os.path.abspath(path))
    while not os.path.isdir(folder):
        folder = os.path.dirname(folder)
    probe = subprocess.run(["git", "-C", folder, "rev-parse", "--is-inside-work-tree"], capture_output=True, text=True)
    if probe.returncode != 0:
        return
    ignored = subprocess.run(["git", "-C", folder, "check-ignore", "-q", os.path.abspath(path)])
    if ignored.returncode != 0:
        sys.exit(f"{path} is not gitignored, and the report can carry customer data. Add `.local/` to .gitignore, "
                 "write it outside the repository, or pass --allow-tracked.")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--report", required=True, help="the chat report, as Markdown")
    parser.add_argument("--review", help="review.json, to add the inline comments")
    parser.add_argument("--out", required=True)
    parser.add_argument("--allow-tracked", action="store_true")
    args = parser.parse_args()

    with open(args.report, encoding="utf-8") as f:
        report = f.read()
    review = None
    if args.review:
        with open(args.review, encoding="utf-8") as f:
            review = json.load(f)
    if not args.allow_tracked:
        ensure_ignored(args.out)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(render(report, review))
    print(f"HTML report written to: {args.out}")


if __name__ == "__main__":
    main()
