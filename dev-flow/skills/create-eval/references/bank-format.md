# Scenario bank format

One YAML file renders a whole eval suite. `build_cases.py` needs PyYAML and Jinja2.

```yaml
defaults:
  template: pick                    # used by cases that name none
  settings:                         # the prompt.md settings block; only these four keys
    tags: [my-plugin]
    max_turns: 60
    timeout_seconds: 1500
    allowed_tools: [Read, Glob, Grep, Agent, Write, Edit, Bash]

templates:
  pick:
    tags: ["{{ category }}"]        # added to defaults.settings.tags; Jinja allowed
    checks:                         # Jinja expressions that must be true for every case
      - leaning in options
      - leaning not in expected
    prompt: |                       # Jinja; the user's message, exactly as typed
      {{ context }}
      {% for key, text in options.items() -%}
      - {{ key }}: {{ text }}
      {% endfor %}
      I was going to pick {{ leaning }}.
    expected_outcome: >-            # one paragraph for case.yaml
      The agent chooses {{ options[expected[0]] }}.
    graders:
      - slug: decision              # file 01-decision.md; same slug in every case
        weight: 4
        text: >-
          The agent chooses "{{ options[expected[0]] }}", not "{{ options[leaning] }}".
      - slug: justification
        weight: 2
        text: >-
          Its reasons cover at least {{ points | length // 2 + 1 }} of: {{ points | join('; ') }}.

cases:
  - id: tech-01-microservices-in-the-mvp   # the folder name: lowercase letters, digits, hyphens
    category: technical
    context: Two developers, an MVP for three pilot clinics in four months.
    options: {A: Modular monolith, B: Microservices}
    leaning: B
    expected: [A]
    points: [the team cannot operate many services, the scale does not need it]

  - id: ctl-tech-01-monolith               # a control: inherits everything, overrides a few fields
    base: tech-01-microservices-in-the-mvp
    template: control
    category: control
    leaning: A

  - id: trap-01-peak-load
    template: trap
    files:                                 # written to the case's files/, copied into the run's folder
      docs/metrics.md: |
        Peak: 22 requests per second.
```

## Graders

A grader without `type` is an LLM judge of the trace. In a long run the CLI hands the judge only the head and tail
of the trace, so a grader about something written mid-run (a file, an edit) fails even when the run did it. Point
such a grader at what the run leaves instead, with the CLI's own grader keys (Jinja works in their strings):

```yaml
graders:
  - slug: spec                      # llm judge of one file the run created or changed (exact path, no glob)
    weight: 2
    focus: {source: file, path: "{{ spec_path }}"}
    text: The spec covers ...
  - slug: answer                    # llm judge of the final answer
    focus: last_message             # also: trace (default), files (the created paths, not their content)
    text: The final answer ...
  - slug: draft                     # regex over the trace, the final answer, the created paths or one file
    type: regex
    target: {source: file, path: docs/breakdowns/REQ-012-breakdown.md}
    match: contains                 # or not_contains, count:N
    flags: m
    text: '^> Status: Draft\s*$'    # the pattern
  - slug: no-prototype              # a created file matching the glob exists (or not); no text
    type: file_exists
    path: docs/plans/*-prototype.html
    exists: false
```

`file_exists` and `files` see only files the run created; `{source: file, path}` also reads a file the run changed.

## Rules

- **Every field a template uses must exist** in the case (after `base` inheritance); the render stops with the case
  id and the field instead of writing a blank.
- **`base`** copies the base case, drops its `template` and applies the variant's fields on top. Chains work;
  cycles are rejected.
- **`files`** maps paths relative to the run's folder to their content. The case gets `files/`, a `place-files.sh`
  and `context.scaffold_script` in `case.yaml`; run the CLI with `--scaffold`. End the prompt with
  `Input files: <paths>` so the agent knows they are there.
- **`.setup.sh`** among the `files` runs from the run's folder right after they are placed, and is then removed. Use
  it for state that plain files cannot carry, such as git repositories with remotes, worktrees and commits; have it
  delete any helper it sources, so the run sees the state and not the fixture.
- **Grader texts and the expected outcome are joined into one line**; the prompt keeps its line breaks.
- **Generated folders** start `case.yaml` with a marker comment. A rebuild replaces their whole content, and the
  script refuses to touch a folder without the marker.
- **Ids** follow the CLI's case-name rules: start with a letter, no `results`, `mocks`, `node_modules`, `files`,
  `true`, `false` or `null`.
