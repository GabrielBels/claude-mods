export const meta = {
  name: 'dev-flow-autopilot',
  description:
    'Run approved REQs one after another: implement the goal brief to a PR, review it with dev-flow:pr-review in a fresh agent, fix, repeat until no finding asks for a change, run the full pre-merge test gate once on the frozen diff, merge, then start the next REQ. Implement and fix run only the build and the tests of the code they change; review runs no lane. A gate fix that changes production code gets a closure review of that fix before the gate runs again. An open PR with no REQ (PR-N) starts at review and goes through the same loop, gate and merge; a PR whose review loop already ended clean starts at the gate. With merge false the run ends each item at a passed gate and leaves its PR open for human approval; with baseBranch the briefs and REQ Status are read from that branch and REQ branches are cut from it. A REQ whose code lives in another repository (targetRepo) is implemented, reviewed, gated and merged there, against its own base branch (targetBase); its docs PR in this repository is closed with dev-flow:close after the code PR merges. A pull request that conflicts with its base branch at merge time (another REQ of the run merged first) gets a conflict fix that merges the base in, a quick review of the resolution and the gate again. Any stage can run on another Claude tier or through the OpenCode CLI with a given model (stages)',
  whenToUse:
    'Started by the dev-flow:autopilot skill, which checks the REQs and builds args {repoRoot, defaultBranch, baseBranch, merge, devFlowRoot, requirementsPath, maxImplementAttempts, maxReviewRounds, stages, opencodeTimeoutMinutes, reqs: [{id, title, brief, breakdown, startStage, pr, branch, worktree, keepWorktree, priorRounds, targetRepo, targetRepoName, targetBase, targetDefaultBranch, docsBranch, docsPr, docsWorktree}]}; maxReviewRounds is capped at 3 and priorRounds counts the review rounds already posted on an open PR; startStage is implement, review, or gate for an open PR whose review loop already ended with no finding asking for a change; id is REQ-NNN, or PR-N for an open pull request with no REQ, which has no brief and starts at review or gate; baseBranch (default: defaultBranch) is the pushed branch that holds the briefs and the requirements file; merge (default true) false skips the merge stage; stages maps implement, review, fix, gate or merge to a Claude tier ("opus", "sonnet/high") or an OpenCode model id ("opencode-go/qwen4-max#xhigh", "openai/gpt-6.1-sol#high"); targetRepo (absolute path), targetRepoName (owner/name), targetBase (the PR base) and targetDefaultBranch describe the repository of the REQ code when it is not repoRoot.',
  phases: [
    { title: 'Implement', detail: 'sonnet/high by default: the goal brief from Phase 0 to an open PR, with the build and the affected tests only; a fresh agent resumes an incomplete run' },
    { title: 'Review', detail: 'opus/high by default for round 1, opus/medium for every later review: dev-flow:pr-review in a fresh agent, no test lane; discovery first, closure-only after; a closure review of a gate fix that changes production code, outside the round cap' },
    { title: 'Fix', detail: 'sonnet/medium by default: fix or decline each review finding, or fix a failed final gate, with the build and the affected tests only, push' },
    { title: 'Gate', detail: 'sonnet/medium by default: once the review asks for no change, the full pre-merge gate on the frozen head; a failure goes to a fix (reviewed when it changes production code) and the gate runs again, at most 3 runs' },
    { title: 'Merge', detail: 'sonnet/medium by default: merge the head the gate passed into its base branch, close the REQ, remove the worktrees; a conflict with the base goes to a conflict fix, a quick review and the gate again; skipped when merge is false' },
  ],
}

// ---- args -------------------------------------------------------------------
const a = args || {}
for (const k of ['repoRoot', 'defaultBranch', 'devFlowRoot']) {
  if (typeof a[k] !== 'string' || !a[k]) throw new Error(`autopilot: missing args.${k}`)
}
if (!Array.isArray(a.reqs) || !a.reqs.length) throw new Error('autopilot: args.reqs must list the REQs in run order')
// A PR-N item is an open pull request with no REQ: no brief to implement, so it only runs review, fix, the final gate and merge.
const prOnly = (r) => /^PR-\d+$/.test(r.id || '')
// An item that starts at the gate is an open pull request whose review loop already ended with no finding asking for a
// change (a run stopped at the gate): it skips the review loop and spends no review round.
const STAGES = ['implement', 'review', 'gate']
for (const r of a.reqs) {
  if (!prOnly(r) && !(/^REQ-\d+$/.test(r.id || '') && r.brief)) {
    throw new Error(`autopilot: each item needs id REQ-NNN and brief, or id PR-N (${JSON.stringify(r)})`)
  }
  if (r.startStage && !STAGES.includes(r.startStage)) throw new Error(`autopilot: ${r.id} has unknown startStage ${r.startStage}`)
  if (prOnly(r) && r.startStage !== 'review' && r.startStage !== 'gate') {
    throw new Error(`autopilot: ${r.id} has no goal brief to implement, so it must start at review or gate`)
  }
  if ((r.startStage === 'review' || r.startStage === 'gate') && !(r.pr && r.branch && r.worktree)) {
    throw new Error(`autopilot: ${r.id} starts at ${r.startStage} but lacks pr, branch or worktree`)
  }
  if (r.targetRepo && !['targetRepoName', 'targetBase', 'targetDefaultBranch'].every((k) => typeof r[k] === 'string' && r[k])) {
    throw new Error(`autopilot: ${r.id} has targetRepo but lacks targetRepoName, targetBase or targetDefaultBranch`)
  }
  if (r.targetRepo && prOnly(r)) throw new Error(`autopilot: ${r.id} is a pull request with no REQ; it runs only in ${a.repoRoot}`)
  if (r.targetRepo && r.branch && r.branch === r.targetBase) throw new Error(`autopilot: ${r.id} branch ${r.branch} is its own base branch`)
}

// ---- engines ----------------------------------------------------------------
// Each stage runs as an in-process Claude agent (its default tier, or the tier stages[stage] names) or through the
// OpenCode CLI with the model stages[stage] names, wrapped by a thin Claude agent that starts OpenCode, waits for it and
// checks what it reports.
const DEFAULT_TIERS = {
  implement: { model: 'sonnet', effort: 'high' },
  // The discovery review (round 1) runs at high effort; every later review (closure rounds, the review of a gate fix or
  // of a conflict resolution) checks a narrower diff and runs at medium, unless the stage spec names an effort.
  review: { model: 'opus', effort: 'high', laterEffort: 'medium' },
  fix: { model: 'sonnet', effort: 'medium' },
  gate: { model: 'sonnet', effort: 'medium' },
  merge: { model: 'sonnet', effort: 'medium' },
}
// The wrapper only starts a process, waits, runs read-only checks and relays a JSON result; the stages after it verify
// the work again (review, gate, the merge's head check), so the low tier is enough. Sonnet rather than haiku because
// a wrapper that loses track of a run of several hours stops the whole chain.
const WRAPPER = { model: 'sonnet', effort: 'low' }
const CLAUDE_SPEC = /^(?:claude\/)?(opus|sonnet|haiku|fable)(?:\/(low|medium|high|xhigh|max))?$/
function parseEngine(stage, spec) {
  const d = DEFAULT_TIERS[stage]
  if (spec === undefined || spec === null || spec === '') return { engine: 'claude', model: d.model, effort: d.effort, laterEffort: d.laterEffort }
  if (typeof spec !== 'string') throw new Error(`autopilot: stages.${stage} must be a string`)
  const c = spec.trim().match(CLAUDE_SPEC)
  if (c) return c[2] ? { engine: 'claude', model: c[1], effort: c[2] } : { engine: 'claude', model: c[1], effort: d.effort, laterEffort: d.laterEffort }
  if (!/^[^\s/]+\/\S+$/.test(spec.trim())) {
    throw new Error(`autopilot: stages.${stage} "${spec}" is neither a Claude tier (opus, sonnet/high) nor an OpenCode model id <provider>/<model>; OpenCode needs the model to run`)
  }
  return { engine: 'opencode', model: spec.trim() }
}
const stagesArg = a.stages || {}
for (const k of Object.keys(stagesArg)) {
  if (!DEFAULT_TIERS[k]) throw new Error(`autopilot: unknown stage ${k} in args.stages (implement, review, fix, gate, merge)`)
}
const ENGINES = Object.fromEntries(Object.keys(DEFAULT_TIERS).map((k) => [k, parseEngine(k, stagesArg[k])]))
const OPENCODE_MINUTES = a.opencodeTimeoutMinutes || 240
// The engine of one stage call: a review that is not the discovery round runs at the stage's later effort, when it has one.
const engineFor = (stage, discovery) => {
  const e = ENGINES[stage]
  return e.laterEffort && !discovery ? { ...e, effort: e.laterEffort } : e
}
const engineTag = (stage, discovery) => {
  const e = engineFor(stage, discovery)
  return e.engine === 'claude' ? `${e.model}/${e.effort}` : `opencode ${e.model} via ${WRAPPER.model}/${WRAPPER.effort}`
}
// How a stage prompt asks for a dev-flow skill: OpenCode has no Skill tool, so it reads the skill file itself.
const skillCall = (stage, name, args) =>
  ENGINES[stage].engine === 'claude'
    ? `Run the skill dev-flow:${name} (Skill tool, skill "dev-flow:${name}", args "${args}")`
    : `Follow the skill dev-flow:${name} with the arguments "${args}": read ${a.devFlowRoot}/skills/${name}/SKILL.md and do what it says (its scripts are next to that file)`

