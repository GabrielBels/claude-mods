---
name: fix-pr-comments
version: 1.0.0
description: "Fetch PR review comments, validate each, and implement fixes."
argument-hint: "[PR number or comment URL — defaults to current branch PR]"
disable-model-invocation: true
---

# Fix PR Comments

Address review feedback on a pull request. Supports two modes: fix all comments on a PR, or fix a specific comment provided by the user.

## Step 1: Identify the PR and comments

**If $ARGUMENTS contains a GitHub comment URL or pasted comment text:**
- This is single-comment mode. Parse the comment and skip to Step 3.

**If $ARGUMENTS contains a PR number (or is empty):**
- If a number is given, use it. Otherwise get the current branch's PR:
  ```bash
  gh pr view --json number -q '.number'
  ```
- If no PR exists, tell the user and stop.

## Step 2: Fetch all review comments

Gather comments from all three sources — `gh pr view` misses inline code comments:

General PR comments (conversation-level):
```bash
gh pr view $PR_NUMBER --json comments -q '.comments[] | {author: .author.login, body: .body}'
```

Inline review comments (line-specific code feedback):
```bash
gh api repos/{owner}/{repo}/pulls/$PR_NUMBER/comments --jq '.[] | {author: .user.login, path: .path, line: .line, body: .body, id: .id, in_reply_to_id: .in_reply_to_id}'
```

Review-level comments (top-level review bodies):
```bash
gh pr view $PR_NUMBER --json reviews -q '.reviews[] | select(.body != "") | {author: .author.login, state: .state, body: .body}'
```

Present comments grouped by file:
- **Author** and **comment text**
- **File and line** (for inline comments)
- **Status**: whether it looks like a change request vs a question vs already addressed

Ask the user which comments to address (all, specific ones, or skip some).

## Step 3: Address each comment — fix one, verify, then next

For each comment the user wants to fix:

1. **Read**: Read the relevant code in full context.
2. **Validate**: Is the feedback correct? Does the suggested change make sense?
3. **Report**: Tell the user your assessment BEFORE making changes. If you disagree with the feedback, explain why — the user decides.
4. **Implement**: If the user agrees the fix is valid, make the change.
5. **Verify**: Run the project's build and test commands to confirm nothing broke.
6. **Stage**: `git add` the changed files.

Move to the next comment only after verifying the current fix.

## Step 4: Commit

After all selected comments are addressed, commit the staged changes with a message such as `fix: address PR review feedback`.

## Step 5: Review with /simplify

After committing, suggest to the user:

"PR comments addressed and committed. You can run `/simplify` to review the changed code for reuse opportunities, quality, and efficiency improvements."

## Rules

- ALWAYS validate before implementing. Do not blindly apply every comment.
- If a comment is a question (not a change request), flag it — the user may want to reply on the PR rather than change code.
- One commit for all fixes unless the user requests otherwise.
- If build or tests fail after a fix, stop and investigate before continuing to the next comment.
