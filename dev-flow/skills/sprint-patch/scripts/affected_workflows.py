#!/usr/bin/env python3
"""List which deployment workflows a patch needs dispatched.

On the default branch these workflows run on push filtered by `paths:`. A patch
branch never triggers them, so we replay the same filters against the patch diff
to know which ones to dispatch manually and how each one formats its version.

Usage: affected_workflows.py <base-ref> <head-ref> [workflow-file ...]
	e.g. affected_workflows.py <release-sha> origin/patch/2.3.512.1-base-branch deploy-web.yml deploy-db.yml
Without workflow files, every workflow under .github/workflows that has both
`workflow_dispatch` and a `push` trigger is checked.
"""
import re
import subprocess
import sys


def git(*args):
	r = subprocess.run(["git", *args], capture_output=True, text=True)
	if r.returncode != 0:
		sys.exit("git %s failed: %s" % (" ".join(args), r.stderr.strip()))
	return r.stdout


def push_paths(text):
	"""Pull on.push.paths out of a workflow without needing PyYAML."""
	paths, state, indent = [], None, None
	for line in text.splitlines():
		stripped = line.strip()
		if not stripped or stripped.startswith("#"):
			continue
		lead = len(line) - len(line.lstrip())
		if state is None and stripped == "push:":
			state = "push"
		elif state == "push" and stripped == "paths:":
			state, indent = "paths", lead
		elif state == "paths":
			if stripped.startswith("- ") and lead >= indent:
				paths.append(stripped[2:].strip().strip("'\""))
			else:
				break
	return paths


def to_regex(pattern):
	out, i = "", 0
	while i < len(pattern):
		if pattern.startswith("**", i):
			out += ".*"
			i += 2
		elif pattern[i] == "*":
			out += "[^/]*"
			i += 1
		else:
			out += re.escape(pattern[i])
			i += 1
	return re.compile("^" + out + "$")


def matches(path, patterns):
	# GitHub semantics: patterns evaluated in order, the last match wins.
	hit = False
	for p in patterns:
		neg = p.startswith("!")
		if to_regex(p[1:] if neg else p).match(path):
			hit = not neg
	return hit


EXPR = r"(?:\$\{\{[^}]*\}\}|\$env:\w+|\$\w+|[\w.-])"
RUN = r"(?:\$\{\{\s*github\.run_number\s*\}\}|\$env:GITHUB_RUN_NUMBER|\$GITHUB_RUN_NUMBER)"


def version_template(text):
	"""The version the workflow builds, with {run} and {attempt} for the run number and attempt."""
	m = re.search(r"VERSION_NUMBER=(%s*%s%s*)" % (EXPR, RUN, EXPR), text) or re.search(r"(%s*%s%s*)" % (EXPR, RUN, EXPR), text)
	if not m:
		return "?"
	v = m.group(1)
	v = re.sub(r"\$env:GITHUB_RUN_NUMBER|\$GITHUB_RUN_NUMBER|\$\{\{\s*github\.run_number\s*\}\}", "{run}", v)
	v = re.sub(r"\$env:GITHUB_RUN_ATTEMPT|\$GITHUB_RUN_ATTEMPT|\$\{\{\s*github\.run_attempt\s*\}\}", "{attempt}", v)
	return v


def main():
	if len(sys.argv) < 3:
		sys.exit(__doc__)
	base, head, wanted = sys.argv[1], sys.argv[2], sys.argv[3:]
	changed = [f for f in git("diff", "--name-only", f"{base}...{head}").splitlines() if f]
	print(f"Changed files ({len(changed)}):")
	for f in changed:
		print(f"  {f}")
	listed = git("ls-tree", "--name-only", head, ".github/workflows/").splitlines()
	if wanted:
		workflows = [w for w in listed if w.split("/")[-1] in wanted]
		missing = sorted(set(wanted) - {w.split("/")[-1] for w in workflows})
		if missing:
			print("Not found under .github/workflows: " + ", ".join(missing))
	else:
		workflows = [w for w in listed
			if "workflow_dispatch" in (t := git("show", f"{head}:{w}")) and push_paths(t)]
	print()
	for wf in sorted(workflows):
		text = git("show", f"{head}:{wf}")
		hits = [f for f in changed if matches(f, push_paths(text))]
		name = wf.split("/")[-1]
		flag = "DISPATCH" if hits else "skip"
		print(f"{flag:8} {name}  version={version_template(text)}")
		for f in hits[:10]:
			print(f"           {f}")
		if len(hits) > 10:
			print(f"           ... +{len(hits) - 10} more")


if __name__ == "__main__":
	main()
