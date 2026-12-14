# Contract compliance

Read this when the PR touches a published contract (HTTP API, RPC, GraphQL, events) whose drift would be a production incident, or in pre-change mode when someone plans to change one. It turns the contracts lens into a gate: responses, errors and evolution rules must match the authoritative spec, not just look almost right.

Skip it for internal-only endpoints (one caller, no published spec, no outside consumer), for spikes where no contract exists yet, and for purely additive changes to an unpublished draft no consumer has integrated against. The contracts lens still applies to those.

## Procedure

1. **Ground truth:** find the one canonical artifact per surface (OpenAPI/Swagger, GraphQL SDL, `.proto`, AsyncAPI, JSON Schema, or the code that generates the spec) and note its format and path. Generated clients and stubs are secondary evidence. Read the versioning, deprecation, auth and error-envelope conventions the spec or a sibling doc states.
2. **Classify the change:** additive, or breaking (field removed, type narrowed, enum restricted, status code changed, new required input). The "Breaking changes to a published contract" list in `contracts-and-dependencies.md` is the checklist.
3. **Implementation vs spec:** for every operation the change touches, compare path, method, parameters, request and response bodies, headers and errors with the spec. In pre-change mode, compare the plan with the spec instead.
4. **Consumers:** if codegen, fixtures or snapshot tests exist, say whether they must be regenerated or updated.
5. **Validators:** discover the repo's own checks from CI and scripts (`oasdiff`, `buf breaking`, `graphql-inspector`, a lint or snapshot step) and run or cite them. Don't assume a toolchain.
6. **Gate:** list what must happen before the merge: spec update, implementation fix, regenerated clients, migration or deprecation note. Each blocker is also a 🔴 finding in the review.

Never "fix" the spec to match a wrong implementation without naming which side is the authority. If no machine-readable spec exists, outline the minimal spec to create next (paths and types only), never invented detail.

## Output

Add this block to the chat report (other skills look for this exact name, so keep it in English):

```markdown
## Contract compliance report

### Scope
- **Contract artifact**: … (path / link)
- **Operations / types touched**: … (HTTP method + path, or schema type name)

### Delta vs contract
| Check | Expected (spec) | Found in change | Status |
|-------|-----------------|-----------------|--------|
| … | … | … | OK / FAIL / N/A |

### Breaking-change assessment
- **Verdict**: None / Potential / Confirmed breaking
- **Evidence**: …

### Required follow-ups
- [ ] Update spec first / in same PR
- [ ] Regenerate clients / types
- [ ] Add contract test or example
- [ ] Communicate deprecation (if applicable)

### AI / author acknowledgement
- I used the spec as source of truth: Yes / No — if No, explain risk acceptance
```

Fill the acknowledgement as a commitment, not a disclaimer: specific about what was verified, never "none" without having confirmed it.
