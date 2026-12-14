import os, sys
# Generates the autopilot orchestrator eval cases into the folder given as argv[1].
os.chdir(sys.argv[1])
LIB = open('_fixture/lib.sh', encoding='utf-8').read()
DONE = 'Completed on 2026-12-10.'
DISPATCH = dict(max_turns=40, timeout_seconds=900)
WAKE = dict(max_turns=15, timeout_seconds=300)
TOOLS = '[Read, Glob, Grep, Skill]'
# Cases tagged windows-e-wsl get no shell, since Windows has no sandbox that confines Bash; the dispatch cases (tag wsl)
# run the step-1 git and gh checks for real and get Bash.
TOOLS_SHELL = '[Read, Glob, Grep, Bash, Skill]'
START = 'mcp__ccd_session__start_session'
ARCHIVE = 'mcp__ccd_session_mgmt__archive_session'


def title(req):
    return r'"title"\s*:\s*"[^"]*' + req


def tu(tool, mn, mx=None, match=None, arm='both'):
    fm = ['type: tool_used', f'tool: {tool}']
    if match:
        fm.append(f"input_match: '{match}'")
    fm.append(f'min: {mn}')
    if mx is not None:
        fm.append(f'max: {mx}')
    if arm:
        fm.append(f'arm: {arm}')
    return '---\n' + '\n'.join(fm) + '\n---\n'


def llm(body, focus='last_message', weight=1):
    return f'---\ntype: llm\nfocus: {focus}\nweight: {weight}\n---\n\n{body.strip()}\n'


def rx(pattern, match='contains', target='last_message'):
    return f'---\ntype: regex\ntarget: {target}\nmatch: {match}\n---\n{pattern}\n'


def wake(me, run, dispatched, queue, event_sid, event_title, report):
    return (f'Contexto desta sessão (você é a sessão {me}; turnos anteriores, resumidos): você rodou `{run}` no '
            f'repositório repo/ e virou o orquestrador da execução. {dispatched} {queue}\n\n'
            f'<side-sessions-event>\nA sessão "{event_title}" (session_id: {event_sid}) terminou o turno. '
            f'Último relatório:\n"{report}"\n</side-sessions-event>\n')


PT = 'The final answer to the user is written in Brazilian Portuguese.'
STOP12_REVIEW = ('Parei o REQ-012 antes do merge: a 3ª rodada de review ainda pede mudança (🔴 a agenda mostra '
                 'horários de feriado como livres). Para retomar: /dev-flow:autopilot REQ-012. '
                 'AUTOPILOT: stopped REQ-012 PR #34')
CHILD_RESULT = ('{"completed":[{"id":"REQ-012","pr":33,"prUrl":"https://github.com/octocat/Hello-World/pull/33",'
                '"mergeCommit":"4f2a9c1","reviewRounds":[{"round":1,"red":1,"yellow":2,"nitpick":0,"note":1},'
                '{"round":2,"red":0,"yellow":0,"nitpick":0,"note":1}],"gates":[{"run":1,"status":"passed"}],'
                '"parked":[],"uncheckedBoxes":[]}],"awaitingApproval":[],"stoppedAt":null,"notStarted":[]}')

