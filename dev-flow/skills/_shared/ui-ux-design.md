# UI and UX Design

The authoritative definition of the UI and UX design that dev-flow skills produce for every flow that touches the user interface. `brainstorming` writes the journey sketch; `breakdown` writes the screen spec and the prototype. Do not embed your own copy; reference this file.

## When a Flow Touches the UI

A flow touches the UI when it adds or changes anything the user sees or does on a screen: a page, modal, drawer, tab, component, state, message, label, navigation path, or interaction. A change that only alters the values an unchanged screen already shows does not. When in doubt, it touches the UI.

## The Project's Design System

When the project's `AGENTS.md` names a design system (tokens, components, per-screen specs, verification checklists), it is the reference for everything below: use its tokens and components, follow the closest existing sibling screen, and write the screen spec where and in the format it defines. Never invent layout, spacing, colors, or interaction patterns to fill a gap; what the design system leaves open is a question for the owner.

## Journey Sketch (brainstorming)

Every direction that changes what a user sees gets one, the smaller and the riskier directions too. It goes in the reply where the owner compares the directions; the draft PRD may keep a copy, never the only one.

Write one journey per user who sees something, as numbered steps, in the language of the conversation. Each step says where the user is, what they do, and what they see. Each state that matters (nothing to show, an error, a refusal) goes right under the step where it happens, as an "if" line. A direction that builds on another tells its own journey, or says in a sentence what changes for each user; it never sends the reader to the other direction ("same as A").

```markdown
*Patient*
1. The day before, gets the reminder and opens the appointment: sees the day, time, and dentist.
2. Confirms, or says they cannot come, and sees the answer recorded.
   - If the appointment was already cancelled: sees that instead of the question.

*Reception*
1. In the morning, opens tomorrow's list: sees who confirmed, who cannot come, and who did not answer.
2. Calls who did not answer and reschedules who cannot come.
   - If everyone confirmed: the list says there is no one to call.
```

Say what the user does and sees, not the controls, positions, emphasis, or means: "confirms the appointment", not "taps the Confirm button"; "the dentist's day", not "the summary on top and the list below"; "sees the new cancellation", not "sees it highlighted"; "gets a reminder", not "gets a WhatsApp message". No layout, components, visual detail, channels, or technical approach; those belong to the screen spec and the design.

## Screen Spec (breakdown)

One spec per flow, scaled to the change: a new message needs a few lines, a new screen needs every item.

- **Purpose**: the user's task and what they get on success.
- **Entry points**: where the user starts the flow.
- **Container and sibling**: page, modal, drawer, or tab, and the existing screen it follows, with the reason.
- **Flow**: the steps or screens in order, the primary action of each, and what follows it.
- **States**: with data, empty, loading, validation, error, and no permission, each one that applies, with what the user sees and can do.
- **Layout**: for each breakpoint the project defines, or desktop and mobile when it defines none.
- **Keyboard and accessibility**: focus order, labels, a keyboard path to every action, and what screen readers announce.
- **Copy**: every user-visible text, in the language of the UI.
- **Design system**: the tokens and components used, and any new pattern with the owner's approval.

Write the spec where the project's design system keeps screen specs. Without one, write it in the design doc's User Interface and Experience section (`/breakdown PRD-NNN`) or in the breakdown's UI and UX Design section (`/breakdown REQ-NNN`), and link it from the other documents instead of copying it.

## Prototype (breakdown)

One HTML file per flow, committed with the design: `{base}/plans/YYYY-MM-DD-<slug>-prototype.html`, with the slug of the design doc when there is one, unless the project's `AGENTS.md` names another place. Every REQ that implements part of the flow links it from its `**UI design**:` line (`requirements-format.md`).

- It opens from disk in any browser, with no build step and no network: CSS and script inline, except a relative link to the project's own token stylesheet when it has one.
- The owner can click through every step of the flow and switch between every state the spec lists.
- It uses fictitious data only, never real personal or customer data.
- It illustrates the spec and never contradicts it. Implementing agents follow the spec and use the prototype as the visual reference; fix any difference before approval.
- It is not production code: implementation builds the screen with the project's own stack and components.

When the harness has a browser, open the prototype, check that every step and state renders without console errors, and show it to the owner; otherwise give the owner its path.

## Approval

The owner approves the screen spec and the prototype together, before the tasks are written. A change to either after approval is a material change to the design.
