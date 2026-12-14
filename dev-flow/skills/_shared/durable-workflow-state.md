# Durable Workflow State

This is the authoritative persistence contract for dev-flow skills that accumulate findings, user answers, decisions, approvals, or generated structure across multiple steps or turns.

## Core Invariant

The filesystem artifact is the source of truth for workflow state. Conversation history, task lists, agent memory, and context-compaction summaries are transient aids and MUST NOT be the only place where completed work exists.

A stateful workflow must never have more than one completed meaningful step that has not yet been checkpointed to its artifact.

## Required Lifecycle

1. **Resolve the output path first** — read skills/_shared/output-paths.md and determine the durable target before substantive exploration or the first clarifying question.
2. **Create or resume immediately** — create the final target artifact with Status: Draft, or read and resume the matching existing draft. Do not wait for final approval to create the file.
3. **Checkpoint after every meaningful step** — update the artifact immediately after:
   - discovering codebase or ticket context that affects the result;
   - receiving a user answer, correction, rejection, or approval;
   - selecting, rejecting, or superseding an approach;
   - completing a design section, acceptance-criteria group, scan phase, or task group;
   - identifying a boundary, risk, dependency, unresolved question, or next action.
4. **Write before continuing** — persist the result of the current step before asking the next question, starting the next analysis phase, or invoking another costly tool sequence.
5. **Finalize; do not recreate** — once approved, update the same artifact to its final status and complete its remaining sections. Preserve the decision history that explains the final result.

## Minimum Draft Metadata

Every stateful artifact starts with these four blockquote lines:

    > Status: Draft
    > Current stage: <stage name>
    > Last checkpoint: <ISO-8601 timestamp with offset>
    > Next action: <single concrete next action>

Use the workflow's own final status when complete, such as Approved, Ready for breakdown, or Completed.

## Decision and Approval Tracking

- Distinguish Proposed, Approved, Rejected, and Superseded decisions.
- When the user corrects an earlier statement, update the affected normative section and record the correction in the decision log in the same checkpoint.
- Never present an unapproved proposal as settled fact.
- Record each user answer in concise domain language; do not rely on opaque answers such as A, B, or yes without the question and interpreted meaning.
- Keep open questions and the next action current so another agent can resume without reconstructing the conversation.

## Resuming

Before creating a new artifact, search for a matching draft by requirement ID, ticket ID, topic slug, or explicit design link.

When a draft exists:

1. Read it completely.
2. Reconcile it with current project files and the latest user message.
3. Resume from Current stage and Next action.
4. Do not repeat already approved questions or discard recorded corrections.

## Write Failure

If the artifact cannot be created or updated:

1. Stop the stateful workflow before accumulating more findings or asking another question.
2. Tell the user which path failed and why.
3. Fix the write path or obtain the required permission.
4. Resume only after the checkpoint succeeds.

Never silently fall back to keeping progress only in conversation context or memory.

## Safety and Hygiene

- Do not store secrets, credentials, tokens, personal authentication data, or raw sensitive payloads in workflow artifacts.
- Preserve unrelated user edits.
- Use focused patches so a checkpoint cannot erase previously approved content.
- Do not commit automatically; repository commit policy remains controlled by the project and user.
