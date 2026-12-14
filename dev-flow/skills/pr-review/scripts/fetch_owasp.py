#!/usr/bin/env python3
"""Fetch the OWASP Top 10 edition OWASP publishes today and save it as review checklists.

Usage: fetch_owasp.py OUTDIR

Nothing about the list is hardcoded. top10.owasp.org redirects to the current edition,
and the category texts come from that edition's folder in the OWASP/Top10 repository
(<year>/docs/en/A01_<year>-*.md, ...). If the site is unreachable, the newest edition in
the repository is used. Writes:
  OUTDIR/owasp-<year>/index.md   one line per category: id, name, link, first sentence
  OUTDIR/owasp-<year>/A01.md ... Description, How to prevent, Example attack scenarios
and prints the index path, the edition and the sources. Exits 1 when neither source can be
reached, so the caller reports "OWASP não consultado" instead of filling the list from memory.
"""
import datetime
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

SITE = "https://top10.owasp.org/"
API = "https://api.github.com/repos/OWASP/Top10"
RAW = "https://raw.githubusercontent.com/OWASP/Top10/{branch}/{path}"
SECTIONS = ("description", "how to prevent", "example attack scenarios")


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "pr-review-skill", "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.geturl(), resp.read().decode("utf-8", errors="replace")


def site_edition():
    """Follow top10.owasp.org (HTTP and meta-refresh redirects) to the year it serves."""
    url = SITE
    for _ in range(5):
        final, html = get(url)
        m = re.search(r"/(\d{4})/", urllib.parse.urlparse(final).path)
        if m:
            return m.group(1), final
        refresh = re.search(r"http-equiv=[\"']refresh[\"'][^>]*url=([^\"'>]+)", html, re.I)
        target = refresh.group(1) if refresh else None
        if not target:
            link = re.search(r"href=[\"'](\.?/?\d{4}/[^\"']*)[\"']", html)
            target = link.group(1) if link else None
        if not target:
            break
        url = urllib.parse.urljoin(final, target.strip())
    raise RuntimeError(f"no edition year found behind {SITE}")


def repo_json(path):
    return json.loads(get(f"{API}/{path}".rstrip("/"))[1])


def category_files(year):
    names = [e["name"] for e in repo_json(f"contents/{year}/docs/en") if e["type"] == "file"]
    return sorted(n for n in names if re.match(rf"A\d\d_{year}-.+\.md$", n))


def newest_repo_edition():
    years = sorted((e["name"] for e in repo_json("contents") if e["type"] == "dir" and re.fullmatch(r"\d{4}", e["name"])),
                   reverse=True)
    for year in years:
        try:
            if category_files(year):
                return year
        except urllib.error.HTTPError:
            continue
    raise RuntimeError("no edition with docs/en/A01_*.md in OWASP/Top10")


def split_sections(markdown):
    """Return (title, {lowercased heading: body}) for '# ' title and '## ' sections."""
    title, sections, current = "", {}, None
    for line in markdown.splitlines():
        if line.startswith("# ") and not title:
            title = re.sub(r"!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?", "", line[2:]).strip()
        elif line.startswith("## "):
            current = line[3:].strip().rstrip(".").strip().lower()
            sections[current] = []
        elif current is not None:
            sections[current].append(line)
    return title, {k: re.sub(r"\n{3,}", "\n\n", "\n".join(v)).strip() for k, v in sections.items()}


def first_sentence(text):
    plain = re.sub(r"\s+", " ", re.sub(r"<[^>]+>|\[([^\]]*)\]\([^)]*\)", r"\1", text)).strip()
    m = re.match(r"(.+?[.!?])(\s|$)", plain)
    return (m.group(1) if m else plain)[:240]


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    if sys.argv[1:] in (["-h"], ["--help"]):
        print(__doc__)
        return
    # An option-like OUTDIR is a typo, not a folder to create.
    if len(sys.argv) != 2 or sys.argv[1].startswith("-"):
        sys.exit(__doc__)
    outdir = sys.argv[1]
    sources = []
    try:
        year, site_url = site_edition()
        sources.append(f"edition: {site_url}")
    except (urllib.error.URLError, RuntimeError, TimeoutError) as err:
        print(f"top10.owasp.org unreachable ({err}); using the newest edition in OWASP/Top10", file=sys.stderr)
        try:
            year = newest_repo_edition()
        except (urllib.error.URLError, RuntimeError, TimeoutError) as err2:
            sys.exit(f"OWASP not reachable: {err2}. Report 'OWASP não consultado' and don't rebuild the list from memory.")
        sources.append(f"edition: newest folder in {API}")
    try:
        branch = repo_json("")["default_branch"]
        files = category_files(year)
    except (urllib.error.URLError, TimeoutError) as err:
        sys.exit(f"OWASP/Top10 repository not reachable: {err}. Report 'OWASP não consultado'.")
    if not files:
        sys.exit(f"No category files for {year} in OWASP/Top10. Report 'OWASP não consultado'.")
    sources.append(f"texts: https://github.com/OWASP/Top10/tree/{branch}/{year}/docs/en")

    folder = os.path.join(outdir, f"owasp-{year}")
    os.makedirs(folder, exist_ok=True)
    fetched = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    index = [f"# OWASP Top 10:{year}", "", f"Fetched {fetched}. " + " · ".join(sources), "",
             "Read the category files the diff touches; each has Description, How to prevent and Example attack scenarios.", ""]
    for name in files:
        title, sections = split_sections(get(RAW.format(branch=branch, path=f"{year}/docs/en/{name}"))[1])
        cat_id = name[:3]
        link = f"https://top10.owasp.org/{year}/{name[:-3]}/"
        body = [f"# {title}", "", link, ""]
        for wanted in SECTIONS:
            text = next((v for k, v in sections.items() if k.startswith(wanted)), "")
            if text:
                body += [f"## {wanted.capitalize()}", "", text, ""]
        with open(os.path.join(folder, f"{cat_id}.md"), "w", encoding="utf-8") as out:
            out.write("\n".join(body))
        summary = first_sentence(sections.get("description", ""))
        index.append(f"- **{title}** ({cat_id}.md, {link}): {summary}")

    index_path = os.path.join(folder, "index.md")
    with open(index_path, "w", encoding="utf-8") as out:
        out.write("\n".join(index) + "\n")
    print(index_path)
    print(f"OWASP Top 10:{year} ({len(files)} categories). " + " · ".join(sources))


if __name__ == "__main__":
    main()
