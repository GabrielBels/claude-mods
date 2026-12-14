#!/usr/bin/env python3
"""Check a project against the dev-flow/v1 layout described in ../project-layout.md.

Usage: check_layout.py [project-root]
Exit code: 0 = no errors (warnings allowed), 1 = errors found, 2 = bad usage.
Section headings are compared with the templates in ../templates, so the
templates are the single source of truth for every document's structure.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote

TEMPLATES = Path(__file__).resolve().parent.parent / "templates"
LAYOUT = "dev-flow/v1"
OUTPUT_BASES = ("docs/", "docs")
LANGUAGES = ("en", "pt-BR")
AGENTS_MAX_LINES = 150

PRIORITIES = {"High", "Medium", "Low"}
PRD_STATUSES = {"Draft", "In Review", "Approved", "Delivered", "Superseded", "Rejected"}
BREAKDOWN_STATUSES = {"Draft", "Approved", "Superseded"}
ADR_STATUS = re.compile(r"^(Proposed|Accepted|Deprecated|Superseded by ADR-\d{3})$")
DEPENDS_ON = re.compile(r"^(None|REQ-\d{3,}(, REQ-\d{3,})*)$")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIMESTAMP = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$")

SLUG = r"[a-z0-9]+(?:-[a-z0-9]+)*"
PRD_FILE = re.compile(rf"^(PRD-\d{{3}})-{SLUG}\.md$")
ADR_FILE = re.compile(rf"^(ADR-\d{{3}})-{SLUG}\.md$")
PLAN_FILE = re.compile(rf"^\d{{4}}-\d{{2}}-\d{{2}}-{SLUG}-(?:design\.md|prototype\.html)$")
BREAKDOWN_FILE = re.compile(r"^(REQ-\d{3,})-breakdown\.md$")
GOAL_FILE = re.compile(r"^(REQ-\d{3,})\.md$")
REQ_HEADING = re.compile(r"^## \[(REQ-\d{3,})\] \S")
PRD_REF = re.compile(r"\bPRD-\d{3}\b")

DOCS_FILES = {"prd.md", "glossary.md", "architecture.md", "requirements.md"}
DOCS_DIRS = ("prds", "decisions", "plans", "breakdowns", "goals", "guides")
DOCS_OPTIONAL_DIRS = {"assets"}
SKIP_DIRS = {".git", ".claude", ".codex", ".agents", "node_modules", ".next", "dist", "build", "out", "bin", "obj",
             ".venv", "venv", "__pycache__", "vendor", "target", "coverage"}

FENCE = re.compile(r"^\s*(```|~~~)")
INLINE_CODE = re.compile(r"(`+)(.+?)\1")
LINK = re.compile(r"\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
SCHEME = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*:")
META = re.compile(r"^>\s*([A-Za-z][A-Za-z ]*?):\s*(.*?)\s*$")
CONFIG = re.compile(r"^\s*(?:[-*]\s+)?([a-z-]+):\s*(\S+)\s*$")

PRD_META = {
    "Status": PRD_STATUSES.__contains__,
    "Current stage": bool,
    "Last checkpoint": lambda value: bool(TIMESTAMP.match(value)),
    "Next action": bool,
}
FEATURE_META = {**PRD_META, "Priority": PRIORITIES.__contains__, "Product PRD": bool}
ADR_META = {"Status": lambda value: bool(ADR_STATUS.match(value)),
            "Date": lambda value: bool(DATE.match(value))}
BREAKDOWN_META = {**PRD_META, "Status": BREAKDOWN_STATUSES.__contains__}
GOAL_META = {"Requirement": bool,
             "Depends on": lambda value: bool(DEPENDS_ON.match(value)),
             "Generated": lambda value: bool(TIMESTAMP.match(value))}


@dataclass
class Finding:
    level: str
    path: str
    message: str


def prose_lines(text):
    """Yield (line_number, line) for lines outside fenced code blocks."""
    fenced = False
    for number, line in enumerate(text.splitlines(), 1):
        if FENCE.match(line):
            fenced = not fenced
            continue
        if not fenced:
            yield number, line


def headings(text, level=2):
    marker = "#" * level + " "
    return [line[len(marker):].strip() for _, line in prose_lines(text) if line.startswith(marker)]


def subsections(text, parent):
    """Return the ### headings inside the ## section named parent."""
    found, inside = [], False
    for _, line in prose_lines(text):
        if line.startswith("## "):
            inside = line[3:].strip() == parent
        elif inside and line.startswith("### "):
            found.append(line[4:].strip())
    return found


