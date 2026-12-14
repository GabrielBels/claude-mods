# PRD-{{NNN}}: {{Title}}

> Status: Draft
> Current stage: {{stage name from the prd skill}}
> Last checkpoint: {{ISO-8601 timestamp with offset}}
> Next action: {{single concrete next action}}
> Priority: {{High, Medium or Low}}
> Product PRD: [prd.md](../prd.md)

## Summary

{{Two to four sentences: what changes, for whom, and why now.}}

## Problem

{{The current situation, who is affected, and the evidence (data, complaints, code paths). No solution here.}}

## Users and Scenarios

{{Each affected user type, then each scenario as "As a <user>, I want <capability> so that <outcome>." Include the unhappy paths that matter.}}

## Goals and Success Metrics

{{Each goal with its metric, baseline, target, and how it is measured. When a goal cannot be measured, say why.}}

## Non-Goals

{{What this PRD deliberately leaves out, one bullet each, so nobody builds it by accident.}}

## Functional Requirements

{{Numbered FR-1, FR-2, ... Each describes one observable, testable behavior: "The system must ..." or "The system should ...". Behavior, not implementation.}}

## Non-Functional Requirements

{{Only the performance, security, privacy, accessibility, reliability, observability, or compliance requirements that constrain this feature, each measurable.}}

## User Experience

{{Main flow, entry points and screens, empty, loading, and error states, copy that matters, links to mockups.}}

## Dependencies and Constraints

{{Other PRDs and REQs, external services, data, legal or business constraints, deadlines.}}

## Risks and Mitigations

{{Each risk with likelihood, impact, and mitigation.}}

## Release Criteria

{{What must be true to ship: PRD-level acceptance, rollout (feature flag, data migration, communication), and how success is checked after release.}}

## Open Questions

{{Each unresolved question with its owner and whether it blocks approval. Write "None." when all are resolved.}}

## Traceability

{{Requirements (REQ-NNN), design docs, and ADRs derived from this PRD. Until the breakdown runs, write "Pending: run /breakdown PRD-NNN."}}

## Decision Log

{{Dated entries: the question, the answer in domain language, and the decision status (Proposed, Approved, Rejected, Superseded).}}
