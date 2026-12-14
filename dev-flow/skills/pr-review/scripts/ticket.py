#!/usr/bin/env python3
"""Fetch a Jira ticket (fields, description, comments, links, attachments) into a folder.

Usage: ticket.py KEY OUTDIR [--no-attachments] [--max-attachment-mb N]

Writes OUTDIR/KEY/ticket.md and OUTDIR/KEY/attachments/<files>, and prints the
path of ticket.md. Jira access comes from ~/.config/jira.json:

    {"apiBase": "https://api.atlassian.com/ex/jira/<cloud id>/rest/api/3",
     "email": "<your Atlassian email>", "token": "<scoped read-only API token>"}

JIRA_API_BASE, JIRA_API_EMAIL and JIRA_API_TOKEN override the file's values.
Attachments are customer data: they are saved, never executed.
"""
import argparse
import base64
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request

CONFIG_PATH = os.path.expanduser("~/.config/jira.json")
SETUP = ("Jira is not configured: create ~/.config/jira.json (chmod 600) with apiBase, email and token, "
         "as the docstring of this script describes.")


def config():
    """apiBase, email and token: the environment over ~/.config/jira.json."""
    try:
        with open(CONFIG_PATH, encoding="utf-8") as f:
            found = json.load(f)
    except FileNotFoundError:
        found = {}
    except ValueError:
        sys.exit(f"{CONFIG_PATH} is not valid JSON.")
    values = {
        "apiBase": os.environ.get("JIRA_API_BASE") or found.get("apiBase") or "",
        "email": os.environ.get("JIRA_API_EMAIL") or found.get("email") or "",
        "token": os.environ.get("JIRA_API_TOKEN") or found.get("token") or "",
    }
    if not all(values.values()):
        sys.exit(SETUP)
    values["apiBase"] = values["apiBase"].rstrip("/")
    return values


def auth_header(values):
    return "Basic " + base64.b64encode(f"{values['email']}:{values['token']}".encode()).decode()


def get(url, auth, binary=False):
    req = urllib.request.Request(url, headers={"Authorization": auth, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = resp.read()
    except urllib.error.HTTPError as err:
        if err.code == 401:
            sys.exit("Jira returned 401: the token is expired, not a scoped token, or lacks read:jira-work.")
        if err.code == 404:
            sys.exit(f"Jira returned 404 for {url}: wrong key or no access.")
        raise
    return data if binary else json.loads(data)


def to_text(rendered):
    """Turn Jira's rendered HTML into readable plain text."""
    if not rendered:
        return ""
    text = re.sub(r"(?i)<br\s*/?>|</p>|</li>|</tr>|</h\d>", "\n", rendered)
    text = re.sub(r"(?i)<li[^>]*>", "- ", text)
    text = re.sub(r"(?i)<img[^>]*src=\"[^\"]*/([^/\"]+)\"[^>]*>", r"[image: \1]", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    text = re.sub(r"[ \t]+\n", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("key")
    parser.add_argument("outdir")
    parser.add_argument("--no-attachments", action="store_true")
    parser.add_argument("--max-attachment-mb", type=float, default=25)
    args = parser.parse_args()
    key, outdir = args.key.upper(), args.outdir
    fetch_attachments, max_mb = not args.no_attachments, args.max_attachment_mb

    values = config()
    BASE = values["apiBase"]
    auth = auth_header(values)
    fields = "summary,status,issuetype,priority,labels,components,assignee,reporter,created,updated,description,comment,issuelinks,subtasks,parent,attachment,fixVersions"
    issue = get(f"{BASE}/issue/{key}?fields={fields}&expand=renderedFields", auth)
    f, r = issue["fields"], issue.get("renderedFields", {})

    folder = os.path.join(outdir, key)
    att_dir = os.path.join(folder, "attachments")
    os.makedirs(att_dir, exist_ok=True)

    def name(person):
        return (person or {}).get("displayName", "-")

    lines = [
        f"# {key}: {f.get('summary', '')}",
        "",
        f"- Type: {(f.get('issuetype') or {}).get('name', '-')} | Status: {(f.get('status') or {}).get('name', '-')}"
        f" | Priority: {(f.get('priority') or {}).get('name', '-')}",
        f"- Reporter: {name(f.get('reporter'))} | Assignee: {name(f.get('assignee'))}",
        f"- Created: {f.get('created', '')[:10]} | Updated: {f.get('updated', '')[:10]}",
        f"- Labels: {', '.join(f.get('labels') or []) or '-'} | Components: "
        f"{', '.join(c['name'] for c in f.get('components') or []) or '-'}",
    ]
    if f.get("parent"):
        p = f["parent"]
        lines.append(f"- Parent: {p['key']} {p['fields'].get('summary', '')}")

    lines += ["", "## Description", "", to_text(r.get("description")) or "(empty)"]

    links = f.get("issuelinks") or []
    if links or f.get("subtasks"):
        lines += ["", "## Linked issues", ""]
        for link in links:
            if "outwardIssue" in link:
                other, rel = link["outwardIssue"], link["type"].get("outward", link["type"]["name"])
            else:
                other, rel = link["inwardIssue"], link["type"].get("inward", link["type"]["name"])
            of = other.get("fields", {})
            lines.append(f"- {rel} {other['key']} [{(of.get('status') or {}).get('name', '-')}] {of.get('summary', '')}")
        for sub in f.get("subtasks") or []:
            lines.append(f"- subtask {sub['key']} {sub['fields'].get('summary', '')}")

    comments = (r.get("comment") or {}).get("comments") or []
    raw_comments = (f.get("comment") or {}).get("comments") or []
    lines += ["", f"## Comments ({len(comments)})", ""]
    for i, c in enumerate(comments):
        created = raw_comments[i].get("created", "")[:16] if i < len(raw_comments) else c.get("created", "")
        lines += [f"### {name(c.get('author'))} - {created}", "", to_text(c.get("body")), ""]

    attachments = f.get("attachment") or []
    lines += ["", f"## Attachments ({len(attachments)})", ""]
    for a in attachments:
        size_mb = a.get("size", 0) / 1048576
        safe = re.sub(r"[^\w.\- ]", "_", a["filename"])
        target = os.path.join(att_dir, f"{a['id']}_{safe}")
        status = "not downloaded"
        if fetch_attachments and size_mb <= max_mb:
            with open(target, "wb") as out:
                out.write(get(f"{BASE}/attachment/content/{a['id']}", auth, binary=True))
            status = target
        elif fetch_attachments:
            status = f"skipped ({size_mb:.1f} MB > {max_mb} MB)"
        lines.append(f"- {a['filename']} ({a.get('mimeType', '?')}, {size_mb:.2f} MB, {a.get('created', '')[:10]}): {status}")

    ticket_md = os.path.join(folder, "ticket.md")
    with open(ticket_md, "w", encoding="utf-8") as out:
        out.write("\n".join(lines) + "\n")
    print(ticket_md)


if __name__ == "__main__":
    main()
