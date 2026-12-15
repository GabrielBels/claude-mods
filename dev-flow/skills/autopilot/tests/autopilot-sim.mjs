// Mock run of autopilot.workflow.js control flow: agent() is scripted per scenario, no model is called.
// Usage: node autopilot-sim.mjs ../autopilot.workflow.js
import { readFileSync } from 'node:fs'
const src = readFileSync(process.argv[2], 'utf8').replace(/^export const meta/m, 'const meta')
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor
const rawRun = new AsyncFn('args', 'agent', 'log', 'phase', src)
// A scenario that does not script the final gate gets a gate that passes.
const gateOk = { status: 'passed', headSha: 'g', checks: [{ name: 'build', result: 'passed', detail: 'ok' }], summary: 'ok' }
const run = (args, agent, ...rest) =>
  rawRun(args, async (prompt, o) => {
    const r = await agent(prompt, o)
    return r === undefined && o.phase === 'Gate' ? gateOk : r
  }, ...rest)
const baseArgs = { repoRoot: 'R', defaultBranch: 'main', devFlowRoot: 'D', requirementsPath: 'R/requirements.md',
  reqs: [{ id: 'REQ-1', title: 't1', brief: 'b1' }, { id: 'REQ-2', title: 't2', brief: 'b2' }] }