// ---- target repository ------------------------------------------------------
// Where a REQ's code, pull request and merge live: this repository and its default branch, or the repository and base
// branch the brief's Branch line names (targetRepo). The brief, the breakdown and the REQ's Status stay in repoRoot.
const target = (req) =>
  req.targetRepo
    ? { cross: true, root: req.targetRepo, name: req.targetRepoName, base: req.targetBase, def: req.targetDefaultBranch }
    : { cross: false, root: a.repoRoot, name: '', base: a.defaultBranch, def: a.defaultBranch }
// Long-lived base branches other than a repository's default (feat/camoufox-engine): a pull request with one of them as
// head is a cutover the owner merges, never the autopilot.
const PROTECTED_HEADS = [...new Set(a.reqs.filter((r) => r.targetRepo && r.targetBase !== r.targetDefaultBranch).map((r) => `${r.targetRepoName}:${r.targetBase}`))]
const protectedIn = (t) => PROTECTED_HEADS.filter((p) => p.startsWith(`${t.name}:`)).map((p) => p.slice(t.name.length + 1))
const prRef = (req, pr) => (target(req).cross ? `https://github.com/${target(req).name}/pull/${pr}` : `${pr}`)
const repoLabel = (req) => (target(req).cross ? `${target(req).name} (local clone ${target(req).root})` : `the repository ${a.repoRoot}`)
if (a.reqs.some((r) => !prOnly(r)) && !a.requirementsPath) throw new Error('autopilot: missing args.requirementsPath')
// The briefs, the requirements file and each REQ's Status are read from origin/<BASE>, and REQ branches are cut from it.
// It is the default branch unless the repository does not let the owner put the briefs there before the work is approved.
const BASE = a.baseBranch || a.defaultBranch
// With merge false, an item ends when its final gate passes: its pull request stays open for human approval.
const MERGE = a.merge !== false
const MAX_IMPL = a.maxImplementAttempts || 3
// The final gate runs at most this many times on one pull request: each failure in between gets one fix stage, and a
// fix that changes production code also gets a closure review (and a fix of what it asks) before the next run.
const MAX_GATE = 3
// REQs merged by sibling sessions of the same autopilot run move the base branch under an open pull request: a pull
// request that conflicts with it gets at most this many conflict fixes, each with a quick review and the gate again.
const MAX_CONFLICT_FIXES = 3
// Hard cap: a pull request never gets more than 3 review rounds, counting the rounds already posted on it (priorRounds).
const MAX_ROUNDS = Math.min(a.maxReviewRounds || 3, 3)
// Lights that ask the author for a change. `note` is context only.
const ACTIONABLE = new Set(['red', 'yellow', 'nitpick'])

// ---- schemas ----------------------------------------------------------------
const IMPL = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'incomplete', 'blocked'] },
    pr: { type: 'integer' },
    prUrl: { type: 'string' },
    branch: { type: 'string' },
    worktree: { type: 'string', description: 'absolute path of the worktree' },
    parked: { type: 'array', items: { type: 'string' }, description: 'the Parked items of the brief, one line each' },
    docsPr: { type: 'integer', description: 'code in another repository: the pull request of the brief repository that carries the Decision Log, Parked and Status' },
    docsPrUrl: { type: 'string' },
    docsBranch: { type: 'string' },
    docsWorktree: { type: 'string' },
    remaining: { type: 'string', description: 'for incomplete: exactly what is left' },
    blocker: { type: 'string', description: 'for blocked: what stops the REQ, with the evidence quoted' },
    summary: { type: 'string' },
  },
  required: ['status', 'summary'],
}
const FINDING = {
  type: 'object',
  properties: {
    light: { type: 'string', enum: ['red', 'yellow', 'nitpick', 'note'] },
    headline: { type: 'string' },
    path: { type: 'string' },
    line: { type: 'integer' },
    url: { type: 'string', description: 'the comment URL, or the review URL for a finding in the body' },
  },
  required: ['light', 'headline'],
}
const REVIEW = {
  type: 'object',
  properties: {
    posted: { type: 'boolean' },
    reviewUrl: { type: 'string' },
    headSha: { type: 'string', description: 'the PR head commit that was reviewed' },
    findings: { type: 'array', items: FINDING, description: 'every finding posted in this review, inline or in the body' },
    solvesReq: { type: 'string', enum: ['yes', 'partly', 'no', 'unknown'] },
    summary: { type: 'string' },
  },
  required: ['posted', 'headSha', 'findings', 'solvesReq', 'summary'],
}
const FIX = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['pushed', 'blocked'] },
    headSha: { type: 'string' },
    resolutions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          action: { type: 'string', enum: ['fixed', 'declined'] },
          detail: { type: 'string' },
        },
        required: ['headline', 'action', 'detail'],
      },
    },
    checks: { type: 'string', description: 'the gates run and their result' },
    blocker: { type: 'string' },
  },
  required: ['status', 'resolutions', 'checks'],
}
// A gate fix also says whether it changed only test files: a fix that changes anything else gets a closure review.
const GATE_FIX = {
  ...FIX,
  properties: {
    ...FIX.properties,
    testsOnly: {
      type: 'boolean',
      description: 'true only when every file the fix changed (git diff --name-only <failed head>..<new head>) is a test file: the test project, its fixtures or test data',
    },
  },
  required: [...FIX.required, 'testsOnly'],
}
// A conflict fix merges the moved base branch into the REQ's branch and resolves the conflicts, file by file.
const CONFLICT_FIX = {
  ...FIX,
  properties: {
    ...FIX.properties,
    baseSha: { type: 'string', description: 'the commit of the base branch that was merged in' },
    files: { type: 'array', items: { type: 'string' }, description: 'the files that conflicted' },
  },
  required: [...FIX.required, 'files'],
}
const GATE = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['passed', 'failed', 'blocked'] },
    headSha: { type: 'string', description: 'the PR head commit the gate ran on' },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          command: { type: 'string' },
          result: { type: 'string', enum: ['passed', 'failed', 'not needed'] },
          detail: { type: 'string', description: 'test counts, or the failing tests with the key lines of their output, or why the check is not needed' },
        },
        required: ['name', 'result', 'detail'],
      },
    },
    failures: { type: 'string', description: 'for failed: each failing check and test, with the key lines of its output' },
    blocker: { type: 'string', description: 'for blocked: what stops the gate, with the evidence quoted' },
    commentUrl: { type: 'string', description: 'the PR comment that records this gate run' },
    summary: { type: 'string' },
  },
  required: ['status', 'headSha', 'checks', 'summary'],
}
const CLOSE = {
  type: 'object',
  properties: {
    merged: { type: 'boolean' },
    mergeCommit: { type: 'string' },
    docsMergeCommit: { type: 'string', description: 'code in another repository: the merge commit of the docs pull request' },
    reqDone: { type: 'boolean' },
    uncheckedBoxes: { type: 'array', items: { type: 'string' } },
    cleanup: { type: 'string', description: 'what was deleted and what was left' },
    conflict: { type: 'boolean', description: 'true when nothing merged because the pull request conflicts with its base branch' },
    stopReason: { type: 'string', description: 'when not merged: the check, conflict or command that stopped it, quoted' },
  },
  required: ['merged', 'reqDone', 'uncheckedBoxes', 'cleanup'],
}