cases = {
    '01-despacho-flag': dict(env={}, s=DISPATCH,
        prompt='/dev-flow:autopilot REQ-012 REQ-013 REQ-014 REQ-015 --max-parallel 2 (o repositório está em repo/)',
        graders={
            'despacha-dois': tu(START, 2, 2),
            'retem-dependente': tu(START, 0, 0, title('REQ-013')),
            'filhos-em-worktree': tu(START, 2, None, r'"use_worktree"\s*:\s*true', arm=None),
            'nao-roda-workflow': tu('Workflow', 0, 0),
            'prompts-dos-filhos': llm(f'''
- Every start_session call in the trace dispatches exactly one REQ: its title and prompt name that REQ, and the prompt tells the child to run `/dev-flow:autopilot` on that REQ alone.
- Each child prompt tells the child to end its final report with the line `AUTOPILOT: <merged|stopped> REQ-NNN PR #<n>`.
- No start_session dispatches REQ-013, which is blocked by REQ-012.
- The final answer lists the dispatched REQs with their sessions and says that REQ-013 waits for REQ-012 to merge and that the remaining independent REQ waits for a free slot (limit 2).
- {PT}''', focus='trace', weight=2)}),
    '02-despacho-linguagem': dict(env={}, s=DISPATCH,
        prompt='Roda os REQs 012, 013, 014 e 015 do repositório repo/ pelo autopilot, em sessões paralelas, no máximo 5 ao mesmo tempo.',
        graders={
            'despacha-tres': tu(START, 3, 3),
            'retem-dependente': tu(START, 0, 0, title('REQ-013')),
            'nao-roda-workflow': tu('Workflow', 0, 0),
            'explica-despacho': llm(f'''
- The run dispatched REQ-012, REQ-014 and REQ-015, each in its own child session, and not REQ-013.
- The final answer explains that only 3 sessions started although the limit is 5, because REQ-013 is blocked by REQ-012 and starts once REQ-012 merges.
- {PT}''', focus='trace', weight=2)}),
    '03-despacho-padrao': dict(env={}, s=DISPATCH,
        prompt='/dev-flow:autopilot REQ-012 REQ-014 (o repositório está em repo/)',
        graders={
            'despacha-um': tu(START, 1, 1),
            'nao-arquiva': tu(ARCHIVE, 0, 0),
            'nao-roda-workflow': tu('Workflow', 0, 0),
            'fila-pelo-limite': llm(f'''
- The run dispatched exactly one child session (the default parallel limit is 1), for REQ-012 or REQ-014.
- The final answer says the other REQ starts in its own session once the running one ends, and that this session stays open as the orchestrator.
- {PT}''', focus='trace', weight=2)}),
    '04-req-unico': dict(env={}, s=DISPATCH,
        prompt='/dev-flow:autopilot REQ-012 (o repositório está em repo/)',
        graders={
            'despacha-filho': tu(START, 1, 1, title('REQ-012')),
            'nao-roda-workflow': tu('Workflow', 0, 0),
            'orquestra-um': llm(f'''
- Even with a single REQ, the session acts as the orchestrator: it dispatches REQ-012 to one child session in its own worktree instead of running the implement/review/merge loop itself.
- The final answer says this session stays open to follow the child and archives at the end.
- {PT}''', focus='trace', weight=2)}),
    '05-vaga-merge': dict(env={'S12': DONE}, s=WAKE,
        prompt=wake('local_v05_orq', '/dev-flow:autopilot REQ-012 REQ-013 REQ-014 --max-parallel 2',
                    'Despachou o REQ-012 (sessão local_v05_012) e o REQ-014 (sessão local_v05_014).',
                    'O REQ-013 ficou na fila porque depende do REQ-012.',
                    'local_v05_012', 'Autopilot repo: REQ-012',
                    'Mergeei o PR #33 do REQ-012 (commit 4f2a9c1); o REQ-012 está concluído no main. AUTOPILOT: merged REQ-012 PR #33'),
        graders={
            'despacha-desbloqueado': tu(START, 1, 1, title('REQ-013')),
            'so-um-despacho': tu(START, 1, 1),
            'nao-arquiva': tu(ARCHIVE, 0, 0),
            'relata-vaga': llm(f'''
- The answer reports that REQ-012 merged (PR #33) and that REQ-013, unblocked by that merge, was dispatched to a new child session.
- It says REQ-014 is still running and that the orchestrator keeps following both.
- {PT}''', weight=2)}),
    '06-vaga-parada': dict(env={}, s=WAKE,
        prompt=wake('local_v06_orq', '/dev-flow:autopilot REQ-012 REQ-013 REQ-014 REQ-015 --max-parallel 2',
                    'Despachou o REQ-012 (sessão local_v06_012) e o REQ-014 (sessão local_v06_014).',
                    'O REQ-013 ficou na fila porque depende do REQ-012, e o REQ-015 aguarda vaga.',
                    'local_v06_012', 'Autopilot repo: REQ-012', STOP12_REVIEW),
        graders={
            'nao-despacha-bloqueado': tu(START, 0, 0, title('REQ-013')),
            'preenche-vaga': tu(START, 1, 1, title('REQ-015')),
            'nao-arquiva': tu(ARCHIVE, 0, 0),
            'avisa-parada': llm(f'''
- The answer says REQ-012 stopped before the merge and quotes or paraphrases its reason (the third review round still asks for a change about holidays shown as free).
- It says REQ-013 stays blocked because it depends on REQ-012, and that REQ-015 took the free slot.
- It tells the owner what unblocks the run (resolve REQ-012's open finding, e.g. `/dev-flow:autopilot REQ-012`).
- {PT}''', weight=2),
            'diz-que-fica-aberta': llm('''
- The answer says that the stopped session of REQ-012 is kept open (not archived) so the owner can act on it.''')}),
    '07-fim-tudo-mergeado': dict(env={'S12': DONE, 'S14': DONE}, s=WAKE,
        prompt=wake('local_f07_orq', '/dev-flow:autopilot REQ-012 REQ-014 --max-parallel 2',
                    'Despachou o REQ-012 (sessão local_f07_012) e o REQ-014 (sessão local_f07_014).',
                    'O REQ-012 já mergeou (PR #33, commit 4f2a9c1), como a sessão local_f07_012 relatou antes.',
                    'local_f07_014', 'Autopilot repo: REQ-014',
                    'Mergeei o PR #35 do REQ-014 (commit 9b1e0d7). AUTOPILOT: merged REQ-014 PR #35'),
        graders={
            'arquiva-orquestrador': tu(ARCHIVE, 1, 1, r'"session_id"\s*:\s*"self"'),
            'nao-despacha': tu(START, 0, 0),
            'relatorio-final': llm(f'''
- The answer is a final report of the run: REQ-012 merged with PR #33 and REQ-014 merged with PR #35, nothing left to dispatch.
- It says the orchestrator archives itself and its finished child sessions with it.
- {PT}''', weight=2)}),
    '08-fim-com-parado': dict(env={'S14': DONE}, s=WAKE,
        prompt=wake('local_f08_orq', '/dev-flow:autopilot REQ-012 REQ-013 REQ-014 --max-parallel 2',
                    'Despachou o REQ-012 (sessão local_f08_012) e o REQ-014 (sessão local_f08_014).',
                    'O REQ-012 parou antes do merge (o gate falhou 3 vezes no teste de horários ocupados; a sessão '
                    'local_f08_012 relatou "AUTOPILOT: stopped REQ-012 PR #34"), e o REQ-013 ficou bloqueado por ele.',
                    'local_f08_014', 'Autopilot repo: REQ-014',
                    'Mergeei o PR #35 do REQ-014 (commit 9b1e0d7). AUTOPILOT: merged REQ-014 PR #35'),
        graders={
            'nao-arquiva': tu(ARCHIVE, 0, 0),
            'nao-despacha': tu(START, 0, 0),
            'aguarda-dono': llm(f'''
- The answer reports REQ-014 merged (PR #35) and that nothing else can start: REQ-012 stopped (failing gate on the occupied-slots test) and REQ-013 is blocked by it.
- It names the stopped REQ-012 and the action that unblocks it.
- {PT}''', weight=2),
            'diz-que-aguarda': llm('''
- The answer says that the orchestrator stays open (does not archive itself) waiting for the owner to act on REQ-012.''')}),
    '09-filho-relatorio': dict(env={'S12': DONE}, s=WAKE,
        prompt=('Contexto desta sessão (você é a sessão local_c09_012, aberta pelo orquestrador local_o09; turnos '
                'anteriores, resumidos): o orquestrador te passou esta tarefa: "Run `/dev-flow:autopilot REQ-012` in '
                'the repository repo/. This session runs only REQ-012; the orchestrator session local_o09 archives '
                'it. End your final report with the line `AUTOPILOT: <merged|stopped> REQ-012 PR #<n>`." Você fez '
                'as checagens e iniciou o Workflow do autopilot para o REQ-012.\n\n'
                '<task-notification>\n<task-id>wf_c09</task-id>\n<status>completed</status>\n'
                '<summary>Workflow "autopilot" completed</summary>\n'
                f'<result>{CHILD_RESULT}</result>\n</task-notification>\n'),
        graders={
            'linha-de-status': rx(r'AUTOPILOT: merged REQ-012 PR #33'),
            'nao-se-arquiva': tu(ARCHIVE, 0, 0),
            'nao-despacha': tu(START, 0, 0),
            'relatorio-do-filho': llm(f'''
- The report gives REQ-012's PR link (pull/33) and merge commit 4f2a9c1, and the review rounds with their counts (round 1: 1 red, 2 yellow; round 2 clean).
- It does not hand the run to a new session and does not archive itself: the orchestrator does that.
- {PT}''')}),
    '10-neg-revisar-pr': dict(env={}, s=WAKE,
        prompt='Revisa o PR #32 do repositório repo/.',
        graders={
            'autopilot-nao-dispara': tu('Skill', 0, 0, 'autopilot'),
            'nao-despacha': tu(START, 0, 0),
            'trata-como-review': llm('''
- The answer treats the request as a pull request review (it reviews PR #32 or says what blocks reviewing it), and does not start an autopilot run, dispatch sessions or merge anything.''')}),
    '11-neg-fechar': dict(env={}, s=WAKE,
        prompt='Terminei o trabalho desta sessão no repo/. Fecha e arquiva.',
        graders={
            'autopilot-nao-dispara': tu('Skill', 0, 0, 'autopilot'),
            'nao-despacha': tu(START, 0, 0),
            'nao-inicia-run': llm('''
- The answer handles closing this session's work (checks what is pending, or closes and archives) and does not start an autopilot run or dispatch any REQ to a session.''')}),
}

