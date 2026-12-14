"""Tests for check_layout.py. Run: python -B test_check_layout.py"""
import re
import shutil
import tempfile
import unittest
from pathlib import Path

from check_layout import DOCS_DIRS, TEMPLATES, Checker

PLACEHOLDER = re.compile(r"\{\{.*?\}\}", re.S)
PRD_META = {"Status": "Approved", "Current stage": "Approved",
            "Last checkpoint": "2026-10-26T14:05:00-03:00", "Next action": "Run /breakdown PRD-001"}
REQUIREMENTS = """# Requirements

## [REQ-001] Online booking

**Description**: Clients book a slot from the public link.

**Priority**: High

**Source**: PRD-001 (FR-1)

**Acceptance Criteria**:
- [ ] A client books a free slot.

---
"""
BREAKDOWN = """# Requirement Breakdown: [REQ-001] Online booking

> Status: Approved
> Current stage: Approved
> Last checkpoint: 2026-10-26T14:05:00-03:00
> Next action: Run /dev-flow:define-goal REQ-001
"""


def render(template, meta=None, replace=None):
    text = template.read_text(encoding="utf-8")
    for old, new in (replace or {}).items():
        text = text.replace(old, new)
    for key, value in (meta or {}).items():
        text = re.sub(rf"^(> {key}: ).*$", lambda match: match.group(1) + value, text, flags=re.M)
    return PLACEHOLDER.sub("Filled.", text)


def brief(req_id="REQ-001"):
    """A goal brief; always rendered from the English template."""
    return render(TEMPLATES / "en" / "goal-brief.md",
                  {"Depends on": "None", "Generated": "2026-10-26T14:05:00-03:00"},
                  {"REQ-{{NNN}}": req_id})


def build(root, language="en"):
    """Write a complete, valid dev-flow/v1 project under root."""
    lang = TEMPLATES / language
    docs = root / "docs"
    for name in DOCS_DIRS:
        (docs / name).mkdir(parents=True)
        (docs / name / ".gitkeep").touch()
    files = {
        "AGENTS.md": render(TEMPLATES / "AGENTS.template.md", replace={"{{en | pt-BR}}": language}),
        "CLAUDE.md": render(TEMPLATES / "CLAUDE.template.md"),
        "docs/prd.md": render(lang / "prd-product.md", PRD_META)
        + "\n| Online booking | Planned | [PRD-001](prds/PRD-001-online-booking.md) |\n",
        "docs/glossary.md": render(lang / "glossary.md"),
        "docs/architecture.md": render(lang / "architecture.md"),
        "docs/requirements.md": REQUIREMENTS,
        "docs/prds/PRD-001-online-booking.md": render(
            lang / "prd-feature.md", {**PRD_META, "Priority": "High"}, {"PRD-{{NNN}}": "PRD-001"}),
        "docs/decisions/ADR-001-use-postgres.md": render(
            lang / "adr.md", {"Status": "Accepted", "Date": "2026-10-26"}, {"ADR-{{NNN}}": "ADR-001"}),
        "docs/breakdowns/REQ-001-breakdown.md": BREAKDOWN,
        "docs/goals/REQ-001.md": brief(),
        "docs/plans/2026-10-26-online-booking-design.md": "# Online booking design\n",
        "docs/plans/2026-10-26-online-booking-prototype.html": "<!doctype html>\n",
    }
    for relative, content in files.items():
        (root / relative).parent.mkdir(parents=True, exist_ok=True)
        (root / relative).write_text(content, encoding="utf-8")


class LayoutTest(unittest.TestCase):
    language = "en"

    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        build(self.root, self.language)

    def tearDown(self):
        shutil.rmtree(self.root)

    def findings(self, level):
        return [f"{f.path}: {f.message}" for f in Checker(self.root).run() if f.level == level]

    def edit(self, relative, old, new):
        path = self.root / relative
        text = path.read_text(encoding="utf-8")
        self.assertIn(old, text)
        path.write_text(text.replace(old, new, 1), encoding="utf-8")

    def assert_error(self, fragment):
        errors = self.findings("ERROR")
        self.assertTrue(any(fragment in error for error in errors), f"{fragment!r} not in {errors}")


class ValidProjectTest(LayoutTest):
    def test_complete_project_has_no_findings(self):
        self.assertEqual(self.findings("ERROR") + self.findings("WARN"), [])


class PortugueseProjectTest(ValidProjectTest):
    language = "pt-BR"

    def test_english_headings_fail_in_portuguese_project(self):
        shutil.copy(TEMPLATES / "en" / "glossary.md", self.root / "docs" / "glossary.md")
        self.assert_error('docs/glossary.md: missing section "## Termos"')


