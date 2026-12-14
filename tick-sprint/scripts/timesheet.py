"""Reads a timesheet PDF (an "Employee Timecards" report) and prints JSON:
{"from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "hours": 133.5, "weeks": [{"monday": "YYYY-MM-DD", "hours": 55.0}]}
or {"error": "..."}. The weeks sum the daily rows by calendar week (Monday to Sunday): the report's own
"Weekly Totals" rows follow its pay periods, which can end in mid-week.

Standard library only: it inflates the page streams and collects the text shown by Tj/TJ operators.
"""
import datetime
import json
import os
import re
import sys
import zlib

DATE = re.compile(r"^(\d{2})/(\d{2})/(\d{4})$")
NUMBER = re.compile(r"^\d+(?:[.,]\d+)?$")
ESCAPES = {"n": "\n", "r": "\r", "t": "\t", "b": "\b", "f": "\f", "(": "(", ")": ")", "\\": "\\"}


def unescape(raw):
    out, i = [], 0
    while i < len(raw):
        c = raw[i]
        if c == "\\" and i + 1 < len(raw):
            n = raw[i + 1]
            if n in ESCAPES:
                out.append(ESCAPES[n])
                i += 2
                continue
            m = re.match(r"[0-7]{1,3}", raw[i + 1 :])
            if m:
                out.append(chr(int(m.group(), 8)))
                i += 1 + len(m.group())
                continue
        out.append(c)
        i += 1
    return "".join(out)


def tokens(data):
    found = []
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", data, re.S):
        try:
            content = zlib.decompress(m.group(1)).decode("latin-1")
        except Exception:
            continue
        for t in re.finditer(r"\(((?:[^()\\]|\\.)*)\)\s*Tj|\[((?:[^\]\\]|\\.)*)\]\s*TJ", content, re.S):
            if t.group(1) is not None:
                found.append(unescape(t.group(1)).strip())
            else:
                parts = re.findall(r"\(((?:[^()\\]|\\.)*)\)", t.group(2))
                found.append("".join(unescape(p) for p in parts).strip())
    return [t for t in found if t]


def iso(text):
    m = DATE.match(text)
    return f"{m.group(3)}-{m.group(1)}-{m.group(2)}" if m else None


WEEKDAYS = {"Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"}


def weeks(words):
    """Hours per calendar week from the daily rows: [hours, hours, hours, pay code, "Hours", weekday, date]."""
    per_week = {}
    for i, w in enumerate(words):
        if not (DATE.match(w) and i >= 4 and words[i - 1] in WEEKDAYS and NUMBER.match(words[i - 4])):
            continue
        m = DATE.match(w)
        day = datetime.date(int(m.group(3)), int(m.group(1)), int(m.group(2)))
        monday = (day - datetime.timedelta(days=day.weekday())).isoformat()
        per_week[monday] = per_week.get(monday, 0.0) + float(words[i - 4].replace(",", "."))
    return [{"monday": k, "hours": round(v, 2)} for k, v in sorted(per_week.items())]


def read(path):
    if not os.path.exists(path):
        m = re.match(r"^([A-Za-z]):[\\/](.*)$", path)  # a Windows path seen from WSL
        if m:
            path = f"/mnt/{m.group(1).lower()}/{m.group(2).replace(chr(92), '/')}"
    with open(os.path.expanduser(path), "rb") as f:
        data = f.read()
    if not data.startswith(b"%PDF"):
        return {"error": "That file is not a PDF."}
    words = tokens(data)
    dates = [i for i, w in enumerate(words) if DATE.match(w)]
    if not dates:
        return {"error": "No dates found in the PDF (is it a text timesheet?)."}
    start, end = dates[0], dates[-1]
    for i in dates:
        j = i + 2 if i + 2 < len(words) and words[i + 1] == "-" else i + 1
        if j < len(words) and DATE.match(words[j]):
            start, end = i, j  # the period printed in the header
            break
    hours = None
    for i, w in enumerate(words):
        if w == "Totals" and i + 1 < len(words) and NUMBER.match(words[i + 1]):
            hours = float(words[i + 1].replace(",", "."))
            break
    if hours is None:
        return {"error": "No Totals row found in the PDF."}
    return {"from": iso(words[start]), "to": iso(words[end]), "hours": hours, "weeks": weeks(words)}


if __name__ == "__main__":
    try:
        print(json.dumps(read(sys.argv[1])))
    except Exception as e:  # unreadable file, damaged PDF
        print(json.dumps({"error": f"Could not read the PDF: {e}"}))
