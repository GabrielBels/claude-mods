# Retrieval and RAG evals

A retrieval eval asks: for each question, does the system put the right documents near the top? It is a
deterministic test over a golden set, run by the project's own test suite against a real index, not a
`claude plugin eval` case. When the system also generates an answer from what it retrieved, the generation step is
graded with the rubric method of `SKILL.md`, using the same golden set.

## Contents

1. Golden-set record
2. Metrics
3. Building the golden set
4. Protocol
5. Running and reporting
6. Pitfalls

## 1. Golden-set record

One JSON file holds the corpus and the questions. Every field below has a consumer; leave out the ones no eval
reads yet, except `id`, `question` and `expected`.

```json
{
  "description": "What the set covers, where its documents and questions come from, and how they were screened.",
  "documents": [
    {"id": "mem-017", "content": "We pinned the payments client to v3 because v4 drops idempotency keys.",
     "tags": ["payments", "dependencies"], "source": "real-dev1"}
  ],
  "queries": [
    {"id": "q-042",
     "question": "Why is the payments client pinned to v3?",
     "expected": ["mem-017"],
     "relevance": {"mem-017": 3, "mem-031": 1},
     "keywords": ["v3", "idempotency"],
     "reference_answer": "Version 4 of the client drops idempotency keys, so the team pinned version 3.",
     "category": "direct_fact",
     "phrasing": "paraphrase",
     "source": "real-dev1",
     "split": "holdout"}
  ]
}
```

| Field | Required | What reads it |
|---|---|---|
| `id` | yes | Every report and the paired comparison, which lists the queries a mode loses |
| `question` | yes | The search, exactly as a user or agent would type it |
| `expected` | yes | Every ranking metric: ids of the relevant documents, best first. `[]` marks a question the corpus cannot answer |
| `relevance` | no | nDCG: graded relevance per document, 3 exact answer, 2 strong, 1 partial. Without it every `expected` id counts 1 |
| `keywords` | no | Two checks: each keyword appears in an `expected` document (`--check`, which catches a wrong `expected`), and keyword coverage of a generated answer (a generation grader) |
| `reference_answer` | no | Generation evals: the judge compares the generated answer with it |
| `category` | no | Slices by question type: `direct_fact`, `multi_hop`, `comparison`, `temporal`, `no_answer`. `no_answer` questions (with `expected: []`) are what tests a score threshold |
| `phrasing` | no | Slices by how the question is worded: `identifier` (names an exact term such as `INC-2350` or `billing_ledger_v2`) or `paraphrase` (meaning only). Hybrid and keyword search help the first and can hurt the second |
| `source` | no | Slices by origin, such as `synthetic` or `real-<where>`. A gain on synthetic questions alone is not evidence |
| `split` | no | `tune` or `holdout`: tune only on `tune`, quote only `holdout` |

Keep `expected` and `keywords` apart: a keyword list cannot drive ranking metrics, because many documents can
contain the same words. A record with only `question`, `keywords`, `reference_answer` and `category` serves a
generation eval but cannot measure retrieval.

## 2. Metrics

Compute them with `scripts/retrieval_metrics.py` (section 5), not by hand. `k` is the number of results the system
actually hands on: the default search limit, or the number of chunks put in the prompt.

| Metric | Per query | Read it as |
|---|---|---|
| hit@k | 1 when any relevant document is in the top k | Did the user get at least one right result? The headline when each question has one relevant document |
| recall@k | relevant documents in the top k ÷ all relevant documents | Did the context get everything it needs? Same as hit@k with one relevant document; the headline for multi-hop questions |
| precision@k | relevant documents in the top k ÷ k | How much noise goes into the context. With one relevant document it caps at 1/k, so compare it only between modes, never against 1 |
| MRR@k | 1 ÷ rank of the first relevant document, 0 beyond k | Is the right document first? Moves with every rank change, so it separates modes that tie on hit@k |
| nDCG@k | discounted gain of the ranking ÷ the best possible ranking | Ranking quality with graded relevance; needs `relevance` to mean more than MRR |
| latency p50 / p95 | per-query time, after a warm-up | Cost of the mode. Report p95, not only the mean |
| abstain / keep | share of `no_answer` questions whose top score is at or below the threshold / share of answered questions whose first relevant document scores above it | Whether a score cut ("skip results scoring ≤ 0") drops off-topic results without dropping right ones. Needs `scores` in the runs and `--threshold` |