// ---- prompts ----------------------------------------------------------------
const UNATTENDED =
  'This is an unattended dev-flow autopilot run: nobody will answer a question, so never ask the owner and never wait for one. ' +
  "Other sessions on this machine may change the active gh account at any time, so never switch the active account yourself (no gh auth switch, login or logout). " +
  `When a git fetch or push, or a gh command, fails on authentication or cannot see the repository ("could not read Password", "Could not resolve to a Repository", HTTP 401, 403 or 404), retry that one command once with the token of the account that owns the repository, <owner> being the owner in the GitHub remote URL (git remote get-url origin): for gh, GH_TOKEN="$(gh auth token -u <owner>)" gh ...; for git, git -c credential.helper= -c 'credential.helper=!f(){ echo username=<owner>; echo "password=$(gh auth token -u <owner>)"; }; f' <command>. ` +
  'If it still fails, treat it as a blocker with that evidence. Never print a token. ' +
  'Never write personal data from any database (names of people, documents, record numbers or values tied to a person, tenant names) into files, commits, PR descriptions or review comments: describe records by role (customer A, order B). A review that finds such data points to file and line without repeating it.'

// Off the default branch, the main checkout does not hold the brief, the breakdown or the requirements file.
const DOCS_ON_BASE =
  BASE === a.defaultBranch
    ? ''
    : `\n\nThe goal brief, the breakdown and the requirements file live on branch ${BASE}, not on ${a.defaultBranch}, so the main checkout ${a.repoRoot} does not hold them: read each one at the same path relative to the repository root, from the REQ's worktree (cut from origin/${BASE}) or with git show origin/${BASE}:<relative path>.`

const SERVER =
  `The browser pane's preview_start {name} starts the server from the main checkout (${a.repoRoot}), which does not hold this branch's changes. ` +
  'To validate in the browser, run the dev server from the worktree instead (the same command and arguments as the matching .claude/launch.json entry, with the worktree\'s project path), in the background, and open its URL with preview_start {url}. Stop that server when you finish.'

// Test lanes run once, at the last moment: implement and fix stages run only what their own change touches, and the
// final gate runs the full pre-merge gate of AGENTS.md on the frozen head.
const AFFECTED_TESTS =
  'Tests in this stage: run the build and only the tests of the code you change, selected by filter (the affected test classes, plus the new tests you write). ' +
  'Never run a whole test lane here: not the whole default (fast) lane, not a whole integration or database lane, not an unfiltered test run. ' +
  'Once the review asks for no change, a final gate stage runs the full pre-merge gate of AGENTS.md once, on the frozen diff, right before the merge. ' +
  'This overrides any wording in the goal brief, its Work Order or AGENTS.md that asks for the full test suite or a whole lane before the pull request opens or after a fix: a validator whose command is a whole lane is proven by the final gate, so run the filtered tests of its criterion instead.'

const NO_LANES =
  'Run no test lane and no full suite: judge the code and the evidence the pull request carries (its description, its commits, its validation record). ' +
  'A probe that settles a doubt reading cannot (dev-flow:pr-review phase 5) may run one test class by filter. ' +
  'The whole pre-merge test gate has not run yet on purpose: a final gate stage runs it once after the review loop, so never raise a finding because a lane was not run.'

// The conductor refuses a REQ in Backlog before the run starts; the owner may park one while the run is on, so the
// stages that start a REQ's work and that merge it read its Status again.
const backlogStatus = (req) =>
  `git fetch and read the **Status** of ${req.id} in ${a.requirementsPath} as it is on origin/${BASE} (git show, not a working copy). When it starts with "Backlog", the owner parked it as a future idea that is not to be implemented now`