def metadata(text):
    """Return the `> Key: value` lines between the H1 and the first ## heading."""
    meta = {}
    for _, line in prose_lines(text):
        if line.startswith("## "):
            break
        match = META.match(line)
        if match:
            meta[match.group(1)] = match.group(2)
    return meta


def parse_config(text):
    config, inside = {}, False
    for _, line in prose_lines(text):
        if line.startswith("## "):
            inside = line[3:].strip() == "Dev-Flow"
            continue
        match = CONFIG.match(line) if inside else None
        if match:
            config[match.group(1)] = match.group(2)
    return config


class Checker:
    def __init__(self, root: Path):
        self.root = root
        self.findings: list[Finding] = []

    def rel(self, path: Path) -> str:
        try:
            return path.relative_to(self.root).as_posix()
        except ValueError:
            return str(path)

    def error(self, path: Path, message: str):
        self.findings.append(Finding("ERROR", self.rel(path), message))

    def warn(self, path: Path, message: str):
        self.findings.append(Finding("WARN", self.rel(path), message))

    def read(self, path: Path):
        try:
            return path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            self.error(path, "not valid UTF-8")
            return None

    def run(self) -> list[Finding]:
        agents = self.root / "AGENTS.md"
        if not agents.is_file():
            self.error(agents, "missing; run the project-setup skill")
            return self.findings
        text = self.read(agents)
        if text is None:
            return self.findings
        language = self.check_config(agents, parse_config(text))
        self.check_agents(agents, text)
        self.check_claude_imports()
        docs = self.root / "docs"
        if not docs.is_dir():
            self.error(docs, "missing directory; run the project-setup skill")
        elif language:
            self.check_docs(docs, TEMPLATES / language)
        return self.findings

    def check_config(self, path, config):
        if config.get("layout") != LAYOUT:
            self.error(path, f'"## Dev-Flow" must contain "- layout: {LAYOUT}" (found {config.get("layout")!r})')
        if config.get("output-base") not in OUTPUT_BASES:
            self.error(path, f'"## Dev-Flow" must contain "- output-base: docs/" (found {config.get("output-base")!r})')
        language = config.get("docs-language")
        if language not in LANGUAGES:
            self.error(path, f'"## Dev-Flow" docs-language must be one of {", ".join(LANGUAGES)} (found {language!r})')
            return None
        return language

    def check_agents(self, path, text):
        template = (TEMPLATES / "AGENTS.template.md").read_text(encoding="utf-8")
        self.check_sections(path, text, template)
        expected = subsections(template, "Boundaries")
        actual = subsections(text, "Boundaries")
        if actual != expected:
            self.error(path, f'"## Boundaries" must have exactly these subsections: {", ".join(expected)}')
        lines = len(text.splitlines())
        if lines > AGENTS_MAX_LINES:
            self.error(path, f"{lines} lines; keep it at {AGENTS_MAX_LINES} or fewer and move detail to docs/")
        self.check_placeholders(path, text)
        self.check_links(path, text)

    def check_claude_imports(self):
        for directory, dirnames, filenames in os.walk(self.root):
            dirnames[:] = [name for name in dirnames if name not in SKIP_DIRS]
            if "AGENTS.md" not in filenames:
                continue
            claude = Path(directory) / "CLAUDE.md"
            if not claude.is_file():
                self.error(claude, "missing; it must contain the line @AGENTS.md")
                continue
            text = self.read(claude)
            if text is not None and "@AGENTS.md" not in (line.strip() for line in text.splitlines()):
                self.error(claude, "must contain the line @AGENTS.md")

    def check_sections(self, path, text, template_text):
        expected = headings(template_text)
        actual = headings(text)
        if actual == expected:
            return
        missing = [title for title in expected if title not in actual]
        extra = [title for title in actual if title not in expected]
        for title in missing:
            self.error(path, f'missing section "## {title}"')
        for title in extra:
            self.error(path, f'unexpected section "## {title}"; sections come from the template')
        if not missing and not extra:
            self.error(path, "sections out of order or repeated; expected: " + " | ".join(expected))

    def check_placeholders(self, path, text):
        for number, line in prose_lines(text):
            if "{{" in INLINE_CODE.sub("", line):
                self.error(path, f"line {number}: unfilled template placeholder")

    def check_links(self, path, text):
        for number, line in prose_lines(text):
            for target in LINK.findall(INLINE_CODE.sub("", line)):
                if target.startswith("#") or SCHEME.match(target):
                    continue
                target = unquote(target.split("#", 1)[0].split("?", 1)[0])
                if not target:
                    continue
                base = self.root if target.startswith("/") else path.parent
                resolved = Path(os.path.normpath(base / target.lstrip("/")))
                if self.exists_exactly(resolved):
                    continue
                if resolved == self.root / "docs" / "prd.md":
                    continue  # reported once as the missing product PRD
                self.error(path, f"line {number}: broken link to {target}")

    def exists_exactly(self, path):
        """Path.exists, but case-sensitive inside the project on every platform."""
        try:
            parts = path.relative_to(self.root).parts
        except ValueError:
            return path.exists()
        current = self.root
        for part in parts:
            if not current.is_dir() or part not in os.listdir(current):
                return False
            current = current / part
        return True

    def check_metadata(self, path, text, rules):
        meta = metadata(text)
        for key, valid in rules.items():
            if key not in meta:
                self.error(path, f'missing metadata line "> {key}:"')
            elif not valid(meta[key]):
                self.error(path, f'invalid {key} "{meta[key]}"; see project-layout.md (Metadata, Statuses)')

    def check_title(self, path, text, doc_id):
        titles = [line for _, line in prose_lines(text) if line.startswith("# ")]
        if not titles or not titles[0].startswith(f"# {doc_id}: "):
            self.error(path, f'H1 must start with "# {doc_id}: " to match the file name')

    def check_doc(self, path, template):
        text = self.read(path)
        if text is None:
            return None
        self.check_sections(path, text, template.read_text(encoding="utf-8"))
        self.check_placeholders(path, text)
        self.check_links(path, text)
        return text

    def check_docs(self, docs, templates):
        for entry in sorted(docs.iterdir()):
            known = entry.name in DOCS_DIRS or entry.name in DOCS_OPTIONAL_DIRS if entry.is_dir() else entry.name in DOCS_FILES
            if not known:
                self.warn(entry, "not part of the dev-flow/v1 layout; see project-layout.md (Adopting an Existing Project)")
        for name in DOCS_DIRS:
            if not (docs / name).is_dir():
                self.error(docs / name, "missing directory; keep a .gitkeep in it while empty")

        product = docs / "prd.md"
        product_text = None
        if product.is_file():
            product_text = self.check_doc(product, templates / "prd-product.md")
            if product_text is not None:
                self.check_metadata(product, product_text, PRD_META)
        else:
            self.warn(product, "missing; run the prd skill with the argument `product`")
        for name in ("glossary.md", "architecture.md"):
            path = docs / name
            if path.is_file():
                self.check_doc(path, templates / name)
            else:
                self.error(path, "missing; run the project-setup skill")

        prd_ids = self.check_numbered(docs / "prds", PRD_FILE, "PRD-NNN-<slug>.md", templates / "prd-feature.md", FEATURE_META)
        if product_text is not None:
            linked = set(re.findall(r"\]\(\s*<?(?:\./)?prds/(PRD-\d{3})-", product_text))
            for prd_id in sorted(prd_ids - linked):
                self.warn(product, f"{prd_id} is not linked from the Capabilities table")
        self.check_numbered(docs / "decisions", ADR_FILE, "ADR-NNN-<slug>.md", templates / "adr.md", ADR_META)
        req_ids = self.check_requirements(docs / "requirements.md", prd_ids)
        self.check_names(docs / "plans", PLAN_FILE, "YYYY-MM-DD-<slug>-design.md or YYYY-MM-DD-<slug>-prototype.html")
        breakdown_ids = set()
        for path in self.check_names(docs / "breakdowns", BREAKDOWN_FILE, "REQ-NNN-breakdown.md"):
            req_id = BREAKDOWN_FILE.match(path.name).group(1)
            breakdown_ids.add(req_id)
            if req_id not in req_ids:
                self.warn(path, f"{req_id} has no entry in docs/requirements.md")
            self.check_breakdown(path)
        self.check_goals(docs / "goals", req_ids, breakdown_ids)

    def check_breakdown(self, path):
        text = self.read(path)
        if text is None:
            return
        if "Status" in metadata(text):
            self.check_metadata(path, text, BREAKDOWN_META)
        else:
            self.warn(path, "no Status metadata; define-goal treats it as Draft (see project-layout.md, Statuses)")

    def check_goals(self, folder, req_ids, breakdown_ids):
        """Goal briefs are agent-facing, so they follow the English template in every project.

        A REQ never has more than one goal, so a brief is named after the REQ alone."""
        self.check_numbered(folder, GOAL_FILE, "REQ-NNN.md (one goal per REQ)", TEMPLATES / "en" / "goal-brief.md",
                            GOAL_META)
        for path in self.files(folder):
            match = GOAL_FILE.match(path.name) if path.is_file() else None
            if not match:
                continue
            req_id = match.group(1)
            meta = metadata(path.read_text(encoding="utf-8-sig", errors="replace"))
            if "Requirement" in meta and meta["Requirement"] != req_id:
                self.error(path, f'Requirement "{meta["Requirement"]}" does not match the file name')
            if req_id not in req_ids:
                self.warn(path, f"{req_id} has no entry in docs/requirements.md")
            if req_id not in breakdown_ids:
                self.warn(path, f"{req_id} has no breakdown in docs/breakdowns/")

    def files(self, folder):
        if not folder.is_dir():
            return []
        return [path for path in sorted(folder.iterdir()) if path.name != ".gitkeep"]

    def check_names(self, folder, pattern, expected):
        matching = []
        for path in self.files(folder):
            if path.is_file() and pattern.match(path.name):
                matching.append(path)
            else:
                self.warn(path, f"name should be {expected}")
        return matching

    def check_numbered(self, folder, pattern, expected, template, rules):
        ids = {}
        for path in self.files(folder):
            match = pattern.match(path.name) if path.is_file() else None
            if not match:
                self.error(path, f"name must be {expected}")
                continue
            doc_id = match.group(1)
            if doc_id in ids:
                self.error(path, f"duplicate {doc_id} (also {ids[doc_id]})")
            ids[doc_id] = path.name
            text = self.check_doc(path, template)
            if text is not None:
                self.check_title(path, text, doc_id)
                self.check_metadata(path, text, rules)
        return set(ids)

    def check_requirements(self, path, prd_ids):
        if not path.is_file():
            self.error(path, "missing; it starts with the heading # Requirements")
            return set()
        text = self.read(path)
        if text is None:
            return set()
        entries, current = [], None
        for number, line in prose_lines(text):
            if line.startswith("## "):
                match = REQ_HEADING.match(line)
                current = (match.group(1), number, []) if match else None
                if match:
                    entries.append(current)
                elif re.search(r"\bREQ-\d", line):
                    self.error(path, f"line {number}: requirement heading must be ## [REQ-NNN] <Title>")
            elif current:
                current[2].append(line)
        ids = set()
        for req_id, number, lines in entries:
            if req_id in ids:
                self.error(path, f"line {number}: duplicate {req_id}")
            ids.add(req_id)
            body = "\n".join(lines)
            for label in ("Description", "Priority", "Acceptance Criteria"):
                if not re.search(rf"^\*\*{label}\*\*:", body, re.M):
                    self.error(path, f"{req_id}: missing **{label}**:")
            priority = re.search(r"^\*\*Priority\*\*:\s*(.*?)\s*$", body, re.M)
            if priority and priority.group(1) not in PRIORITIES:
                self.error(path, f'{req_id}: invalid Priority "{priority.group(1)}"')
            source = re.search(r"^\*\*Source\*\*:(.*)$", body, re.M)
            for ref in PRD_REF.findall(source.group(1)) if source else []:
                if ref not in prd_ids:
                    self.error(path, f"{req_id}: Source {ref} has no file in docs/prds/")
        self.check_placeholders(path, text)
        self.check_links(path, text)
        return ids


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check a project against the dev-flow/v1 layout.")
    parser.add_argument("root", nargs="?", default=".", help="project root (default: current directory)")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"not a directory: {root}", file=sys.stderr)
        return 2
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    findings = Checker(root).run()
    print(f"{LAYOUT} layout check: {root}")
    for finding in findings:
        print(f"{finding.level:<5} {finding.path}: {finding.message}")
    errors = sum(finding.level == "ERROR" for finding in findings)
    print(f"Result: {errors} error(s), {len(findings) - errors} warning(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