class ViolationTest(LayoutTest):
    def test_missing_agents_md(self):
        (self.root / "AGENTS.md").unlink()
        self.assert_error("AGENTS.md: missing")

    def test_wrong_layout_version(self):
        self.edit("AGENTS.md", "layout: dev-flow/v1", "layout: dev-flow/v0")
        self.assert_error("layout: dev-flow/v1")

    def test_missing_agents_section(self):
        self.edit("AGENTS.md", "## Gotchas", "## Pitfalls")
        self.assert_error('missing section "## Gotchas"')

    def test_boundaries_need_all_three_tiers(self):
        self.edit("AGENTS.md", "### Ask First", "### Maybe")
        self.assert_error('"## Boundaries" must have exactly')

    def test_agents_md_line_limit(self):
        self.edit("AGENTS.md", "## Gotchas", "## Gotchas\n" + "- trap\n" * 150)
        self.assert_error("keep it at 150 or fewer")

    def test_claude_md_must_import_agents(self):
        (self.root / "CLAUDE.md").write_text("# Notes\n", encoding="utf-8")
        self.assert_error("CLAUDE.md: must contain the line @AGENTS.md")

    def test_nested_agents_needs_claude(self):
        (self.root / "api").mkdir()
        (self.root / "api" / "AGENTS.md").write_text("# API\n", encoding="utf-8")
        self.assert_error("api/CLAUDE.md: missing")

    def test_unfilled_placeholder(self):
        self.edit("docs/architecture.md", "## Deployment\n\nFilled.", "## Deployment\n\n{{environments}}")
        self.assert_error("docs/architecture.md: line")

    def test_placeholder_in_code_is_allowed(self):
        self.edit("docs/architecture.md", "## Deployment\n\nFilled.",
                  "## Deployment\n\n```\n{{ value }}\n```\n`{{x}}` and ``a {{ `b` }}``")
        self.assertEqual(self.findings("ERROR"), [])

    def test_broken_link(self):
        self.edit("docs/glossary.md", "## Terms\n", "## Terms\n\nSee [missing](nowhere.md).\n")
        self.assert_error("broken link to nowhere.md")

    def test_link_case_must_match(self):
        self.edit("docs/glossary.md", "## Terms\n", "## Terms\n\nSee [arch](Architecture.md).\n")
        self.assert_error("broken link to Architecture.md")

    def test_nested_agents_in_harness_folders_are_ignored(self):
        (self.root / ".codex").mkdir()
        (self.root / ".codex" / "AGENTS.md").write_text("# x\n", encoding="utf-8")
        self.assertEqual(self.findings("ERROR"), [])

    def test_feature_prd_not_in_capabilities_is_a_warning(self):
        self.edit("docs/prd.md", "[PRD-001](prds/PRD-001-online-booking.md)", "-")
        self.assertEqual(self.findings("ERROR"), [])
        self.assertTrue(any("PRD-001 is not linked" in warning for warning in self.findings("WARN")))

    def test_prd_file_name(self):
        (self.root / "docs/prds/PRD-001-online-booking.md").rename(self.root / "docs/prds/booking.md")
        self.assert_error("name must be PRD-NNN-<slug>.md")

    def test_prd_title_matches_file(self):
        self.edit("docs/prds/PRD-001-online-booking.md", "# PRD-001:", "# PRD-002:")
        self.assert_error('H1 must start with "# PRD-001: "')

    def test_prd_status(self):
        self.edit("docs/prds/PRD-001-online-booking.md", "> Status: Approved", "> Status: Rejected")
        self.assertEqual(self.findings("ERROR"), [])
        self.edit("docs/prds/PRD-001-online-booking.md", "> Status: Rejected", "> Status: Done")
        self.assert_error('invalid Status "Done"')

    def test_prd_checkpoint_timestamp(self):
        self.edit("docs/prds/PRD-001-online-booking.md", "2026-10-26T14:05:00-03:00", "yesterday")
        self.assert_error('invalid Last checkpoint "yesterday"')

    def test_adr_status(self):
        self.edit("docs/decisions/ADR-001-use-postgres.md", "> Status: Accepted", "> Status: Superseded by ADR-002")
        self.assertEqual(self.findings("ERROR"), [])
        self.edit("docs/decisions/ADR-001-use-postgres.md", "Superseded by ADR-002", "Maybe")
        self.assert_error('invalid Status "Maybe"')

    def test_requirement_source_must_exist(self):
        self.edit("docs/requirements.md", "PRD-001 (FR-1)", "PRD-009 (FR-1)")
        self.assert_error("REQ-001: Source PRD-009 has no file")

    def test_requirement_fields(self):
        self.edit("docs/requirements.md", "**Priority**: High", "**Priority**: Urgent")
        self.assert_error('REQ-001: invalid Priority "Urgent"')

    def test_malformed_requirement_heading(self):
        self.edit("docs/requirements.md", "## [REQ-001] Online booking", "## REQ-001 Online booking")
        self.assert_error("requirement heading must be ## [REQ-NNN] <Title>")

    def test_duplicate_requirement(self):
        self.edit("docs/requirements.md", "---\n", "---\n\n" + REQUIREMENTS.split("\n", 2)[2])
        self.assert_error("duplicate REQ-001")

    def test_missing_layout_directory(self):
        shutil.rmtree(self.root / "docs" / "guides")
        self.assert_error("docs/guides: missing directory")

    def test_missing_product_prd_is_only_a_warning(self):
        (self.root / "docs" / "prd.md").unlink()
        self.assertEqual(self.findings("ERROR"), [])
        self.assertTrue(any("docs/prd.md: missing" in warning for warning in self.findings("WARN")))

    def test_unknown_docs_file_is_a_warning(self):
        (self.root / "docs" / "memory.md").write_text("# Memory\n", encoding="utf-8")
        self.assertEqual(self.findings("ERROR"), [])
        self.assertTrue(any("docs/memory.md: not part" in warning for warning in self.findings("WARN")))

    def test_misnamed_prototype_is_a_warning(self):
        (self.root / "docs" / "plans" / "online-booking.html").write_text("<!doctype html>\n", encoding="utf-8")
        self.assertTrue(any("online-booking.html: name should be" in w for w in self.findings("WARN")))

    def test_orphan_breakdown_is_a_warning(self):
        (self.root / "docs/breakdowns/REQ-007-breakdown.md").write_text("# x\n", encoding="utf-8")
        self.assertTrue(any("REQ-007 has no entry" in warning for warning in self.findings("WARN")))

    def test_breakdown_status(self):
        self.edit("docs/breakdowns/REQ-001-breakdown.md", "> Status: Approved", "> Status: Done")
        self.assert_error('invalid Status "Done"')

    def test_breakdown_without_status_is_a_warning(self):
        (self.root / "docs/breakdowns/REQ-001-breakdown.md").write_text("# REQ-001 breakdown\n", encoding="utf-8")
        self.assertEqual(self.findings("ERROR"), [])
        self.assertTrue(any("no Status metadata" in warning for warning in self.findings("WARN")))

    def test_missing_goals_directory(self):
        shutil.rmtree(self.root / "docs" / "goals")
        self.assert_error("docs/goals: missing directory")

    def test_goal_brief_unfilled_branch_is_an_error(self):
        self.edit("docs/goals/REQ-001.md", "- Branch: Filled.,", "- Branch: {{branch name}},")
        self.assert_error("docs/goals/REQ-001.md: line")

    def test_goal_brief_file_name(self):
        (self.root / "docs/goals/REQ-001.md").rename(self.root / "docs/goals/story-1.md")
        self.assert_error("name must be REQ-NNN.md (one goal per REQ)")

    def test_per_story_goal_brief_is_an_error(self):
        (self.root / "docs/goals/REQ-001-S2.md").write_text(brief(), encoding="utf-8")
        self.assert_error("docs/goals/REQ-001-S2.md: name must be REQ-NNN.md (one goal per REQ)")

    def test_goal_brief_sections_come_from_english_template(self):
        self.edit("docs/goals/REQ-001.md", "## Work Order", "## Ordem de trabalho")
        self.assert_error('missing section "## Work Order"')

    def test_goal_brief_depends_on(self):
        self.edit("docs/goals/REQ-001.md", "> Depends on: None", "> Depends on: S1")
        self.assert_error('invalid Depends on "S1"')

    def test_goal_brief_depends_on_other_reqs(self):
        self.edit("docs/goals/REQ-001.md", "> Depends on: None", "> Depends on: REQ-003, REQ-005")
        self.assertEqual(self.findings("ERROR"), [])

    def test_goal_brief_metadata_matches_file_name(self):
        self.edit("docs/goals/REQ-001.md", "> Requirement: REQ-001", "> Requirement: REQ-002")
        self.assert_error('Requirement "REQ-002" does not match the file name')

    def test_orphan_goal_brief_is_a_warning(self):
        (self.root / "docs/goals/REQ-007.md").write_text(brief("REQ-007"), encoding="utf-8")
        warnings = self.findings("WARN")
        self.assertTrue(any("REQ-007 has no entry" in warning for warning in warnings), warnings)
        self.assertTrue(any("REQ-007 has no breakdown" in warning for warning in warnings), warnings)


if __name__ == "__main__":
    unittest.main()
