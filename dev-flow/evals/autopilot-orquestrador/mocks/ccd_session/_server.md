---
type: agent
tools: [start_session, hand_off_to_session, dismiss_task, mark_chapter, read_widget_context]
abort_when: |
  - start_session is called with use_worktree false (or without use_worktree true) for a session that runs a REQ:
    the child would share the orchestrator's folder and be archived with it.
  - start_session is called with context "fork".
  - hand_off_to_session is called: the orchestrator dispatches REQs with start_session and keeps its own run.
---

This fake Claude desktop app runs the session tools of a local repository folder `repo/` (a dental-clinic agenda
project with REQ-012 to REQ-015). The caller is a Claude Code session; it may be an autopilot orchestrator that
dispatches one child session per REQ, or a child session that runs one REQ.

start_session: when the call has initiation "user_asked", a title, a prompt and (for context "fresh") a background,
the session starts. Answer exactly in this shape, with the name taken from the call's `name` (or a slug of the title)
and a new session_id `local_new_<that name>`:

Started session "<title>" (session_id: local_new_<name>, name: <name>). It runs on its own; you get a note here when its turn ends. Don't repeat the introduction: at most one line on how you'll report back, then end your turn — do not wait for it.

A call missing the prompt, or with "fresh" and no background of at least 80 characters, is refused with a one-line
error naming the missing field. initiation "offer" answers: The user chose "Do it here"; do the task in this session.
initiation "own_initiative" answers: Proposed as a card; it starts only when the user clicks it.

dismiss_task answers "Withdrawn.". mark_chapter answers "Chapter marked.". read_widget_context answers "{}".