For a RAG answer, add generation graders with the rubric method: the answer is supported by the retrieved
documents (faithfulness), agrees with `reference_answer` (correctness), covers the `keywords`, and says it does not
know on `no_answer` questions instead of inventing.

## 3. Building the golden set

- **Prefer real questions over real documents.** A set written by the person who built the search matches that
  person's heuristics. Queries the implementer wrote for an identifier-matching rule all named identifiers; real
  queries mostly did not. The people who write questions should not know how the search works.
- **Use the real corpus as distractors.** Near-duplicate distractors written to show off a feature (the same text
  with another ticket number) inflate the gain of the mode built for them.
- **Mix phrasings and categories on purpose**, and record them, so a gain on one slice cannot hide a loss on
  another.
- **Size:** at least 100 answerable questions for a number you will act on. On 25 questions one query moves hit@k
  by 0.04, which is noise.
- **Check the set before the first run** with `retrieval_metrics.py golden-set.json --check`: every `expected`
  id exists, every keyword appears in an expected document (errors), and no question has 80% or more of its words
  in its document (warnings). A question written by someone who was reading the document copies it, and a copied
  question does not just inflate the scores, it biases the comparison: in one set, 38 of 110 questions written by
  agents that saw the memory copied it, and vector-only search beat hybrid (MRR@10 0.926 vs 0.906); with those
  questions rewritten blind, hybrid matched vector-only (0.884 vs 0.880).
- **Rewrite copied questions blind, then verify them.** Give the writer the question alone, not the document: ask
  for the question a person who half-remembers the topic would type, keeping any identifier the question names.
  Then have a separate pass check, with the document, that the rewrite still asks the same thing; drop or revert
  the ones that drift (a "memory leak" about leaked data became a RAM leak).
- **Add questions the corpus cannot answer** whenever the system or its instructions use a score threshold or
  must say "nothing found". Write them without seeing the corpus, then show each one, with the five closest
  documents and without their scores, to a checker that drops any a document answers. About a quarter as many as
  the answerable questions is enough to read an abstain rate.

### Real data

Real documents (a knowledge base, tickets, memories) make the best set and carry the most risk:

1. Take only data from the context the system serves. Never another client's or another project's data, even when
   the same export holds it.
2. Screen in three passes: the system's own redactor, then an agent pass for names of people and customers,
   credentials, internal hosts and server names, then a regex scan for URLs, IP addresses, host names, e-mail
   addresses and user paths.
3. Drop a record that fails any pass instead of anonymizing it. Replacing a name breaks the link between the
   question and its document, and the surrounding text often still identifies it.
4. Show the owner the screened set and get approval before committing it. Keep the raw export out of the
   repository and delete every working copy (dumps, chunks, generator scripts) when done.
5. Mark `source` on every document and question.

## 4. Protocol

- **Write what "better" means before the first run**, as a rule with numbers: "turn reranking on when its MRR@10 is
  above hybrid's and its hit@5 is not lower, on the holdout half". Encode it in a test that ties the shipped
  default to the measured result, so the default cannot drift from the evidence.
- **Give every rule a margin that one question cannot cross.** "Not lower" with no margin lets a single question
  decide: a rule that hybrid candidates rerank no worse than vector-only ones failed on one question in 55. State
  the margin in questions of the paired result ("loses on at least 3 more questions than it wins") or as a
  difference larger than one question's share.
- **Have the test check every rule and report all failures at once**, instead of stopping at the first assertion,
  so one run shows the whole picture.
- **Compare stages inside the pipeline, not only alone.** When a later stage (a reranker) reorders the candidates
  an earlier one produced, the question is whether the earlier choice still matters under it: compare the reranker
  over hybrid candidates with the reranker over vector-only candidates, not only hybrid with vector-only.
- **Test a score threshold the instructions rely on**, on both sides: the abstain rate on `no_answer` questions and
  the keep rate on answered ones. Pick the cut on `tune` and quote `holdout`: a cut at 0 kept 94% of right answers on
  one half and 83% on the other.
- **Compare modes on the same questions, never across sets.** Real questions scored higher than synthetic ones for
  every mode; that says the sets differ, not that a mode improved. Within one set, a mode that scores below the
  baseline lost, whatever the absolute number.
- **Split before you look.** Sort the questions by a stable key, assign alternating ones to `tune` and `holdout`,
  change the system only after reading `tune`, and quote `holdout`.