async function scenario(name, script) {
  const calls = []
  const agent = async (prompt, o) => { calls.push(o.label); const r = script(o, calls); return r }
  const res = await run(baseArgs, agent, () => {}, () => {})
  console.log('==', name, '\n  calls:', calls.join(' | '), '\n  result:', JSON.stringify(res).slice(0, 300))
}
const impl = { status: 'done', pr: 7, branch: 'b', worktree: 'w', summary: 's' }
let n = 0
await scenario('happy: 1 fix round then clean', (o) => {
  if (o.phase === 'Implement') return impl
  if (o.phase === 'Review') return o.label.includes('#1') ? { posted: true, headSha: 'a', findings: [{ light: 'red', headline: 'x' }, { light: 'note', headline: 'n' }], solvesReq: 'partly', summary: '' } : { posted: true, headSha: 'b', findings: [{ light: 'note', headline: 'n' }], solvesReq: 'yes', summary: '' }
  if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok' }
  if (o.phase === 'Merge') return { merged: true, mergeCommit: 'm', reqDone: true, uncheckedBoxes: [], cleanup: 'ok' }
})
await scenario('impl incomplete twice then done', (o, calls) => {
  if (o.phase === 'Implement') return o.label.includes('#3') ? impl : { status: 'incomplete', remaining: 'r', summary: 's' }
  if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
  if (o.phase === 'Merge') return { merged: true, mergeCommit: 'm', reqDone: true, uncheckedBoxes: [], cleanup: 'ok' }
})
await scenario('review never clean -> cap stop', (o) => {
  if (o.phase === 'Implement') return impl
  if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [{ light: 'nitpick', headline: 'x' }], solvesReq: 'yes', summary: '' }
  if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok' }
})
await scenario('merge fails -> stop, REQ-2 not started', (o) => {
  if (o.phase === 'Implement') return impl
  if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
  if (o.phase === 'Merge') return { merged: false, stopReason: 'check failed', reqDone: false, uncheckedBoxes: [], cleanup: '' }
})
await scenario('blocked impl', (o) => ({ status: 'blocked', blocker: 'db down', summary: 's' }))
// The conductor found the branch on origin with an open PR: the REQ starts at review, implement never runs.
async function scenarioArgs(name, args, script) {
  const calls = []
  const agent = async (prompt, o) => { calls.push(o.label); return script(o, calls, prompt) }
  let res
  try { res = await run(args, agent, () => {}, () => {}) } catch (e) { res = { error: e.message } }
  console.log('==', name, '\n  calls:', calls.join(' | '), '\n  result:', JSON.stringify(res).slice(0, 300))
}
const merged = { merged: true, mergeCommit: 'm', reqDone: true, uncheckedBoxes: [], cleanup: 'ok' }
const atReview = { ...baseArgs, reqs: [{ id: 'REQ-1', title: 't1', brief: 'b1', startStage: 'review', pr: 9, prUrl: 'u9', branch: 'feat/x', worktree: 'W' }, baseArgs.reqs[1]] }
await scenarioArgs('open PR: REQ-1 starts at review, REQ-2 implements', atReview, (o, calls, prompt) => {
  if (o.phase === 'Implement') return impl
  if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '', _pr: prompt.match(/pull request #(\d+)/)[1] }
  if (o.phase === 'Merge') return merged
})
await scenarioArgs('review start without worktree -> args error', { ...baseArgs, reqs: [{ id: 'REQ-1', brief: 'b1', startStage: 'review', pr: 9, branch: 'feat/x' }] }, () => impl)
await scenarioArgs('resumed branch: implement prompt says resume', { ...baseArgs, reqs: [{ id: 'REQ-1', title: 't1', brief: 'b1', startStage: 'implement', branch: 'feat/x', worktree: 'W' }] }, (o, calls, prompt) => {
  if (o.phase === 'Implement') { if (!/Resume from the state of its worktree/.test(prompt)) throw new Error('implement prompt lacks the resume note'); return { status: 'blocked', blocker: 'stop here', summary: 's' } }
})
await scenarioArgs('review not posted -> stop at review', baseArgs, (o) => {
  if (o.phase === 'Implement') return impl
  if (o.phase === 'Review') return { posted: false, headSha: 'a', findings: [], solvesReq: 'unknown', summary: 'gh 403' }
})
await scenarioArgs('fix blocked -> stop at fix', baseArgs, (o) => {
  if (o.phase === 'Implement') return impl
  if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [{ light: 'yellow', headline: 'y' }], solvesReq: 'yes', summary: '' }
  if (o.phase === 'Fix') return { status: 'blocked', resolutions: [], checks: '', blocker: 'needs owner' }
})
// Every stage that fetches, pushes or calls gh retries an auth failure once with the repository owner's token, per
// command, and never switches the active account (other sessions on this machine flip it).
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const prompts = {}
  const results = []
  for (const startStage of ['implement', 'gate']) {
    const req = startStage === 'gate' ? { ...baseArgs.reqs[0], startStage, pr: 9, branch: 'feat/x', worktree: 'W' } : baseArgs.reqs[0]
    results.push(await run({ ...baseArgs, reqs: [req] }, async (prompt, o) => {
      ;(prompts[o.phase] = prompts[o.phase] || []).push(prompt)
      if (o.phase === 'Implement') return { ...impl, ghSwitched: 'x -> y' }
      if (o.phase === 'Review') return o.label.includes('#1') ? { posted: true, headSha: 'a', findings: [{ light: 'yellow', headline: 'y' }], solvesReq: 'yes', summary: '' } : { posted: true, headSha: 'b', findings: [], solvesReq: 'yes', summary: '' }
      if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok', testsOnly: true }
      if (o.phase === 'Merge') return merged
    }, () => {}, () => {}))
  }
  const token = (p) => p.includes('GH_TOKEN="$(gh auth token -u <owner>)" gh') &&
    p.includes(`git -c credential.helper= -c 'credential.helper=!f(){ echo username=<owner>; echo "password=$(gh auth token -u <owner>)"; }; f'`) &&
    /owner in the GitHub remote URL/.test(p) && /retry that one command once/.test(p) && /never switch the active account/.test(p)
  for (const p of ['Implement', 'Review', 'Fix', 'Gate', 'Merge']) {
    check((prompts[p] || []).length && prompts[p].every(token), `${p} prompt lacks the per-command token rule`)
    check((prompts[p] || []).every((x) => !/gh auth switch --user|Put the switch in ghSwitched/.test(x)), `${p} prompt still tells the stage to switch accounts`)
  }
  check(results.every((r) => !JSON.stringify(r).includes('ghSwitch')), `result still reports account switches: ${JSON.stringify(results)}`)
  console.log('== gh auth per command, no account switch:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// Every stage carries the personal-data rule; the fix stage blocks on personal data already in the branch history.
{
  const seen = {}
  let fixBlocks = false
  await run({ ...baseArgs, reqs: [baseArgs.reqs[0]] }, async (prompt, o) => {
    seen[o.phase] = /Never write personal data from any database/.test(prompt) && /describe records by role/.test(prompt)
    if (o.phase === 'Fix') fixBlocks = /Personal data already committed on this branch[\s\S]*status "blocked"/.test(prompt)
    if (o.phase === 'Implement') return impl
    if (o.phase === 'Review') return o.label.includes('#1') ? { posted: true, headSha: 'a', findings: [{ light: 'red', headline: 'personal data in a validation record' }], solvesReq: 'yes', summary: '' } : { posted: true, headSha: 'b', findings: [], solvesReq: 'yes', summary: '' }
    if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok' }
    if (o.phase === 'Merge') return merged
  }, () => {}, () => {})
  const missing = ['Implement', 'Review', 'Fix', 'Gate', 'Merge'].filter((p) => !seen[p])
  const ok = !missing.length && fixBlocks
  console.log('== personal-data rule:', ok ? 'ok' : `MISSING in ${missing.join(', ') || '-'}; fix blocks on history: ${fixBlocks}`)
  if (!ok) process.exitCode = 1
}
// The review loop never passes 3 rounds on a pull request: maxReviewRounds above 3 is ignored, and the rounds an
// earlier run already posted (priorRounds) count toward the cap.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const dirty = { posted: true, headSha: 'a', findings: [{ light: 'nitpick', headline: 'x' }], solvesReq: 'yes', summary: '' }
  const loop = async (args) => {
    const calls = []
    const prompts = []
    const res = await run(args, async (prompt, o) => {
      calls.push(o.label)
      prompts.push(prompt)
      if (o.phase === 'Implement') return impl
      if (o.phase === 'Review') return dirty
      if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok' }
      if (o.phase === 'Merge') return merged
    }, () => {}, () => {})
    return { calls, prompts, res }
  }
  const one = { ...baseArgs, reqs: [baseArgs.reqs[0]] }
  const asked6 = await loop({ ...one, maxReviewRounds: 6 })
  const reviews6 = asked6.calls.filter((c) => c.includes('review #'))
  check(reviews6.length === 3 && reviews6[2].includes('review #3'), `maxReviewRounds 6 ran ${reviews6.length} reviews`)
  check(asked6.res.stoppedAt && /the cap is 3 rounds/.test(asked6.res.stoppedAt.reason), `no cap stop: ${JSON.stringify(asked6.res.stoppedAt)}`)
  const lastNote = asked6.calls.map((c, i) => (c.includes('review #') ? /This is the last review round allowed/.test(asked6.prompts[i]) : null)).filter((x) => x !== null)
  check(lastNote.join() === 'false,false,true', `last-round note in reviews: ${lastNote.join()}`)
  const lower = await loop({ ...one, maxReviewRounds: 2 })
  check(lower.calls.filter((c) => c.includes('review #')).length === 2, '--max-rounds 2 did not lower the cap')
  const resumed = { id: 'REQ-1', title: 't1', brief: 'b1', startStage: 'review', pr: 9, prUrl: 'u9', branch: 'feat/x', worktree: 'W' }
  const after2 = await loop({ ...one, reqs: [{ ...resumed, priorRounds: 2 }] })
  const reviews2 = after2.calls.filter((c) => c.includes('review #'))
  check(reviews2.length === 1 && reviews2[0].includes('review #3'), `priorRounds 2 ran ${reviews2.join(',')}`)
  check(/closure review 3 of at most 3/.test(after2.prompts[0]) && /on this pull request's review threads/.test(after2.prompts[0]), 'resumed review is not a closure review of the PR threads')
  check(/This is the last review round allowed/.test(after2.prompts[0]), 'resumed round 3 lacks the last-round note')
  check(!after2.calls.some((c) => c.includes('fix #')), 'a fix ran after the last allowed round')
  const after3 = await loop({ ...one, reqs: [{ ...resumed, priorRounds: 3 }] })
  check(after3.calls.length === 0 && /already had 3 review rounds/.test(after3.res.stoppedAt.reason), `priorRounds 3 still ran ${after3.calls.join(',')}`)
  const implFresh = await loop({ ...one, reqs: [{ ...baseArgs.reqs[0], priorRounds: 3 }] })
  check(implFresh.calls.some((c) => c.includes('review #1')), 'priorRounds counted for a REQ that starts at implement')
  console.log('== review round cap of 3:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// A PR-N item (open pull request with no REQ) starts at review, has no brief, needs no requirementsPath, and closes
// with dev-flow:close "sem arquivar"; keepWorktree leaves the conductor's worktree folder to the session archive.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const { requirementsPath, ...noReqPath } = baseArgs
  const prItem = { id: 'PR-12', title: 'ajuste', startStage: 'review', pr: 12, prUrl: 'u12', branch: 'fix/ajuste', worktree: 'W' }
  const prompts = {}
  const res = await run({ ...noReqPath, reqs: [prItem] }, async (prompt, o) => {
    prompts[o.phase] = prompt
    if (o.phase === 'Implement') return impl
    if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
    if (o.phase === 'Merge') return { merged: true, mergeCommit: 'm', reqDone: false, uncheckedBoxes: [], cleanup: 'ok' }
  }, () => {}, () => {})
  check(!prompts.Implement, 'PR item ran implement')
  check(/has no REQ: its context is its own title and description/.test(prompts.Review || ''), 'review prompt lacks the no-REQ context')
  check(!/goal brief undefined|REQ's acceptance criteria/.test(prompts.Review || ''), 'review prompt still points to a REQ')
  check(/args "sem arquivar"/.test(prompts.Merge || '') && /move no REQ and check no box/.test(prompts.Merge || ''), 'close prompt not REQ-free')
  check(/git worktree remove "W"/.test(prompts.Merge || ''), 'close prompt should remove a worktree the conductor is not in')
  check(res.completed.length === 1 && res.completed[0].id === 'PR-12' && res.completed[0].pr === 12, `PR item not completed: ${JSON.stringify(res)}`)
  const kept = {}
  await run({ ...noReqPath, reqs: [{ ...prItem, keepWorktree: true }] }, async (prompt, o) => {
    kept[o.phase] = prompt
    if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
    if (o.phase === 'Merge') return { merged: true, mergeCommit: 'm', reqDone: false, uncheckedBoxes: [], cleanup: 'ok' }
  }, () => {}, () => {})
  check(!/git worktree remove/.test(kept.Merge || '') && /Leave the worktree folder W in place/.test(kept.Merge || ''), 'keepWorktree still removes the folder')
  const err = async (args) => { try { await run(args, async () => impl, () => {}, () => {}); return '' } catch (e) { return e.message } }
  check(/must start at review/.test(await err({ ...noReqPath, reqs: [{ ...prItem, startStage: 'implement' }] })), 'PR item at implement accepted')
  check(/missing args.requirementsPath/.test(await err({ ...noReqPath, reqs: [baseArgs.reqs[0]] })), 'REQ item without requirementsPath accepted')
  check(/each item needs id REQ-NNN and brief/.test(await err({ ...baseArgs, reqs: [{ id: 'REQ-3' }] })), 'REQ item without brief accepted')
  console.log('== PR item with no REQ:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// A REQ the owner parks in the Backlog during the run is refused: implement reads its Status on the default branch
// before changing anything, and merge reads it again before dev-flow:close. A PR with no REQ has no Status to read.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const prompts = {}
  const script = async (prompt, o) => {
    prompts[o.phase] = prompt
    if (o.phase === 'Implement') return impl
    if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
    if (o.phase === 'Merge') return merged
  }
  await run({ ...baseArgs, reqs: [baseArgs.reqs[0]] }, script, () => {}, () => {})
  const reads = /git fetch and read the \*\*Status\*\* of REQ-1 in R\/requirements\.md as it is on origin\/main[\s\S]*starts with "Backlog"/
  check(reads.test(prompts.Implement) && /Before anything else, git fetch[\s\S]*change nothing and return status "blocked"[\s\S]*move REQ-1 in-progress/.test(prompts.Implement), 'implement prompt does not refuse a Backlog REQ before moving it')
  check(reads.test(prompts.Merge) && /Before running dev-flow:close[\s\S]*do not commit, move or merge anything; return merged false/.test(prompts.Merge), 'merge prompt does not refuse a Backlog REQ')
  const stopped = await run(baseArgs, async () => ({ status: 'blocked', blocker: 'Status: Backlog since 2026-11-28', summary: 's' }), () => {}, () => {})
  check(stopped.stoppedAt.stage === 'implement' && stopped.completed.length === 0 && stopped.notStarted.join() === 'REQ-2', `parked REQ did not stop the chain: ${JSON.stringify(stopped)}`)
  const { requirementsPath, ...noReqPath } = baseArgs
  await run({ ...noReqPath, reqs: [{ id: 'PR-12', startStage: 'review', pr: 12, branch: 'fix/x', worktree: 'W' }] }, script, () => {}, () => {})
  check(!/Backlog/.test(prompts.Merge), 'PR item with no REQ got the Backlog rule')
  console.log('== Backlog REQ refused:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// Test lanes run once, at the last moment: implement and fix run only the affected tests, review runs no lane, and
// the final gate runs the full pre-merge gate once the review asks for no change.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const prompts = {}
  const calls = []
  await run({ ...baseArgs, reqs: [baseArgs.reqs[0]] }, async (prompt, o) => {
    calls.push(o.label)
    ;(prompts[o.phase] = prompts[o.phase] || []).push(prompt)
    if (o.phase === 'Implement') return impl
    if (o.phase === 'Review') return o.label.includes('#1') ? { posted: true, headSha: 'a', findings: [{ light: 'yellow', headline: 'y' }], solvesReq: 'yes', summary: '' } : { posted: true, headSha: 'b', findings: [], solvesReq: 'yes', summary: '' }
    if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok' }
    if (o.phase === 'Gate') return { ...gateOk, headSha: 'b' }
    if (o.phase === 'Merge') return merged
  }, () => {}, () => {})
  const affected = (p) => /only the tests of the code you change, selected by filter/.test(p) && /Never run a whole test lane here/.test(p)
  check(affected(prompts.Implement[0]) && /overrides any wording in the goal brief, its Work Order/.test(prompts.Implement[0]), 'implement prompt lacks the affected-tests rule')
  check(affected(prompts.Fix[0]), 'fix prompt lacks the affected-tests rule')
  check(!/run the gates this change needs/.test(prompts.Fix[0]), 'fix prompt still asks for the gates')
  check(prompts.Review.every((p) => /Run no test lane and no full suite/.test(p) && /never raise a finding because a lane was not run/.test(p)), 'review prompt lacks the no-lane rule')
  const g = (prompts.Gate || [])[0] || ''
  check(/The build\.[\s\S]*whole default \(fast\) test lane[\s\S]*Every other lane AGENTS\.md requires before a merge[\s\S]*migration tests when the diff adds a migration[\s\S]*visual pass/.test(g), 'gate prompt lacks a pre-merge check')
  check(/last review was on head b/.test(g) && /HEAD equals origin\/b/.test(g), 'gate prompt does not pin the reviewed head')
  check(/Continuous Delivery does not run here/.test(g), 'gate prompt would run the CD-only lane')
  const order = calls.map((c) => c.replace(/ · .*/, ''))
  check(order.join() === 'REQ-1 implement #1,REQ-1 review #1,REQ-1 fix #1,REQ-1 review #2,REQ-1 final gate #1,REQ-1 merge', `stage order: ${order.join()}`)
  check(/final gate passed on head b/.test(prompts.Merge[0]) && /When it is b, merge it/.test(prompts.Merge[0]), 'merge prompt does not pin the gated head')
  console.log('== lanes only at the final gate:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// dev-flow:close commits the REQ's Status and acceptance boxes before it merges: the merge stage accepts a head past the
// gated one only when that diff touches nothing but the requirements file and the REQ's breakdown, and pins the merge to
// the head it checked. A PR with no REQ gets no bookkeeping commit, so its head must still be the gated one.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const prompts = {}
  const script = async (prompt, o) => {
    prompts[o.phase] = prompt
    if (o.phase === 'Implement') return impl
    if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
    if (o.phase === 'Gate') return { ...gateOk, headSha: 'h' }
    if (o.phase === 'Merge') return merged
  }
  await run({ ...baseArgs, reqs: [{ ...baseArgs.reqs[0], breakdown: 'docs/breakdowns/REQ-1-breakdown.md' }] }, script, () => {}, () => {})
  const m = prompts.Merge || ''
  check(/git diff --name-only h <head>/.test(m), 'merge prompt does not diff the new head against the gated one')
  check(/every file it lists is the requirements file R\/requirements\.md or the REQ's breakdown docs\/breakdowns\/REQ-1-breakdown\.md/.test(m), 'merge prompt does not limit the post-gate change to the requirements file and the breakdown')
  check(/Any other file[\s\S]*do not merge, return merged false/.test(m), 'merge prompt would merge any post-gate change')
  check(/--match-head-commit <the head you checked>/.test(m), 'merge is not pinned to the checked head')
  check(!/including one dev-flow:close made/.test(m), 'merge prompt still refuses the bookkeeping commit of dev-flow:close')
  const { requirementsPath, ...noReqPath } = baseArgs
  await run({ ...noReqPath, reqs: [{ id: 'PR-12', startStage: 'review', pr: 12, branch: 'fix/x', worktree: 'W' }] }, script, () => {}, () => {})
  const p = prompts.Merge || ''
  check(/is still h/.test(p) && /--match-head-commit h/.test(p) && !/git diff --name-only/.test(p), 'PR item merge does not require the gated head')
  console.log('== merge accepts only the bookkeeping commit after the gate:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// A failed gate gets a fix and runs again; a fix of tests only is not a review round. After 3 failing runs the chain stops
// before the merge; a blocked gate stops at once; the review cap stop never reaches the gate.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const clean = { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
  const failGate = { status: 'failed', headSha: 'a', checks: [{ name: 'fast lane', result: 'failed', detail: 'T1 failed' }], failures: 'T1 failed', summary: '' }
  const loop = async (gateFor) => {
    const calls = []
    const prompts = []
    const res = await run({ ...baseArgs, reqs: [baseArgs.reqs[0]] }, async (prompt, o) => {
      calls.push(o.label.replace(/ · .*/, ''))
      prompts.push(prompt)
      if (o.phase === 'Implement') return impl
      if (o.phase === 'Review') return clean
      if (o.phase === 'Fix') return { status: 'pushed', headSha: 'f', resolutions: [{ headline: 'T1', action: 'fixed', detail: 'd' }], checks: 'T1 ok', testsOnly: true }
      if (o.phase === 'Gate') return gateFor(calls.filter((c) => c.includes('final gate')).length)
      if (o.phase === 'Merge') return merged
    }, () => {}, () => {})
    return { calls, prompts, res }
  }
  const once = await loop((n) => (n === 1 ? failGate : { ...gateOk, headSha: 'f' }))
  check(once.calls.join() === 'REQ-1 implement #1,REQ-1 review #1,REQ-1 final gate #1,REQ-1 gate fix #1,REQ-1 final gate #2,REQ-1 merge', `fail-then-pass: ${once.calls.join()}`)
  check(once.res.completed.length === 1 && once.res.completed[0].gates.length === 2 && once.res.completed[0].rounds.length === 1, `gate runs not recorded: ${JSON.stringify(once.res.completed[0])}`)
  const fixPrompt = once.prompts[once.calls.indexOf('REQ-1 gate fix #1')] || ''
  check(/T1 failed/.test(fixPrompt) && /Never run a whole test lane here/.test(fixPrompt), 'gate fix prompt lacks the failures or the affected-tests rule')
  check(/gate run 2 of at most 3/.test(once.prompts[once.calls.indexOf('REQ-1 final gate #2')] || ''), 'second gate run not told it reruns every check')
  check(/final gate passed on head f/.test(once.prompts[once.calls.indexOf('REQ-1 merge')] || ''), 'merge prompt pins the wrong head')
  const never = await loop(() => failGate)
  check(never.calls.filter((c) => c.includes('final gate')).length === 3 && !never.calls.some((c) => c.includes('merge')), `gate cap: ${never.calls.join()}`)
  check(never.res.stoppedAt && never.res.stoppedAt.stage === 'gate' && /still fails after 3 runs/.test(never.res.stoppedAt.reason), `gate cap stop: ${JSON.stringify(never.res.stoppedAt)}`)
  const blocked = await loop(() => ({ status: 'blocked', headSha: 'a', checks: [], blocker: 'database down', summary: '' }))
  check(blocked.res.stoppedAt.stage === 'gate' && blocked.res.stoppedAt.reason === 'database down' && !blocked.calls.some((c) => c.includes('fix') || c.includes('merge')), `blocked gate: ${blocked.calls.join()}`)
  const dirty = await run({ ...baseArgs, reqs: [baseArgs.reqs[0]] }, async (p, o) => {
    if (o.phase === 'Implement') return impl
    if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [{ light: 'red', headline: 'r' }], solvesReq: 'no', summary: '' }
    if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok' }
    if (o.phase === 'Gate') throw new Error('gate ran after a review that still asks for a change')
  }, () => {}, () => {})
  check(dirty.stoppedAt.stage === 'review', 'review cap stop reached the gate')
  console.log('== final gate loop:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// A gate fix that changes production code gets a closure review of that fix before the gate runs again; the review is
// outside the 3-round cap. When it asks for a change, a fix runs and then the gate; 3 gate runs still bound the loop.
// A gate fix of tests only goes straight back to the gate.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const clean = { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
  const failGate = { status: 'failed', headSha: 'a', checks: [{ name: 'fast lane', result: 'failed', detail: 'T1 failed' }], failures: 'T1 failed', summary: '' }
  const loop = async ({ gateFor, testsOnly = false, closure = () => ({ ...clean, headSha: 'f' }), reqs = [baseArgs.reqs[0]] }) => {
    const calls = []
    const prompts = []
    const res = await run({ ...baseArgs, reqs }, async (prompt, o) => {
      const label = o.label.replace(/ · .*/, '')
      calls.push(label)
      prompts.push(prompt)
      if (o.phase === 'Implement') return impl
      if (o.phase === 'Review') return label.includes('closure review') ? closure(calls) : clean
      if (o.phase === 'Fix') return { status: 'pushed', headSha: 'f', resolutions: [{ headline: 'T1', action: 'fixed', detail: 'd' }], checks: 'T1 ok', testsOnly }
      if (o.phase === 'Gate') return gateFor(calls.filter((c) => c.includes('final gate')).length)
      if (o.phase === 'Merge') return merged
    }, () => {}, () => {})
    return { calls, prompts, res, at: (l) => prompts[calls.indexOf(l)] || '' }
  }
  const failOnce = (n) => (n === 1 ? failGate : { ...gateOk, headSha: 'f' })
  const prod = await loop({ gateFor: failOnce })
  check(prod.calls.join() === 'REQ-1 implement #1,REQ-1 review #1,REQ-1 final gate #1,REQ-1 gate fix #1,REQ-1 gate fix #1 closure review,REQ-1 final gate #2,REQ-1 merge', `production gate fix: ${prod.calls.join()}`)
  const cr = prod.at('REQ-1 gate fix #1 closure review')
  check(/closure review of that gate fix only/.test(cr) && /review the diff a\.\.f, not the rest of the pull request/.test(cr) && /T1 failed/.test(cr), 'closure review prompt not scoped to the gate fix diff')
  check(/Run no test lane and no full suite/.test(cr) && !/This is the last review round allowed/.test(cr), 'closure review prompt lanes or last-round note wrong')
  check(/testsOnly to true only when every file the fix changed/.test(prod.at('REQ-1 gate fix #1')), 'gate fix prompt does not ask whether it changed only tests')
  const done = prod.res.completed[0] || {}
  check(done.rounds && done.rounds.length === 1 && done.gates[0].review && done.gates[0].review.counts.red === 0 && done.gates[0].testsOnly === false, `closure review not recorded apart from rounds: ${JSON.stringify(done)}`)
  const tests = await loop({ gateFor: failOnce, testsOnly: true })
  check(tests.calls.join() === 'REQ-1 implement #1,REQ-1 review #1,REQ-1 final gate #1,REQ-1 gate fix #1,REQ-1 final gate #2,REQ-1 merge', `tests-only gate fix: ${tests.calls.join()}`)
  const dirty = await loop({ gateFor: failOnce, closure: () => ({ posted: true, headSha: 'f', findings: [{ light: 'yellow', headline: 'fix hides the bug' }], solvesReq: 'yes', summary: '' }) })
  check(dirty.calls.join() === 'REQ-1 implement #1,REQ-1 review #1,REQ-1 final gate #1,REQ-1 gate fix #1,REQ-1 gate fix #1 closure review,REQ-1 gate fix #1 closure fix,REQ-1 final gate #2,REQ-1 merge', `closure review asks a change: ${dirty.calls.join()}`)
  check(/The closure review of gate fix #1 of pull request #7/.test(dirty.at('REQ-1 gate fix #1 closure fix')) && /fix hides the bug/.test(dirty.at('REQ-1 gate fix #1 closure fix')), 'closure fix prompt lacks the closure findings')
  const capped = await loop({ gateFor: () => failGate, closure: () => ({ posted: true, headSha: 'f', findings: [{ light: 'red', headline: 'r' }], solvesReq: 'no', summary: '' }) })
  check(capped.calls.filter((c) => c.includes('final gate')).length === 3 && capped.calls.filter((c) => c.includes('closure review')).length === 2 && !capped.calls.some((c) => c.includes('merge')), `gate cap with closure reviews: ${capped.calls.join()}`)
  check(capped.res.stoppedAt && capped.res.stoppedAt.stage === 'gate' && /still fails after 3 runs/.test(capped.res.stoppedAt.reason), `gate cap stop: ${JSON.stringify(capped.res.stoppedAt)}`)
  const resumed = { id: 'REQ-1', title: 't1', brief: 'b1', startStage: 'review', pr: 9, prUrl: 'u9', branch: 'feat/x', worktree: 'W', priorRounds: 2 }
  const atCap = await loop({ gateFor: failOnce, reqs: [resumed] })
  check(atCap.calls.join() === 'REQ-1 review #3,REQ-1 final gate #1,REQ-1 gate fix #1,REQ-1 gate fix #1 closure review,REQ-1 final gate #2,REQ-1 merge' && atCap.res.completed.length === 1, `closure review counted toward the cap: ${atCap.calls.join()}`)
  const unposted = await loop({ gateFor: failOnce, closure: () => ({ posted: false, headSha: 'f', findings: [], solvesReq: 'unknown', summary: 'gh 403' }) })
  check(unposted.res.stoppedAt && unposted.res.stoppedAt.stage === 'gate fix review' && !unposted.calls.includes('REQ-1 final gate #2'), `unposted closure review: ${JSON.stringify(unposted.res.stoppedAt)}`)
  console.log('== closure review of a production gate fix:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// A run stopped at the gate, or a pull request whose review loop already ended clean, resumes at the gate: no review
// round is spent, even when the pull request already had 3 rounds.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const atGate = { id: 'REQ-1', title: 't1', brief: 'b1', startStage: 'gate', pr: 9, prUrl: 'u9', branch: 'feat/x', worktree: 'W', priorRounds: 3 }
  const go = async (args) => {
    const calls = []
    const prompts = {}
    let res
    try {
      res = await run(args, async (prompt, o) => {
        calls.push(o.label.replace(/ · .*/, ''))
        prompts[o.phase] = prompt
        if (o.phase === 'Implement') return impl
        if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
        if (o.phase === 'Gate') return { ...gateOk, headSha: 'h' }
        if (o.phase === 'Merge') return merged
      }, () => {}, () => {})
    } catch (e) { res = { error: e.message } }
    return { calls, prompts, res }
  }
  const req = await go({ ...baseArgs, reqs: [atGate] })
  check(req.calls.join() === 'REQ-1 final gate #1,REQ-1 merge', `REQ at gate: ${req.calls.join()} ${JSON.stringify(req.res)}`)
  check(/resumes at the gate/.test(req.prompts.Gate || '') && !/last review was on head ;/.test(req.prompts.Gate || '') && /HEAD equals origin\/feat\/x/.test(req.prompts.Gate || ''), 'gate prompt of a resumed gate run is wrong')
  check(req.res.completed && req.res.completed[0].rounds.length === 0 && req.res.completed[0].pr === 9 && /final gate passed on head h/.test(req.prompts.Merge || ''), `REQ at gate not merged as gated: ${JSON.stringify(req.res)}`)
  const pr = await go({ ...baseArgs, reqs: [{ ...atGate, id: 'PR-9', brief: undefined }] })
  check(pr.calls.join() === 'PR-9 final gate #1,PR-9 merge', `PR item at gate: ${pr.calls.join()} ${JSON.stringify(pr.res)}`)
  check(/lacks pr, branch or worktree/.test((await go({ ...baseArgs, reqs: [{ ...atGate, worktree: undefined }] })).res.error || ''), 'gate start without worktree accepted')
  check(/unknown startStage/.test((await go({ ...baseArgs, reqs: [{ ...atGate, startStage: 'merge' }] })).res.error || ''), 'unknown startStage accepted')
  console.log('== resume at the gate:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// With merge false, each item ends at a passed gate and its pull request stays open for human approval; the next item
// still runs. With baseBranch, Status is read and REQ branches are cut from that branch, PRs still target the default
// branch, and every stage that names the brief says where to read it.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const go = async (args) => {
    const calls = []
    const prompts = {}
    const res = await run(args, async (prompt, o) => {
      calls.push(o.label.replace(/ · .*/, ''))
      ;(prompts[o.phase] = prompts[o.phase] || []).push(prompt)
      if (o.phase === 'Implement') return impl
      if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
      if (o.phase === 'Gate') return { ...gateOk, headSha: 'h' }
      if (o.phase === 'Merge') return merged
    }, () => {}, () => {})
    return { calls, prompts, res }
  }
  const noMerge = await go({ ...baseArgs, merge: false, baseBranch: 'docs/req-docs' })
  check(!noMerge.calls.some((c) => / merge$/.test(c)), `merge ran with merge false: ${noMerge.calls.join()}`)
  check(noMerge.calls.join() === 'REQ-1 implement #1,REQ-1 review #1,REQ-1 final gate #1,REQ-2 implement #1,REQ-2 review #1,REQ-2 final gate #1', `stage order: ${noMerge.calls.join()}`)
  check(noMerge.res.completed.length === 0 && noMerge.res.awaitingApproval.map((x) => `${x.id}:${x.pr}:${x.gatedSha}`).join() === 'REQ-1:7:h,REQ-2:7:h' && noMerge.res.stoppedAt === null, `result: ${JSON.stringify(noMerge.res)}`)
  const impl1 = noMerge.prompts.Implement[0]
  check(/cut from origin\/docs\/req-docs after a git fetch, even when the brief says main/.test(impl1) && /Open the pull request against main/.test(impl1) && /carries the commits of docs\/req-docs that main lacks/.test(impl1), 'implement prompt does not cut from the base branch or target main')
  check(/as it is on origin\/docs\/req-docs/.test(impl1) && /git show origin\/docs\/req-docs:<relative path>/.test(impl1), 'implement prompt reads Status or brief off the base branch')
  check(/git show origin\/docs\/req-docs:<relative path>/.test(noMerge.prompts.Review[0]), 'review prompt does not say where the brief is')
  check(/Open the pull request against main as a draft \(gh pr create --draft\)/.test(impl1) && /keep it a draft/.test(impl1), 'implement prompt does not open a draft pull request')
  check(/mark the pull request ready for review as your last step \(gh pr ready 7\)/.test(noMerge.prompts.Gate[0]), 'merge false gate does not mark the pull request ready')
  check(/also happens on origin\/docs\/req-docs/.test(noMerge.prompts.Gate[0]), 'gate compares failures with the wrong branch')
  const stopped = await run({ ...baseArgs, merge: false }, async (p, o) => (o.phase === 'Implement' ? { status: 'blocked', blocker: 'x', summary: 's' } : undefined), () => {}, () => {})
  check(Array.isArray(stopped.awaitingApproval) && stopped.stoppedAt.stage === 'implement', `stop result lacks awaitingApproval: ${JSON.stringify(stopped)}`)
  const plain = await go({ ...baseArgs, reqs: [baseArgs.reqs[0]] })
  check(plain.calls.join() === 'REQ-1 implement #1,REQ-1 review #1,REQ-1 final gate #1,REQ-1 merge' && plain.res.completed.length === 1, `default run changed: ${plain.calls.join()}`)
  check(/cut from origin\/main after a git fetch\. /.test(plain.prompts.Implement[0]) && !/git show origin\/main:<relative path>/.test(plain.prompts.Implement[0] + plain.prompts.Review[0] + plain.prompts.Merge[0]), 'default run got the base-branch wording')
  check(!/gh pr ready/.test(plain.prompts.Gate[0]) && /dev-flow:close marks it ready \(gh pr ready 7\) right before the merge/.test(plain.prompts.Merge[0]), 'a merging run marks the pull request ready at the wrong stage')
  console.log('== merge false and baseBranch:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// Stage engines: each stage runs on its default Claude tier, on another tier, or through the OpenCode CLI with a given
// model, wrapped by a sonnet/low agent that starts OpenCode, waits for it, checks its claims and returns the same schema.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const go = async (stages, script) => {
    const calls = []
    let res
    try {
      res = await run({ ...baseArgs, reqs: [baseArgs.reqs[0]], stages }, async (prompt, o) => {
        calls.push({ label: o.label, model: o.model, effort: o.effort, phase: o.phase, prompt })
        return script ? script(o, prompt) : undefined
      }, () => {}, () => {})
    } catch (e) { res = { error: e.message } }
    return { calls, res, at: (phase) => calls.find((c) => c.phase === phase) || {} }
  }
  const happy = (o) => {
    if (o.phase === 'Implement') return impl
    if (o.phase === 'Review') return { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
    if (o.phase === 'Merge') return merged
  }
  const dflt = await go(undefined, happy)
  check(dflt.calls.map((c) => `${c.phase}:${c.model}/${c.effort}`).join() === 'Implement:sonnet/high,Review:opus/high,Gate:sonnet/medium,Merge:sonnet/medium', `default tiers: ${dflt.calls.map((c) => c.label).join()}`)
  const oc = await go({ implement: 'opencode/qwen-4-max', review: 'sonnet/high', merge: 'haiku/low' }, happy)
  const im = oc.at('Implement')
  check(im.model === 'sonnet' && im.effort === 'low' && im.label === 'REQ-1 implement #1 · opencode opencode/qwen-4-max via sonnet/low', `opencode implement agent: ${im.label} ${im.model}/${im.effort}`)
  check(/opencode --version/.test(im.prompt) && /npm install -g @opencode\/cli/.test(im.prompt) && /opencode auth login for the provider of opencode\/qwen-4-max/.test(im.prompt), 'wrapper does not check OpenCode or say how to install it')
  check(/opencode run --model "opencode\/qwen-4-max"/.test(im.prompt) && /timeout 240m/.test(im.prompt) && /run_in_background/.test(im.prompt), 'wrapper does not start OpenCode with the model in the background')
  check(/opencode run --model "opencode\/qwen-4-max" --auto --archived/.test(im.prompt) && /opencode models: when it does not list opencode\/qwen-4-max as a whole line/.test(im.prompt), 'wrapper does not auto-approve or check the model is listed')
  check(/do not do the stage's work yourself/.test(im.prompt) && /status "blocked" with the reason in blocker/.test(im.prompt), 'wrapper lacks the thin-wrapper rule or the implement fail shape')
  check(/-----\n[\s\S]*Execute the goal brief b1 of REQ-1[\s\S]*-----$/.test(im.prompt) && /From R, start OpenCode/.test(im.prompt), 'wrapper does not hand OpenCode the implement instructions or runs from the wrong folder')
  check(/every validator of the brief that is a local, fast command/.test(im.prompt) && /turns "done" into "incomplete"/.test(im.prompt), 'wrapper does not verify Done When')
  const rv = oc.at('Review')
  check(rv.model === 'sonnet' && rv.effort === 'high' && /· sonnet\/high$/.test(rv.label) && /Skill tool, skill "dev-flow:pr-review"/.test(rv.prompt), `review tier override: ${rv.label}`)
  check(oc.at('Merge').model === 'haiku' && oc.at('Merge').effort === 'low', 'merge tier override ignored')
  check(oc.res.completed && oc.res.completed.length === 1, `opencode run did not complete: ${JSON.stringify(oc.res)}`)
  const ocReview = await go({ review: 'opencode/qwen-4-max', merge: 'openai/gpt-6.1-sol#high' }, happy)
  const r2 = ocReview.at('Review').prompt || ''
  check(/read D\/skills\/pr-review\/SKILL\.md and do what it says/.test(r2) && !/Skill tool, skill "dev-flow:pr-review"/.test(r2), 'OpenCode review is told to use the Skill tool')
  check(/posted false, findings \[\], solvesReq "unknown"/.test(r2) && /pulls\/7\/reviews lists a review on commit headSha/.test(r2), 'OpenCode review lacks its fail shape or its check')
  const m2 = ocReview.at('Merge').prompt || ''
  check(/opencode run --model "openai\/gpt-6\.1-sol#high"/.test(m2) && /does not list openai\/gpt-6\.1-sol as a whole line/.test(m2) && /Follow the skill dev-flow:close with the arguments "REQ-1 sem arquivar"/.test(m2) && /merged false, reqDone false/.test(m2), 'OpenCode merge prompt wrong')
  const missing = await go({ implement: 'opencode/qwen-4-max' }, (o) => (o.phase === 'Implement' ? { status: 'blocked', blocker: 'OpenCode is not installed or does not start on this machine (opencode: command not found). To install it: npm install -g @opencode/cli', summary: 's' } : undefined))
  check(missing.res.stoppedAt && missing.res.stoppedAt.stage === 'implement' && /OpenCode is not installed/.test(missing.res.stoppedAt.reason) && missing.calls.length === 1, `missing OpenCode did not stop at implement: ${JSON.stringify(missing.res)}`)
  check(/needs the model/.test((await go({ implement: 'opencode' })).res.error || ''), 'opencode without a model accepted')
  check(/unknown stage foo/.test((await go({ foo: 'opus' })).res.error || ''), 'unknown stage accepted')
  check(/neither a Claude tier/.test((await go({ review: 'qwen' })).res.error || ''), 'a bare model name accepted')
  console.log('== stage engines (Claude tier or OpenCode model):', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// Code in another repository: implement, review, fix, gate and merge act on targetRepo and its base branch; the REQ's
// docs pull request closes in this repository after the code merges; a cutover pull request is never merged.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const tr = { targetRepo: 'O', targetRepoName: 'G/oc', targetDefaultBranch: 'main' }
  const r286 = { id: 'REQ-286', title: 'engine', brief: 'b286', ...tr, targetBase: 'feat/camoufox-engine' }
  const r293 = { id: 'REQ-293', title: 'baseline', brief: 'b293', ...tr, targetBase: 'main' }
  const implX = { status: 'done', pr: 7, branch: 'feat/req-286-x', worktree: 'O/.claude/worktrees/req-286', docsPr: 31, docsBranch: 'feat/req-286-x', docsWorktree: 'R/.claude/worktrees/req-286', summary: 's' }
  const go = async (reqs, script, extra = {}) => {
    const calls = []
    const prompts = {}
    let res
    try {
      res = await run({ ...baseArgs, reqs, ...extra }, async (prompt, o) => {
        calls.push(o.label.replace(/ · .*/, ''))
        ;(prompts[o.label.replace(/ · .*/, '')] = prompt)
        return script(o, prompt)
      }, () => {}, () => {})
    } catch (e) { res = { error: e.message } }
    return { calls, prompts, res }
  }
  const script = (o) => {
    if (o.phase === 'Implement') return implX
    if (o.phase === 'Review') return o.label.includes('#1') ? { posted: true, headSha: 'a', findings: [{ light: 'yellow', headline: 'y' }], solvesReq: 'yes', summary: '' } : { posted: true, headSha: 'b', findings: [], solvesReq: 'yes', summary: '' }
    if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok' }
    if (o.phase === 'Gate') return { ...gateOk, headSha: 'g' }
    if (o.phase === 'Merge') return { ...merged, docsMergeCommit: 'dm' }
  }
  const x = await go([r286, { ...r293, startStage: 'implement' }], script)
  const im = x.prompts['REQ-286 implement #1'] || ''
  check(/another repository: O \(GitHub G\/oc\)/.test(im) && /worktree under O\/\.claude\/worktrees\/, on the code branch/.test(im) && /cut from origin\/feat\/camoufox-engine after a git fetch/.test(im), 'implement prompt does not work in the target repository from its base')
  check(/Open the code pull request in G\/oc with base feat\/camoufox-engine, never main/.test(im) && /never merged, and never the one you return/.test(im), 'implement prompt does not target the base branch or guard the cutover')
  check(/its own worktree under R\/\.claude\/worktrees\/, cut from origin\/main, and open its pull request against main/.test(im) && /from inside that R worktree: node "D\/board\/cli\.mjs" move REQ-286 in-progress/.test(im), 'implement prompt does not keep the docs branch and the board move in this repository')
  check(!/Open the pull request against main/.test(im), 'cross implement prompt still opens its PR against the default branch')
  const rv = x.prompts['REQ-286 review #1'] || ''
  check(/pull request #7 of G\/oc \(local clone O\)/.test(rv) && /args "https:\/\/github\.com\/G\/oc\/pull\/7"/.test(rv) && /--repo G\/oc/.test(rv) && /worktree O\/\.claude\/worktrees\/req-286/.test(rv), 'review prompt does not point to the target repository')
  check(!/belongs to this repository/.test(rv), 'review prompt says the PR belongs to this repository')
  check(/gh api repos\/G\/oc\/pulls\/7\/comments/.test(x.prompts['REQ-286 fix #1'] || ''), 'fix prompt reads comments from the wrong repository')
  const gt = x.prompts['REQ-286 final gate #1'] || ''
  check(/pull request #7 of G\/oc/.test(gt) && /AGENTS\.md of O defines/.test(gt) && /npm test/.test(gt) && /git diff origin\/feat\/camoufox-engine\.\.\.HEAD/.test(gt) && /validator of the goal brief b286 that is a local command/.test(gt) && /needs the real runtime[\s\S]*does not run here/.test(gt), 'gate prompt does not run the target repository gate')
  check(/also happens on origin\/feat\/camoufox-engine/.test(gt) && !/git diff origin\/main\.\.\.HEAD/.test(gt), 'gate prompt compares with the wrong branch')
  const mg = x.prompts['REQ-286 merge'] || ''
  check(/gh pr view 7 -R G\/oc --json headRefName,baseRefName,headRefOid,state must show head feat\/req-286-x, base feat\/camoufox-engine, head commit g/.test(mg) && /gh pr merge 7 -R G\/oc <method> --match-head-commit g/.test(mg), 'merge prompt does not pin repository, base and head')
  check(/then gh pr ready 7 -R G\/oc when it is a draft, then gh pr merge 7 -R G\/oc/.test(mg) && /never main, as a draft \(gh pr create --draft\)/.test(im) && /pull request against main as a draft/.test(im), 'code in another repository: pull requests not opened as drafts or not marked ready before the merge')
  check(/never one whose head is feat\/camoufox-engine/.test(mg) && /cutover the owner merges/.test(mg), 'merge prompt does not refuse the cutover PR')
  check(/skill "dev-flow:close", args "REQ-286 sem arquivar"\), with its commands inside the docs worktree R\/\.claude\/worktrees\/req-286/.test(mg) && /pull request #31 into main/.test(mg), 'merge prompt does not close the REQ from the docs worktree')
  check(/git worktree remove "O\/\.claude\/worktrees\/req-286"/.test(mg) && !/git pull --ff-only when that checkout is on main/.test(mg), 'merge prompt cleans up the wrong checkout')
  const m293 = x.prompts['REQ-293 merge'] || ''
  check(/base main/.test(m293) && /never one whose head is feat\/camoufox-engine/.test(m293) && /git pull --ff-only when that checkout is on main/.test(m293), 'REQ-293 merge into main lacks the cutover guard or the pull')
  check(x.res.completed && x.res.completed.map((c) => `${c.id}:${c.repo}:${c.base}:${c.docsPr}:${c.docsMergeCommit}`).join() === 'REQ-286:G/oc:feat/camoufox-engine:31:dm,REQ-293:G/oc:main:31:dm', `completed: ${JSON.stringify(x.res.completed)}`)
  const cut = await go([r286, r293], (o) => (o.phase === 'Implement' ? { ...implX, branch: 'feat/camoufox-engine', pr: 40 } : script(o)))
  check(cut.res.stoppedAt && /long-lived base branch/.test(cut.res.stoppedAt.reason) && !cut.calls.some((c) => / review| merge/.test(c)), `cutover PR not refused: ${JSON.stringify(cut.res)}`)
  const docsStop = await go([r286, r293], (o) => (o.phase === 'Merge' ? { merged: true, mergeCommit: 'm', reqDone: false, uncheckedBoxes: [], cleanup: '', stopReason: 'docs PR conflict' } : script(o)))
  check(docsStop.res.stoppedAt && docsStop.res.stoppedAt.stage === 'merge (docs)' && docsStop.res.completed.length === 1 && docsStop.res.notStarted.join() === 'REQ-293', `docs stop: ${JSON.stringify(docsStop.res)}`)
  const resumed = await go([{ ...r286, startStage: 'review', pr: 7, branch: 'feat/req-286-x', worktree: 'W', docsPr: 31, docsWorktree: 'DW' }], script)
  check(/inside the docs worktree DW/.test(resumed.prompts['REQ-286 merge'] || ''), 'resumed cross item lost its docs worktree')
  check(/lacks targetRepoName, targetBase or targetDefaultBranch/.test((await go([{ ...r286, targetBase: undefined }], script)).res.error || ''), 'target repo without base accepted')
  check(/runs only in R/.test((await go([{ id: 'PR-5', startStage: 'review', pr: 5, branch: 'b', worktree: 'W', ...tr, targetBase: 'main' }], script)).res.error || ''), 'PR item with target repo accepted')
  const oc = await go([r286], script, { stages: { implement: 'opencode/qwen-4-max' } })
  check(/From O, start OpenCode/.test(oc.prompts['REQ-286 implement #1'] || '') && /-R G\/oc --json state,headRefName,baseRefName shows it OPEN with head <branch> and base feat\/camoufox-engine/.test(oc.prompts['REQ-286 implement #1'] || ''), 'OpenCode implement of a cross item runs from the wrong folder or checks the wrong base')
  console.log('== code in another repository, non-default base:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// Review effort: the discovery round (1) runs at the review tier's high effort, every later review at medium; an
// explicit effort in the stage spec holds for every round.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const go = async (args, firstRound) => {
    const calls = []
    await run(args, async (prompt, o) => {
      calls.push({ label: o.label, model: o.model, effort: o.effort, phase: o.phase })
      if (o.phase === 'Implement') return impl
      if (o.phase === 'Review') return calls.filter((c) => c.phase === 'Review').length < 3 ? { posted: true, headSha: 'a', findings: [{ light: 'yellow', headline: 'y' }], solvesReq: 'yes', summary: '' } : { posted: true, headSha: 'b', findings: [], solvesReq: 'yes', summary: '' }
      if (o.phase === 'Fix') return { status: 'pushed', headSha: 'b', resolutions: [], checks: 'ok' }
      if (o.phase === 'Merge') return merged
    }, () => {}, () => {})
    return calls.filter((c) => c.phase === 'Review').map((c) => `${c.model}/${c.effort}`).join()
  }
  const one = { ...baseArgs, reqs: [baseArgs.reqs[0]] }
  check((await go(one)) === 'opus/high,opus/medium,opus/medium', 'default review efforts are not high then medium')
  check((await go({ ...one, stages: { review: 'sonnet' } })) === 'sonnet/high,sonnet/medium,sonnet/medium', 'a tier without effort does not follow high then medium')
  check((await go({ ...one, stages: { review: 'opus/xhigh' } })) === 'opus/xhigh,opus/xhigh,opus/xhigh', 'an explicit review effort is not kept for every round')
  const resumed = await go({ ...one, reqs: [{ ...baseArgs.reqs[0], startStage: 'review', pr: 9, branch: 'feat/x', worktree: 'W', priorRounds: 1 }] })
  check(resumed === 'opus/medium,opus/medium', `a PR with a round already posted reviews round 2 at high: ${resumed}`)
  console.log('== review effort per round:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
// A merge that finds the pull request conflicting with its moved base branch gets a conflict fix, a quick review of the
// resolution (medium effort, outside the round cap), the gate again and a new merge try; at most 3 conflict fixes.
{
  const fails = []
  const check = (cond, msg) => { if (!cond) fails.push(msg) }
  const conflict = { merged: false, conflict: true, reqDone: false, uncheckedBoxes: [], cleanup: '', stopReason: 'mergeable CONFLICTING' }
  const go = async (args, merges, quick) => {
    const calls = []
    const prompts = {}
    let m = 0
    const res = await run(args, async (prompt, o) => {
      calls.push(`${o.label}`)
      prompts[o.label.split(' · ')[0]] = prompt
      if (o.phase === 'Implement') return impl
      if (o.phase === 'Review') return o.label.includes('quick review') && quick ? quick : { posted: true, headSha: 'a', findings: [], solvesReq: 'yes', summary: '' }
      if (o.phase === 'Fix') return o.label.includes('conflict fix') && !o.label.includes('review fix') ? { status: 'pushed', headSha: 'c', baseSha: 'm2', files: ['src/agenda.txt'], resolutions: [], checks: 'ok' } : { status: 'pushed', headSha: 'd', resolutions: [], checks: 'ok' }
      if (o.phase === 'Merge') return merges[m++] || merged
    }, () => {}, () => {})
    return { calls, prompts, res }
  }
  const one = { ...baseArgs, reqs: [baseArgs.reqs[0]] }
  const x = await go(one, [conflict, merged])
  const seq = x.calls.map((c) => c.split(' · ')[0]).join(' | ')
  check(seq === 'REQ-1 implement #1 | REQ-1 review #1 | REQ-1 final gate #1 | REQ-1 merge | REQ-1 conflict fix #1 | REQ-1 conflict fix #1 quick review | REQ-1 final gate #2 | REQ-1 merge', `conflict sequence: ${seq}`)
  check(x.calls.some((c) => /conflict fix #1 quick review · opus\/medium$/.test(c)), 'quick review does not run at opus/medium')
  check(x.res.completed && x.res.completed[0].conflicts && x.res.completed[0].conflicts[0].files.join() === 'src/agenda.txt', `conflicts not reported: ${JSON.stringify(x.res)}`)
  check(/git merge origin\/main/.test(x.prompts['REQ-1 conflict fix #1'] || '') && /Never rebase and never force a push/.test(x.prompts['REQ-1 conflict fix #1'] || ''), 'conflict fix prompt does not merge the base without force')
  check(/git show --remerge-diff c/.test(x.prompts['REQ-1 conflict fix #1 quick review'] || ''), 'quick review does not read the resolution')
  check(/conflict fix #1 merged the base into the branch at c/.test(x.prompts['REQ-1 final gate #2'] || ''), 'gate after a conflict fix does not say why it runs again')
  check(/mergeable,mergeStateStatus[\s\S]*conflict true/.test(x.prompts['REQ-1 merge'] || ''), 'merge prompt does not report a conflict instead of merging')
  const fixed = await go(one, [conflict, merged], { posted: true, headSha: 'c', findings: [{ light: 'red', headline: 'dropped a test of the base' }], solvesReq: 'yes', summary: '' })
  check(fixed.calls.some((c) => c.startsWith('REQ-1 conflict fix #1 review fix')) && fixed.res.completed && fixed.res.completed.length === 1, `quick review finding not fixed: ${fixed.calls.join(' | ')}`)
  const capped = await go(one, [conflict, conflict, conflict, conflict])
  check(capped.res.stoppedAt && capped.res.stoppedAt.stage === 'merge' && /still conflicts with main after 3 conflict fixes/.test(capped.res.stoppedAt.reason), `conflict cap: ${JSON.stringify(capped.res.stoppedAt)}`)
  const plain = await go(one, [{ merged: false, reqDone: false, uncheckedBoxes: [], cleanup: '', stopReason: 'check failed' }])
  check(plain.res.stoppedAt && plain.res.stoppedAt.reason === 'check failed' && !plain.calls.some((c) => c.includes('conflict')), 'a non-conflict merge stop starts a conflict fix')
  const noMerge = await go({ ...one, merge: false }, [conflict])
  check(!noMerge.calls.some((c) => / merge$| merge ·|conflict/.test(c)) && noMerge.res.awaitingApproval.length === 1, 'merge false runs a merge or a conflict fix')
  console.log('== conflict with the base branch:', fails.length ? `WRONG: ${fails.join('; ')}` : 'ok')
  if (fails.length) process.exitCode = 1
}