function implementPrompt(req, attempt, previous) {
  const left = previous && previous.remaining ? ` It reported as remaining: ${previous.remaining}.` : ''
  const where = req.branch ? ` (branch ${req.branch}, worktree ${req.worktree})` : ''
  const resume =
    attempt === 1 && !req.branch
      ? ''
      : `\n\nAn earlier implementation run of this REQ${where} stopped before Done When.${left} ` +
        "Resume from the state of its worktree and branch (git log, the brief's Decision Log, the REQ's validation record); do not redo finished work and do not start another branch."
  const t = target(req)
  const workRules = t.cross
    ? `- The code of this REQ lives in another repository: ${t.root} (GitHub ${t.name}). Work in a git worktree under ${t.root}/.claude/worktrees/, on the code branch the brief's Branch line names, cut from origin/${t.base} after a git fetch; when the brief tells this run to create ${t.base} first, do exactly what it says. Never edit files in the main checkouts ${t.root} and ${a.repoRoot}.
- The brief's Branch line also names a branch of ${a.repoRoot} that carries only the brief's Decision Log and Parked update and the REQ's Status: put it in its own worktree under ${a.repoRoot}/.claude/worktrees/, cut from origin/${BASE}, and open its pull request against ${a.defaultBranch} as a draft (gh pr create --draft).
- When you start, move the REQ to in-progress from inside that ${a.repoRoot} worktree: node "${a.devFlowRoot}/board/cli.mjs" move ${req.id} in-progress --reason "autopilot". The change goes in its first commit.`
    : `- Work in a git worktree under ${a.repoRoot}/.claude/worktrees/, on the branch the brief's Objective names, cut from origin/${BASE} after a git fetch${BASE === a.defaultBranch ? '' : `, even when the brief says ${a.defaultBranch}: ${BASE} holds the brief and the requirements file, which ${a.defaultBranch} lacks`}. Never edit files in the main checkout ${a.repoRoot}.
- When you start, move the REQ to in-progress from inside the worktree: node "${a.devFlowRoot}/board/cli.mjs" move ${req.id} in-progress --reason "autopilot". The change goes in your first commit.`
  const prRules = t.cross
    ? `- Open the code pull request in ${t.name} with base ${t.base}${t.base === t.def ? '' : `, never ${t.def}`}, as a draft (gh pr create --draft), and say in its description which tests you ran and that the full pre-merge gate runs before the merge. A pull request the brief orders from ${t.base} into ${t.def} (a cutover) is opened only when the brief says so, never merged, and never the one you return. Return in pr, prUrl, branch and worktree the code pull request whose head is the REQ's code branch, and in docsPr, docsPrUrl, docsBranch and docsWorktree the pull request of ${a.repoRoot}. Merge none of them, keep them drafts and do not ask for reviews: a separate, independent stage reviews the code pull request, and the run marks them ready when it ends.
- Leave the worktrees and the branches in place.`
    : `- Open the pull request against ${a.defaultBranch} as a draft (gh pr create --draft), and say in its description which tests you ran and that the full pre-merge gate runs before the merge.${BASE === a.defaultBranch ? '' : ` Say also that it carries the commits of ${BASE} that ${a.defaultBranch} lacks (the REQ's docs and brief).`} Do not merge it, keep it a draft and do not ask for reviews: a separate, independent stage reviews it, and the run marks it ready when it ends.
- Leave the worktree and the branch in place.`
  return `${UNATTENDED}

Execute the goal brief ${req.brief} of ${req.id} ("${req.title || ''}") in the repository ${a.repoRoot}, from Phase 0 to Done When, exactly as the brief says: Objective, Scope, Validators, Approved Decisions, Decision Policy and Work Order. Its breakdown is ${req.breakdown || '(named in the brief)'}.

Rules of this run, on top of the brief:
- Before anything else, ${backlogStatus(req)}: change nothing and return status "blocked" with that Status quoted in blocker.
${workRules}
- ${SERVER}
- ${AFFECTED_TESTS}
${prRules}${resume}${DOCS_ON_BASE}

Return status "done" only when every Done When item holds and the pull request is open; "incomplete" when work remains that a fresh run can finish (say exactly what in remaining); "blocked" when only the owner can unblock the REQ (a Phase 0 failure, a parked decision an acceptance criterion needs, an environment problem you cannot fix), quoting the evidence in blocker.`
}

// Where the review is posted: the pull request belongs to the repository of the REQ's code.
const belongs = (req, worktree) =>
  target(req).cross
    ? `Post the review on the pull request as the skill says, without asking: the pull request belongs to ${target(req).name}, the repository of the REQ's code, so give the skill's gh commands and scripts --repo ${target(req).name} (-R) and read the code from its worktree ${worktree || '(git worktree list in ' + target(req).root + ')'}.`
    : 'Post the review on the pull request as the skill says, without asking: the pull request belongs to this repository.'

function reviewPrompt(req, pr, round, previous, worktree) {
  const context = prOnly(req)
    ? 'This pull request has no REQ: its context is its own title and description and the issue or ticket they link, as dev-flow:pr-review reads them. Judge it against what they say it solves; when they say too little to judge that, set solvesReq to "unknown" and say so in summary.'
    : `Its context, in place of a ticket, is ${req.id}: its entry in ${a.requirementsPath}, its breakdown ${req.breakdown || '(named in the brief)'} and its goal brief ${req.brief}. Judge the pull request against that REQ's acceptance criteria.${DOCS_ON_BASE}`
  const fixes = previous
    ? `the commits ${previous.fromSha}..${previous.toSha} only address the findings of the previous review, listed below`
    : "the commits after the previous review only address the findings of the earlier rounds, which are on this pull request's review threads"
  const closure = `This is closure review ${round} of at most ${MAX_ROUNDS} (AGENTS.md, Code Review Convergence, when the project has it): ${fixes}, and the author's answer to each is a reply on its thread. Verify each fix, look for regressions next to it and re-check the acceptance criteria those fixes touch; for a finding the author declined, judge the evidence in the reply and raise it again only if it does not hold. Do not restart discovery over the whole pull request. Go beyond that only for a reproducible security, data-loss, build or runtime, acceptance-criterion or patch-induced regression.`
  const scope =
    round === 1
      ? 'This is the discovery review of the frozen scope: review the whole change.'
      : previous
        ? `${closure}\nPrevious findings: ${JSON.stringify(previous.findings)}`
        : closure
  const last =
    round >= MAX_ROUNDS
      ? "\nThis is the last review round allowed on this pull request: no review follows it, and when it still asks for a change the run stops without merging. Be especially careful: check each fix, and each acceptance criterion it touches, against the code and the gates' evidence, never against the author's reply alone, and raise in this review everything that must change before the merge, since nothing reviews the pull request after it."
      : ''
  return `${UNATTENDED}

You know nothing of how this change was made, on purpose: judge only pull request #${pr} of ${repoLabel(req)} against ${prOnly(req) ? 'what it sets out to do' : 'its requirement'}.

${skillCall('review', 'pr-review', prRef(req, pr))}. ${context}
${scope}${last}

${NO_LANES}

${belongs(req, worktree)} Do not change code, push or merge.

Return every finding you posted, inline or in the review body, with its light (red = issue (blocking), yellow = suggestion, nitpick, note), and the head commit you reviewed. Set posted to false only when posting failed, with the reason in summary.`
}

function fixPrompt(req, pr, branch, worktree, reviewName, findings) {
  return `${UNATTENDED}

${reviewName} of pull request #${pr} (${req.id}, branch ${branch}) posted the findings below. Work only in the worktree ${worktree}.

Findings: ${JSON.stringify(findings)}

For each finding:
1. Read the code and the comment (inline comments: gh api repos/${target(req).cross ? target(req).name : '{owner}/{repo}'}/pulls/${pr}/comments; the rest is in the review body).
2. Decide whether it is right. When it is, fix it, with a test when it changes behavior. When it is wrong, leave the code and gather the concrete evidence (file:line, the path that makes it impossible).
3. Reply on its thread: "fixed in <sha>" with one line on how, or the evidence for declining it. A finding in the review body gets one PR comment that answers it.

Personal data already committed on this branch (in any commit, even one a later commit removes) is not fixable by a normal commit: removing it rewrites history, which needs a force push this run never does. When a finding is about such data, return status "blocked" with that reason, naming the commits and files without repeating the data.

Then validate the fix. ${AFFECTED_TESTS} Run browser validation (and the record the REQ keeps of it, when there is a REQ) when the fix touches what the browser shows. ${SERVER}
Commit as a conventional commit and push. Never force a push, never merge.

Return status "pushed" with the new head commit and one resolution per finding, or "blocked" with the evidence when only the owner can resolve something.`
}

// The repository of the REQ's code may have no AGENTS.md: its gate is then its own test scripts and the brief's local validators.
const crossGateChecks = (req, t) => `The code lives in ${t.name}, not in ${a.repoRoot}. Run on this head, in this order:
1. The pre-merge gate the AGENTS.md of ${t.root} defines, when that repository has one (its build and the lanes it requires before a merge, in the scope it gives, the diff being git diff origin/${t.base}...HEAD).
2. Otherwise, the build and the whole test script of the repository's own manifest (for example npm test for a package.json).
3. Every validator of the goal brief ${req.brief} that is a local command (git, grep, node, the test runner), from this worktree. A validator that needs the real runtime (a WSL sync, a convênio portal, a time window, a scheduled run) does not run here: check that the evidence the brief names for it is on this branch and report it as passed or failed by that evidence.${DOCS_ON_BASE}
`

function gatePrompt(req, pr, branch, worktree, tries, reviewedSha, conflictFix) {
  const again =
    tries > 1
      ? ` This is gate run ${tries} of at most ${MAX_GATE}: the previous run failed and a fix stage pushed a fix, so run every check again on the new head.`
      : conflictFix
        ? ` The gate already passed once, but the pull request then conflicted with its base branch, and conflict fix #${conflictFix.run} merged the base into the branch at ${conflictFix.headSha}, so run every check again on the new head.`
        : ''
  const reviewed = reviewedSha
    ? `the last review was on head ${reviewedSha}`
    : 'an earlier autopilot run ended it and stopped at the gate, and this run resumes at the gate'
  const t = target(req)
  return `${UNATTENDED}

The review loop of pull request #${pr}${t.cross ? ` of ${t.name}` : ''} (${req.id}, branch ${branch}) ended with no finding asking for a change; ${reviewed}. This is the final gate: the only stage of this run that runs the full test lanes, once, on the frozen diff, right before the merge.${again}

Work only in the worktree ${worktree}. First git fetch, and check that the worktree is clean and that HEAD equals origin/${branch}; otherwise return status "blocked" with what differs. Do not change code, commit or push: a failure goes to a fix stage.

${t.cross ? crossGateChecks(req, t) : `Run the pre-merge gate the repository's AGENTS.md defines (its Commands and Testing sections, and the documents they point to for lane selection), on this head, in this order:
1. The build.
2. The whole default (fast) test lane.
3. Every other lane AGENTS.md requires before a merge, in the scope it gives: a whole lane when it says whole, and only the tests of the area the diff changes (git diff origin/${a.defaultBranch}...HEAD) when it says so, including the migration tests when the diff adds a migration. A lane AGENTS.md leaves to Continuous Delivery does not run here.
4. When the diff touches what the browser shows (markup, page behavior, scripts, styles, layouts, localization, or a backend change the browser exercises), the browser validation and the visual pass AGENTS.md requires for frontend changes, on the affected routes. You did not write this change, so you inspect the visual pass screenshots yourself. ${SERVER}
`}
A test that fails: rerun that test alone, once, and report both outputs. Report every check in checks, a check the diff does not need as "not needed" with the reason. Then post one comment on the pull request with the head commit and each check's command and result; personal data never goes in it.${MERGE ? '' : ` When every check passed or is not needed, mark the pull request ready for review as your last step (gh pr ready ${pr}${t.cross ? ` -R ${t.name}` : ''}): this run does not merge it, so it waits for another person's approval.${t.cross ? ` Do the same for the REQ's docs pull request in ${a.repoRoot} (the open pull request whose head is the docs branch the brief's Branch line names).` : ''}`}

Return status "passed" only when every check passed or is not needed; "failed" when a check failed, with each failing test and the key lines of its output in failures; "blocked" when only the owner can unblock the gate (an environment problem you cannot fix, or a failure that also happens on origin/${t.cross ? t.base : BASE}, proven by running that test there), quoting the evidence in blocker.`
}

function gateFixPrompt(req, pr, branch, worktree, run, gate) {
  return `${UNATTENDED}

The final gate of pull request #${pr} (${req.id}, branch ${branch}) failed on head ${gate.headSha} (gate run ${run} of at most ${MAX_GATE}). Work only in the worktree ${worktree}.

Failures: ${gate.failures || gate.summary}
Checks: ${JSON.stringify(gate.checks || [])}

Fix only what makes these checks fail, at its root cause, without changing behavior the review accepted or an acceptance criterion requires; when the fix needs such a change, or only the owner can resolve it, return status "blocked" with the evidence. Personal data already committed on this branch is not fixable by a normal commit either: return "blocked" naming the commits and files without repeating the data.

Then validate the fix. ${AFFECTED_TESTS} Rerun by filter the tests that failed in the gate; the gate runs every check again after you push. Run browser validation when the fix touches what the browser shows. ${SERVER}
Commit as a conventional commit and push. Never force a push, never merge. Post one comment on the pull request listing each gate failure and the commit that fixes it.

Return status "pushed" with the new head commit and one resolution per failure (headline: the failing check or test), or "blocked" with the evidence. Set testsOnly to true only when every file the fix changed (git diff --name-only ${gate.headSha}..HEAD) is a test file (the test project, its fixtures or test data); a fix that changes anything else, production code, configuration, scripts or migrations included, gets a closure review before the gate runs again.`
}

// A gate fix that changes production code is reviewed before the gate runs again (AGENTS.md, Code Review Convergence).
// This closure review is not one of the review rounds the cap counts.
function gateFixReviewPrompt(req, pr, run, gate, fix, worktree) {
  return `${UNATTENDED}

You know nothing of how this change was made, on purpose. The review loop of pull request #${pr} of ${repoLabel(req)} (${req.id}) already ended with no finding asking for a change. Then the final gate failed on head ${gate.headSha} (gate run ${run} of at most ${MAX_GATE}), and a fix stage pushed the commits ${gate.headSha}..${fix.headSha}, which change production code.

${skillCall('review', 'pr-review', prRef(req, pr))} as a closure review of that gate fix only (AGENTS.md, Code Review Convergence, when the project has it): review the diff ${gate.headSha}..${fix.headSha}, not the rest of the pull request. Check that it fixes each gate failure below at its root cause, that it changes no behavior the review accepted or an acceptance criterion requires, and look for regressions next to it. Do not restart discovery over the whole pull request; go beyond the fix only for a reproducible security, data-loss, build or runtime, acceptance-criterion or patch-induced regression.

Gate failures: ${gate.failures || gate.summary}
The fix stage's resolutions: ${JSON.stringify(fix.resolutions || [])}

${NO_LANES}

${belongs(req, worktree)} Do not change code, push or merge.

Return every finding you posted, inline or in the review body, with its light (red = issue (blocking), yellow = suggestion, nitpick, note), and the head commit you reviewed. Set posted to false only when posting failed, with the reason in summary.`
}

function closePrompt(req, pr, branch, worktree, gatedSha, docs) {
  if (target(req).cross) return crossClosePrompt(req, pr, branch, worktree, gatedSha, docs || {})
  const closeArgs = prOnly(req) ? 'sem arquivar' : `${req.id} sem arquivar`
  const boxes = prOnly(req)
    ? 'This pull request has no REQ: move no REQ and check no box.'
    : `Check the acceptance boxes in ${a.requirementsPath} and in the breakdown that the REQ's validation record proves, and list the ones left unchecked.${DOCS_ON_BASE}`
  const parkedRule = prOnly(req)
    ? ''
    : `\n\nBefore running dev-flow:close, ${backlogStatus(req)}: do not commit, move or merge anything; return merged false with that Status quoted.`
  const folder = req.keepWorktree
    ? `Leave the worktree folder ${worktree} in place: the conductor session runs in it, and archiving that session removes it. After the merge and the branch deletion, from ${a.repoRoot}: git pull --ff-only.`
    : `dev-flow:close leaves the worktree folder to the archive it skips here. After the merge and the branch deletion, from ${a.repoRoot}: git worktree remove "${worktree}", git worktree prune, then git pull --ff-only.`
  // dev-flow:close commits the REQ's Status and acceptance boxes before it merges, so the head it merges is the gated
  // head plus that bookkeeping commit; any other change after the gate stops the merge.
  const headRule = prOnly(req)
    ? `Merge only the head the gate passed: right before the merge, check that the pull request head (gh pr view ${pr} --json headRefOid) is still ${gatedSha}. When it is not (a commit landed after the gate), do not merge: return merged false with that reason. Merge with gh pr merge ${pr} <method> --match-head-commit ${gatedSha}.`
    : `Merge only the head the gate passed, plus the bookkeeping commit dev-flow:close makes before merging (the REQ's Status and acceptance boxes): right before the merge, read the pull request head (gh pr view ${pr} --json headRefOid). When it is ${gatedSha}, merge it. When it differs, run git diff --name-only ${gatedSha} <head>, and merge only when every file it lists is the requirements file ${a.requirementsPath} or the REQ's breakdown ${req.breakdown || "(the one the brief names)"} (paths relative to the repository root) and the pull request's checks pass on <head>. Any other file (code, tests, configuration, scripts, migrations, other docs) means a change landed after the gate: do not merge, return merged false with that reason and the files listed. Merge with gh pr merge ${pr} <method> --match-head-commit <the head you checked>, so nothing that lands after this check is merged.`
  return `${UNATTENDED}

The review loop of ${req.id} ended with no finding asking for a change, and the final gate passed on head ${gatedSha}. This stage is the owner's go-ahead to commit, push, merge and clean up this work; do not ask.

What it owns (you have no conversation to read it from): pull request #${pr}, branch ${branch}, worktree ${worktree}. The main checkout is ${a.repoRoot}, on ${a.defaultBranch}.

${CONFLICT_CHECK(pr, '', a.defaultBranch)} ${headRule} The pull request is a draft until this stage: dev-flow:close marks it ready (gh pr ready ${pr}) right before the merge. Run no test lane: the gate ran them.${parkedRule}

${skillCall('merge', 'close', closeArgs)}, with its commands inside the worktree. ${boxes} Never archive any session.

${folder} If the guard denies a command, stop and report it.

Return merged true with the merge commit, or merged false with the stop reason quoted (failing check, conflict, rejected push, guard denial), and conflict true when the pull request conflicts with its base branch.`
}

// Sibling sessions of the same run merge other REQs into the base branch while this pull request waits, so it can
// conflict at merge time: the merge stage reports that instead of merging, and a conflict fix resolves it.
const CONFLICT_CHECK = (pr, repoFlag, base) =>
  `Before anything else, check that pull request #${pr} merges cleanly into ${base}: gh pr view ${pr}${repoFlag} --json mergeable,mergeStateStatus (when mergeable is UNKNOWN, wait a few seconds and read it again, up to 5 times). When it is CONFLICTING, or the merge is refused for a conflict, merge nothing, commit nothing and run no skill: return merged false, conflict true, and in stopReason the conflict as gh reports it. Never resolve the conflict in this stage.`

// The base branch moved under the pull request (another REQ of the run merged) and it conflicts: merge the base into
// the branch and resolve each conflict, never by rewriting history.
function conflictFixPrompt(req, pr, branch, worktree, n, close) {
  const t = target(req)
  return `${UNATTENDED}

Pull request #${pr}${t.cross ? ` of ${t.name}` : ''} (${req.id}, branch ${branch}) passed its review loop and final gate, but it conflicts with origin/${t.base}, which moved after this branch was cut: other REQs of the same autopilot run merged into it. This is conflict fix #${n} of at most ${MAX_CONFLICT_FIXES}. Work only in the worktree ${worktree}.

The merge stage reported: ${close.stopReason || 'the pull request conflicts with its base branch'}

1. git fetch origin, check that the worktree is clean and that HEAD equals origin/${branch}; otherwise return status "blocked" with what differs.
2. git merge origin/${t.base}. Never rebase and never force a push: the review threads point at this branch's commits.
3. Resolve each conflicted file so that both sides hold: what the base branch merged (the other REQs' behavior and tests) and what this pull request changes for ${req.id}. Do not drop or rewrite behavior of either side the conflict does not force. When a conflict cannot be resolved without changing behavior the review accepted, an acceptance criterion requires or the base branch shipped, or only the owner can decide, run git merge --abort and return status "blocked" with the files and why.
4. Validate. ${AFFECTED_TESTS} Include the tests of the code on both sides of each conflicted file.
5. Commit the merge (its message lists the conflicted files) and push. Post one comment on the pull request listing each conflicted file and how it was resolved.

Return status "pushed" with the new head commit, the base commit merged in (baseSha), the conflicted files and one resolution per file (headline: the file); or "blocked" with the evidence.`
}

// A quick review of a conflict resolution: only the merge commit's resolution, outside the round cap.
function conflictReviewPrompt(req, pr, n, fix, worktree) {
  return `${UNATTENDED}

You know nothing of how this change was made, on purpose. The review loop of pull request #${pr} of ${repoLabel(req)} (${req.id}) already ended with no finding asking for a change and its final gate passed. Then the pull request conflicted with its base branch, and conflict fix #${n} merged the base into the branch at ${fix.headSha}, resolving conflicts in: ${(fix.files || []).join(', ') || '(see the merge commit)'}.

${skillCall('review', 'pr-review', prRef(req, pr))} as a quick closure review of that conflict resolution only: read it with git show --remerge-diff ${fix.headSha} (or git diff of each conflicted file between both parents and the merge) and check that each resolution keeps what the base branch merged and what this pull request changes, and drops neither side's behavior or tests. Do not review the rest of the pull request or the base branch's own changes; go beyond the resolution only for a reproducible security, data-loss, build or runtime, acceptance-criterion or merge-induced regression.

The conflict fix's resolutions: ${JSON.stringify(fix.resolutions || [])}

${NO_LANES}

${belongs(req, worktree)} Do not change code, push or merge.

Return every finding you posted, inline or in the review body, with its light (red = issue (blocking), yellow = suggestion, nitpick, note), and the head commit you reviewed. Set posted to false only when posting failed, with the reason in summary.`
}

// Code in another repository: merge the code pull request into its base branch there (never a cutover), then close the
// REQ in this repository with dev-flow:close, which merges its docs pull request and moves it to done.
function crossClosePrompt(req, pr, branch, worktree, gatedSha, docs) {
  const t = target(req)
  const never = [...new Set([...protectedIn(t), ...(t.base === t.def ? [] : [t.base])])]
  const docsWt = docs.docsWorktree || `(find it with git worktree list in ${a.repoRoot})`
  return `${UNATTENDED}

The review loop of ${req.id} ended with no finding asking for a change, and the final gate passed on head ${gatedSha}. This stage is the owner's go-ahead to commit, push, merge and clean up this work; do not ask.

What it owns (you have no conversation to read it from):
- the code pull request #${pr} of ${t.name} (local clone ${t.root}), head ${branch}, base ${t.base}, worktree ${worktree};
- in ${a.repoRoot}, the REQ's docs branch ${docs.docsBranch || "(the brief's Branch line names it)"}, its pull request ${docs.docsPr ? `#${docs.docsPr}` : `(gh pr list --state open --head <docs branch>)`} into ${a.defaultBranch}, and its worktree ${docsWt}.
The main checkouts are ${t.root} and ${a.repoRoot} (on ${a.defaultBranch}).

Before anything else, ${backlogStatus(req)}: do not commit, move or merge anything; return merged false with that Status quoted. Run no test lane: the gate ran them.

1. The code pull request. ${CONFLICT_CHECK(pr, ` -R ${t.name}`, t.base)} Right before the merge, gh pr view ${pr} -R ${t.name} --json headRefName,baseRefName,headRefOid,state must show head ${branch}, base ${t.base}, head commit ${gatedSha} and state OPEN. When anything differs (a commit landed after the gate, another base), merge nothing and return merged false with what differs. Merge only pull request #${pr}: never any other pull request of ${t.name}${never.length ? `, and never one whose head is ${never.join(' or ')}: that long-lived branch reaches ${t.def} only through the cutover the owner merges` : ''}. Pick the merge method the way dev-flow:close does (${a.devFlowRoot}/skills/close/SKILL.md, from the history of origin/${t.base}), then gh pr ready ${pr} -R ${t.name} when it is a draft, then gh pr merge ${pr} -R ${t.name} <method> --match-head-commit ${gatedSha}. A failing required check, a conflict or a rejected merge stops here: return merged false with it quoted. After the merge: git push origin --delete ${branch}; from ${t.root}: git worktree remove "${worktree}", git worktree prune, git fetch origin${t.base === t.def ? `, and git pull --ff-only when that checkout is on ${t.def}` : ''}.
2. Then the REQ in ${a.repoRoot}: ${skillCall('merge', 'close', `${req.id} sem arquivar`)}, with its commands inside the docs worktree ${docsWt} (when there is none, create it on the docs branch, or cut a new one from origin/${BASE} with the name the brief's Branch line gives). It moves the REQ to done, merges the docs pull request into ${a.defaultBranch} and deletes its branch. Check the acceptance boxes in ${a.requirementsPath} and in the breakdown that the REQ's validation record proves, and list the ones left unchecked.${DOCS_ON_BASE} Never archive any session. Then from ${a.repoRoot}: git worktree remove "<docs worktree>", git worktree prune, git pull --ff-only.

If the guard denies a command, stop and report it.

Return merged true with the code merge commit in mergeCommit and the docs merge commit in docsMergeCommit, or merged false with the stop reason quoted when step 1 did not merge. When step 1 merged and step 2 did not finish, return merged true, reqDone false and the step 2 stop reason quoted in stopReason.`
}

// ---- OpenCode wrapper -------------------------------------------------------
// What the wrapper returns when OpenCode is missing, fails, times out or writes no valid result: the stage's own stop.
const FAIL_SHAPE = {
  implement: 'status "blocked" with the reason in blocker',
  review: 'posted false, findings [], solvesReq "unknown", headSha "" and the reason in summary',
  fix: 'status "blocked", resolutions [], checks "" and the reason in blocker',
  gate: 'status "blocked", checks [], headSha "" and the reason in blocker',
  merge: 'merged false, reqDone false, uncheckedBoxes [], cleanup "" and the reason in stopReason',
}
// Read-only checks of what OpenCode reports, per stage; the stages after it check the work again.
function verifyClaims(stage, req, o) {
  const t = target(req)
  const gh = t.cross ? ` -R ${t.name}` : ''
  if (stage === 'implement')
    return `when status is "done": gh pr view <pr>${gh} --json state,headRefName,baseRefName shows it OPEN with head <branch> and base ${t.cross ? t.base : a.defaultBranch}; git ls-remote origin <branch> equals the worktree's HEAD; git status in the worktree is clean; and every validator of the brief that is a local, fast command (git, grep, node --test or a filtered test run of one file or class) passes when you run it from the worktree. A check that fails turns "done" into "incomplete", with what failed in remaining.`
  if (stage === 'review')
    return `when posted is true: gh api repos/${t.cross ? t.name : '{owner}/{repo}'}/pulls/${o.pr}/reviews lists a review on commit headSha whose body opens with the traffic-light count, and that count matches the findings.`
  if (stage === 'fix') return `when status is "pushed": git ls-remote origin ${o.branch} equals headSha.`
  if (stage === 'gate') return `headSha equals git ls-remote origin ${o.branch}, and the comment at commentUrl exists on pull request #${o.pr}.`
  return `when merged is true: gh pr view ${o.pr}${gh} --json state,mergeCommit shows MERGED with mergeCommit.`
}

function opencodePrompt(stage, prompt, o) {
  const e = ENGINES[stage]
  const fail = FAIL_SHAPE[stage]
  return `${UNATTENDED}

You are a thin wrapper. The ${stage} stage of this run is done by the OpenCode CLI with the model ${e.model}, not by you: do not do the stage's work yourself, and do not edit files, commit, push, post reviews or merge. You start OpenCode, wait for it, check what it reports and return its result.

1. Run opencode --version. When the command is not found or fails, return at once ${fail}: "OpenCode is not installed or does not start on this machine (<the error, quoted>). To install it: npm install -g @opencode/cli (or the Windows zip of https://opencode.ai/docs/), then opencode auth login for the provider of ${e.model}." Then run opencode models: when it does not list ${e.model.split('#')[0]} as a whole line, return ${fail}: "OpenCode has no model ${e.model.split('#')[0]}; opencode models lists the ones signed in."
2. Make a new folder in the system temp directory, outside every repository (Git Bash: d="$(mktemp -d)"; its Windows path is cygpath -w "$d"). Write the stage instructions below, unchanged, to prompt.md in it. OpenCode is a native program, so give it absolute paths in this system's own form.
3. From ${o.cwd}, start OpenCode in the background (Bash with run_in_background), with the exit code written last:
   timeout ${OPENCODE_MINUTES}m opencode run --model "${e.model}" --auto --archived "Read the file <prompt.md> and carry out every instruction in it, unattended: nobody answers questions. When you finish, or when you must stop, write your result as one JSON object to <result.json>, following the schema at the end of that file." > "<run.log>" 2>&1; echo $? > "<exit.txt>"
   Wait until exit.txt exists: use the background task's completion notice, or the Monitor tool with an until-loop on that file. Never stop OpenCode before it ends or its timeout expires.
4. Read exit.txt, the last lines of run.log and result.json. When the exit code is not 0 (124: the ${OPENCODE_MINUTES}-minute timeout expired; 1 with "Model unavailable" in run.log: the model id is wrong), or result.json is missing or is not a JSON object of the schema below, return ${fail}, quoting the exit code and the lines of run.log that explain it (never a token or personal data).
5. Check what result.json claims with read-only commands: ${verifyClaims(stage, o.req, o)} A claim that does not hold: correct it in the result and say so in its summary or blocker, or return ${fail} when the result cannot stand.
6. Return result.json with the corrections of step 5.

Schema of result.json: ${JSON.stringify(o.schema)}

Stage instructions for OpenCode (prompt.md):
-----
${prompt}

Result: when you finish, write one JSON object of this schema to the result file named in the command that started you: ${JSON.stringify(o.schema)}
-----`
}

// Runs one stage on its engine. o: { label, phase, schema, req, cwd, pr, branch, discovery }; discovery marks the first
// review round of a pull request.
async function runStage(stage, prompt, o) {
  const e = engineFor(stage, o.discovery)
  const label = `${o.label} · ${engineTag(stage, o.discovery)}`
  if (e.engine === 'claude') return agent(prompt, { label, phase: o.phase, schema: o.schema, model: e.model, effort: e.effort })
  return agent(opencodePrompt(stage, prompt, o), { label, phase: o.phase, schema: o.schema, model: WRAPPER.model, effort: WRAPPER.effort })
}

// ---- run --------------------------------------------------------------------
log(`stages: ${Object.keys(ENGINES).map((k) => `${k} ${engineTag(k, true)}${ENGINES[k].laterEffort ? ` (${ENGINES[k].laterEffort} after round 1)` : ''}`).join(', ')}`)
const completed = []
// Items whose final gate passed with merge false: their pull requests wait for human approval.
const awaitingApproval = []

function counts(findings) {
  const c = { red: 0, yellow: 0, nitpick: 0, note: 0 }
  for (const f of findings) c[f.light] = (c[f.light] || 0) + 1
  return c
}

function stopAt(req, stage, reason, extra) {
  const i = a.reqs.indexOf(req)
  return {
    completed,
    awaitingApproval,
    stoppedAt: Object.assign({ req: req.id, stage, reason }, extra || {}),
    notStarted: a.reqs.slice(i + 1).map((r) => r.id),
  }
}

for (const req of a.reqs) {
  const start = req.startStage || 'implement'
  log(`${req.id}: starting at ${start}`)
  let pr = req.pr
  let prUrl = req.prUrl || ''
  let branch = req.branch
  let worktree = req.worktree
  let parked = []
  // Code in another repository: the REQ's docs pull request in this repository, closed after the code merges.
  const docs = { docsBranch: req.docsBranch || '', docsPr: req.docsPr || 0, docsWorktree: req.docsWorktree || '' }

  if (start === 'implement') {
    let impl = null
    for (let attempt = 1; attempt <= MAX_IMPL; attempt++) {
      impl = await runStage('implement', implementPrompt(req, attempt, impl), {
        label: `${req.id} implement #${attempt}`,
        phase: 'Implement',
        schema: IMPL,
        req,
        cwd: (impl && impl.worktree) || req.worktree || target(req).root,
        pr,
        branch,
      })
      if (!impl) return stopAt(req, 'implement', 'the implementation agent died or was skipped')
      if (impl.status !== 'incomplete') break
      log(`${req.id}: implementation incomplete; a fresh agent continues. Left: ${impl.remaining || '?'}`)
    }
    if (impl.status === 'blocked') return stopAt(req, 'implement', impl.blocker || impl.summary, { parked: impl.parked || [] })
    if (impl.status !== 'done' || !impl.pr || !impl.branch || !impl.worktree) {
      return stopAt(req, 'implement', `not done after ${MAX_IMPL} runs: ${impl.remaining || impl.summary}`, { parked: impl.parked || [] })
    }
    pr = impl.pr
    prUrl = impl.prUrl || ''
    branch = impl.branch
    worktree = impl.worktree
    parked = impl.parked || []
    for (const k of Object.keys(docs)) if (impl[k]) docs[k] = impl[k]
  }
  // The pull request the run reviews and merges is the REQ's own: never one whose head is its base or a long-lived
  // branch (the cutover pull request of a long-lived base branch).
  if (target(req).cross && (branch === target(req).base || protectedIn(target(req)).includes(branch))) {
    return stopAt(req, start, `pull request #${pr} has head ${branch}, a long-lived base branch the owner merges at the cutover; the autopilot reviews and merges only the REQ's own branch`, { pr })
  }

  const rounds = []
  let reviewedSha = ''
  // An item that starts at the gate already ended its review loop clean: it spends no review round.
  if (start !== 'gate') {
    const prior = start === 'review' ? req.priorRounds || 0 : 0
    if (prior >= MAX_ROUNDS) {
      return stopAt(req, 'review', `pull request #${pr} already had ${prior} review rounds; the cap is ${MAX_ROUNDS} rounds`, { pr })
    }
    let previous = null
    for (let round = prior + 1; ; round++) {
      const review = await runStage('review', reviewPrompt(req, pr, round, previous, worktree), {
        label: `${req.id} review #${round}`,
        phase: 'Review',
        schema: REVIEW,
        req,
        cwd: worktree,
        pr,
        branch,
        discovery: round === 1,
      })
      if (!review) return stopAt(req, 'review', 'the review agent died or was skipped', { pr, rounds })
      if (!review.posted) return stopAt(req, 'review', `the review was not posted: ${review.summary}`, { pr, rounds })
      const actionable = review.findings.filter((f) => ACTIONABLE.has(f.light))
      reviewedSha = review.headSha
      rounds.push({ round, counts: counts(review.findings), reviewUrl: review.reviewUrl || '', solvesReq: review.solvesReq })
      log(`${req.id}: review #${round}: ${JSON.stringify(counts(review.findings))}`)
      if (!actionable.length) break
      if (round >= MAX_ROUNDS) {
        return stopAt(req, 'review', `review #${round} still asks for ${actionable.length} change(s); the cap is ${MAX_ROUNDS} rounds`, {
          pr,
          rounds,
          open: actionable,
        })
      }
      const fix = await runStage('fix', fixPrompt(req, pr, branch, worktree, `Review round ${round}`, actionable), {
        label: `${req.id} fix #${round}`,
        phase: 'Fix',
        schema: FIX,
        req,
        cwd: worktree,
        pr,
        branch,
      })
      if (!fix) return stopAt(req, 'fix', 'the fix agent died or was skipped', { pr, rounds })
      if (fix.status !== 'pushed' || !fix.headSha) return stopAt(req, 'fix', fix.blocker || 'the fix stage did not push', { pr, rounds })
      rounds[rounds.length - 1].resolutions = fix.resolutions
      previous = { findings: actionable, fromSha: review.headSha, toSha: fix.headSha }
    }
  }

  // The final gate: the full pre-merge test lanes run once, on the frozen head. A failure gets one fix stage and the
  // gate runs again; those fixes are not review rounds. A fix that changes production code gets a closure review of
  // that fix first, outside the round cap, and a fix of what that review asks; MAX_GATE bounds the whole loop.
  // When the merge stage finds the pull request conflicting with its base branch (a sibling REQ merged), a conflict
  // fix merges the base in, a quick review checks the resolution, and the gate runs again before the next merge try.
  const gates = []
  const conflicts = []
  let gate = null
  let close = null
  for (;;) {
    const conflictFix = conflicts[conflicts.length - 1]
    for (let tries = 1; ; tries++) {
      const run = gates.length + 1
      gate = await runStage('gate', gatePrompt(req, pr, branch, worktree, tries, reviewedSha, tries === 1 ? conflictFix : null), {
        label: `${req.id} final gate #${run}`,
        phase: 'Gate',
        schema: GATE,
        req,
        cwd: worktree,
        pr,
        branch,
      })
      if (!gate) return stopAt(req, 'gate', 'the gate agent died or was skipped', { pr, rounds, gates, conflicts })
      gates.push({ run, status: gate.status, headSha: gate.headSha, commentUrl: gate.commentUrl || '', checks: gate.checks || [] })
      log(`${req.id}: final gate #${run}: ${gate.status}`)
      if (gate.status === 'passed') break
      if (gate.status === 'blocked') return stopAt(req, 'gate', gate.blocker || gate.summary, { pr, rounds, gates, conflicts })
      if (tries >= MAX_GATE) {
        return stopAt(req, 'gate', `the final gate still fails after ${MAX_GATE} runs: ${gate.failures || gate.summary}`, { pr, rounds, gates, conflicts })
      }
      const fix = await runStage('fix', gateFixPrompt(req, pr, branch, worktree, tries, gate), {
        label: `${req.id} gate fix #${run}`,
        phase: 'Fix',
        schema: GATE_FIX,
        req,
        cwd: worktree,
        pr,
        branch,
      })
      if (!fix) return stopAt(req, 'gate fix', 'the gate fix agent died or was skipped', { pr, rounds, gates, conflicts })
      if (fix.status !== 'pushed' || !fix.headSha) return stopAt(req, 'gate fix', fix.blocker || 'the gate fix stage did not push', { pr, rounds, gates, conflicts })
      const entry = gates[gates.length - 1]
      entry.resolutions = fix.resolutions
      entry.testsOnly = fix.testsOnly === true
      if (entry.testsOnly) continue
      const review = await runStage('review', gateFixReviewPrompt(req, pr, tries, gate, fix, worktree), {
        label: `${req.id} gate fix #${run} closure review`,
        phase: 'Review',
        schema: REVIEW,
        req,
        cwd: worktree,
        pr,
        branch,
      })
      if (!review) return stopAt(req, 'gate fix review', 'the gate fix review agent died or was skipped', { pr, rounds, gates, conflicts })
      if (!review.posted) return stopAt(req, 'gate fix review', `the review was not posted: ${review.summary}`, { pr, rounds, gates, conflicts })
      const actionable = review.findings.filter((f) => ACTIONABLE.has(f.light))
      reviewedSha = review.headSha
      entry.review = { counts: counts(review.findings), reviewUrl: review.reviewUrl || '' }
      log(`${req.id}: gate fix #${run} closure review: ${JSON.stringify(entry.review.counts)}`)
      if (!actionable.length) continue
      const again = await runStage('fix', fixPrompt(req, pr, branch, worktree, `The closure review of gate fix #${run}`, actionable), {
        label: `${req.id} gate fix #${run} closure fix`,
        phase: 'Fix',
        schema: FIX,
        req,
        cwd: worktree,
        pr,
        branch,
      })
      if (!again) return stopAt(req, 'gate fix review', 'the fix agent died or was skipped', { pr, rounds, gates, conflicts })
      if (again.status !== 'pushed' || !again.headSha) return stopAt(req, 'gate fix review', again.blocker || 'the fix stage did not push', { pr, rounds, gates, conflicts })
      entry.review.resolutions = again.resolutions
    }

    if (!MERGE) break

    close = await runStage('merge', closePrompt(req, pr, branch, worktree, gate.headSha, docs), {
      label: `${req.id} merge`,
      phase: 'Merge',
      schema: CLOSE,
      req,
      cwd: target(req).root,
      pr,
      branch,
    })
    if (!close) return stopAt(req, 'merge', 'the merge agent died or was skipped', { pr, rounds, gates, conflicts })
    if (close.merged || !close.conflict) break

    // The pull request conflicts with its moved base branch: resolve, review the resolution, gate again.
    log(`${req.id}: pull request #${pr} conflicts with ${target(req).base}: ${close.stopReason || ''}`)
    if (conflicts.length >= MAX_CONFLICT_FIXES) {
      return stopAt(req, 'merge', `pull request #${pr} still conflicts with ${target(req).base} after ${MAX_CONFLICT_FIXES} conflict fixes: ${close.stopReason || 'conflict'}`, { pr, rounds, gates, conflicts })
    }
    const n = conflicts.length + 1
    const cfix = await runStage('fix', conflictFixPrompt(req, pr, branch, worktree, n, close), {
      label: `${req.id} conflict fix #${n}`,
      phase: 'Fix',
      schema: CONFLICT_FIX,
      req,
      cwd: worktree,
      pr,
      branch,
    })
    if (!cfix) return stopAt(req, 'conflict fix', 'the conflict fix agent died or was skipped', { pr, rounds, gates, conflicts })
    if (cfix.status !== 'pushed' || !cfix.headSha) {
      return stopAt(req, 'conflict fix', cfix.blocker || 'the conflict fix stage did not push', { pr, rounds, gates, conflicts })
    }
    const entry = { run: n, headSha: cfix.headSha, baseSha: cfix.baseSha || '', files: cfix.files || [], resolutions: cfix.resolutions }
    conflicts.push(entry)
    const review = await runStage('review', conflictReviewPrompt(req, pr, n, cfix, worktree), {
      label: `${req.id} conflict fix #${n} quick review`,
      phase: 'Review',
      schema: REVIEW,
      req,
      cwd: worktree,
      pr,
      branch,
    })
    if (!review) return stopAt(req, 'conflict review', 'the conflict review agent died or was skipped', { pr, rounds, gates, conflicts })
    if (!review.posted) return stopAt(req, 'conflict review', `the review was not posted: ${review.summary}`, { pr, rounds, gates, conflicts })
    const actionable = review.findings.filter((f) => ACTIONABLE.has(f.light))
    reviewedSha = review.headSha
    entry.review = { counts: counts(review.findings), reviewUrl: review.reviewUrl || '' }
    log(`${req.id}: conflict fix #${n} quick review: ${JSON.stringify(entry.review.counts)}`)
    if (actionable.length) {
      const fix = await runStage('fix', fixPrompt(req, pr, branch, worktree, `The quick review of conflict fix #${n}`, actionable), {
        label: `${req.id} conflict fix #${n} review fix`,
        phase: 'Fix',
        schema: FIX,
        req,
        cwd: worktree,
        pr,
        branch,
      })
      if (!fix) return stopAt(req, 'conflict review', 'the fix agent died or was skipped', { pr, rounds, gates, conflicts })
      if (fix.status !== 'pushed' || !fix.headSha) return stopAt(req, 'conflict review', fix.blocker || 'the fix stage did not push', { pr, rounds, gates, conflicts })
      entry.review.resolutions = fix.resolutions
    }
  }

  if (!MERGE) {
    awaitingApproval.push({ id: req.id, pr, prUrl, gatedSha: gate.headSha, rounds, gates, parked })
    log(`${req.id}: final gate passed on ${gate.headSha}; pull request #${pr} awaits human approval`)
    continue
  }
  if (!close.merged) return stopAt(req, 'merge', close.stopReason || close.cleanup, { pr, rounds, gates, conflicts })
  completed.push({
    id: req.id,
    pr,
    prUrl,
    mergeCommit: close.mergeCommit || '',
    ...(target(req).cross ? { repo: target(req).name, base: target(req).base, docsPr: docs.docsPr, docsMergeCommit: close.docsMergeCommit || '' } : {}),
    rounds,
    gates,
    ...(conflicts.length ? { conflicts } : {}),
    parked,
    reqDone: close.reqDone,
    uncheckedBoxes: close.uncheckedBoxes,
    cleanup: close.cleanup,
  })
  log(`${req.id}: merged ${close.mergeCommit || ''}`)
  // The code merged but the REQ's docs did not close: the next REQ would start on a Status that is not done.
  if (target(req).cross && !close.reqDone && close.stopReason) {
    return stopAt(req, 'merge (docs)', `the code pull request merged, but closing the REQ in ${a.repoRoot} stopped: ${close.stopReason}`, { pr, rounds, gates })
  }
}

return { completed, awaitingApproval, stoppedAt: null, notStarted: [] }