- **Read the paired result, not only the means.** Two modes with equal MRR can trade wins and losses on different
  questions; `--compare` lists the questions the new mode loses, which are where to look.
- **Rule out nondeterminism before reading a one-query change.** Approximate indexes (IVFFlat, HNSW) and score ties
  can reorder results between runs: fix the index parameters, break ties by id, and run twice to confirm a change.
- **Measure latency on realistic content.** A cross-encoder reranking 20 candidates took 50 ms on short synthetic
  texts and 475 ms on real memories. Warm the model up first and report p50 and p95.
- **Check the query plan at production scale.** A golden set of a few hundred documents cannot show that a query
  stopped using its index. A window over the vector distance (`ROW_NUMBER() OVER (ORDER BY distance, created_at)`)
  made every hybrid search scan and sort the whole table, 122 ms at 100,000 rows, with identical quality metrics.
  When a change touches the retrieval query or its index, load synthetic rows up to the size production will reach
  into an isolated namespace, run `EXPLAIN ANALYZE`, and confirm the index serves the nearest-neighbour step. After
  a fix, rerun the golden set: its quality metrics must not move.
- **Weigh what a default costs to run, not only what it gains.** Put the operating limits in the rule next to the
  quality bar: a model to download (size, from where, who can reach it), the first call against the caller's
  timeout (an agent's shell command stops at about 2 minutes), and the behaviour offline. An asset the default needs
  is installed by an explicit step, never fetched inside the call it speeds up.
- **Report the first-run numbers even after the method changes**, with what changed and why. A result that only
  holds after the third design is a different claim than one that held on the first.
- **Mark superseded numbers as superseded** where a reviewer reads them (decision log, pull request): a reviewer
  judged a default on 25 synthetic queries and 45 ms from an early entry after a real-data run had replaced them.
  Keep the old entry, add "superseded by" and the run that replaced it, and lead with the current numbers.
- **Isolate the eval data**: load it into its own namespace (team, tenant, schema) and remove it after the run.

## 5. Running and reporting

Check the set first:

```bash
python3 -I <skill-dir>/scripts/retrieval_metrics.py golden-set.json --check
```

Have the project's test write one JSONL line per question and mode when an environment variable names a file, so
the same run feeds its own assertions and the script. `scores` is optional: the reranker's or the search's score per
`ranked` entry, needed for `--threshold`.

```json
{"query": "q-042", "mode": "rerank", "ranked": ["mem-017", "mem-031", "mem-002"], "scores": [6.1, 0.4, -3.2], "latency_ms": 38.4}
```

Then score it:

```bash
python3 -I <skill-dir>/scripts/retrieval_metrics.py golden-set.json runs.jsonl --k 5 \
  --by phrasing --by source --by category --split holdout --compare vector hybrid --threshold 0
```

It prints, per slice, a row per mode with n, hit@k, recall@k, precision@k, MRR@k, nDCG@k and latency, and the
paired comparison. Questions with an empty `expected` are counted apart and left out of the ranking metrics. A
document id repeated within the top k of `ranked` (several chunks of one document) counts once, at its first
position, and results below k never count; to score chunks, put chunk ids in both `ranked` and `expected`. Two
lines for the same mode and question are an error, so write repeated runs under different mode names
(`hybrid-run1`, `hybrid-run2`).

Report to the user, in order: the pre-registered rule and whether it held on the holdout half; the table for all
questions; the slices where a mode lost; the questions it lost; latency; the size of each slice. A slice with fewer
than 20 questions gets its count next to every number.

## 6. Pitfalls

- A golden set the implementer wrote, with no real questions.
- Comparing a mode's score on one set with another mode's score on another set.
- Calling a one-question margin a gain.
- Tuning and quoting on the same questions.
- Precision@k read against 1 when each question has one relevant document.
- Latency measured on short synthetic text, or without a warm-up.
- Real records anonymized instead of dropped, or committed before the owner saw them.
- A shipped default that no test ties to the measured rule.
- Questions written while reading the document, kept without the `--check` overlap warning being looked at.
- A rule with no margin, so one question decides it.
- A score threshold in a skill or prompt that no `no_answer` question ever tested.
- Quality metrics taken as proof that a query change is safe, with no query plan at production size.
- A default that downloads what it needs during the call it speeds up.
- Earlier runs' numbers left unmarked next to the current ones.