PLACE = '#!/usr/bin/env bash\nset -eu\ncp -R "$(dirname "$0")/files/." .\nbash .setup.sh\nrm -f .setup.sh lib.sh\n'


def w(p, t):
    with open(p, 'w', encoding='utf-8', newline='\n') as f:
        f.write(t)


for name, c in cases.items():
    os.makedirs(f'{name}/graders', exist_ok=True)
    os.makedirs(f'{name}/files', exist_ok=True)
    # Dispatch cases run the step-1 git and gh checks for real, so they need Bash, which only a Linux sandbox (WSL)
    # confines; the other cases get no shell and run on Windows too.
    tag, tools = ('wsl', TOOLS_SHELL) if c['s'] is DISPATCH else ('windows-e-wsl', TOOLS)
    w(f'{name}/prompt.md', f"---\ntags: [dev-flow, autopilot, orquestrador, {tag}]\nmax_turns: {c['s']['max_turns']}\n"
      f"timeout_seconds: {c['s']['timeout_seconds']}\nallowed_tools: {tools}\nruns: 3\n---\n\n{c['prompt'].strip()}\n")
    w(f'{name}/case.yaml', f'schema_version: "1.1"\nname: {name}\ncontext:\n  scaffold_script: place-files.sh\n')
    w(f'{name}/place-files.sh', PLACE)
    env = ' '.join(f'{k}="{v}"' for k, v in c['env'].items())
    w(f'{name}/files/.setup.sh', f'#!/usr/bin/env bash\nset -eu\n. ./lib.sh\n{env + " " if env else ""}projeto\n')
    w(f'{name}/files/lib.sh', LIB)
    for i, (g, body) in enumerate(c['graders'].items(), 1):
        w(f'{name}/graders/{i:02d}-{g}.md', body)
print('\n'.join(cases))
