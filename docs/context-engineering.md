# Context engineering: project memory

SpecPilot writes specs from GitHub issues. Without memory, every spec starts from zero: the agent
doesn't know that a status code was already decided, or that an approach was tried and reverted.
Project memory gives the agent the repository's past decisions, retrieved by meaning, before it
writes a new spec.

This document records how the memory is built, what was measured, and what the measurements changed.
Related results are in [lessons-learned.md](lessons-learned.md) and [cost-report.md](cost-report.md).

## What goes into memory

The indexer (`packages/memory`) reads the target repository's history from the GitHub API:

| Source | What is kept |
|---|---|
| Specs (`specs/issue-<n>.md`) | One chunk per `##` section; **each Decision is its own chunk**. "Files likely affected" is skipped (grep finds code locations better). Empty sections ("None") are skipped too. |
| Merged pull requests | The PR description, linked to its issue ("Fixes #3" in the body or "(#3)" in the title) |
| Review reports | PR comments starting with `## Review` |
| Closed issues | The issue body |

Decisions get their own chunks because past decisions are the most useful memory for a new spec.

Each chunk starts with a short **contextual header** ("Past decision from Spec: #12 Due dates for
todos (spec last updated 2026-11-18):") so it still makes sense when retrieved on its own.

Every chunk also stores:
- **a date with time**: when the PR was merged, the issue closed, the review posted, or the spec
  file last committed;
- **a topic**: the issue it belongs to, so PR #24 and PR #25 are grouped with issue #3.

Example: spec #12 becomes 15 chunks: Goal, Requirements, Acceptance criteria, Out of scope, and
one chunk for each of its 11 Decisions.

Text longer than 4,000 characters is split into numbered parts at paragraph or line breaks, with a
400-character overlap, instead of being truncated. An early version truncated at 4,000 characters
and lost the end of two long PR descriptions.

## How it is stored and searched

- **Embeddings:** Voyage AI `voyage-4-large`, 1,024 dimensions, `input_type: document` for chunks
  and `query` for searches.
- **Storage:** PostgreSQL with the pgvector extension (0.8.1) on Prisma Postgres, in a separate
  database from the to-do app itself. HNSW index with cosine distance.
- **Search:** `1 - (embedding <=> query)` as similarity, ordered by distance, filtered by repo;
  then a similarity threshold and a cap of 3 chunks per issue (see below).
- **Change detection:** each chunk's SHA-256 content hash is stored. Re-indexing embeds only new or
  changed chunks and deletes chunks whose source is gone.
- **Rate limits:** embedding requests are batched (≤ 64 texts and ≤ ~8,000 estimated tokens per
  request) and retried with backoff on HTTP 429.

## Indexing runs

Target: `peter-85/to-do-app-node`.

The indexer runs in that repository's CI. It does a sparse checkout of spec-pilot's
`packages/memory/dist/` and runs the committed bundle, `index-repo.mjs`, with plain Node: no pnpm and
no `pnpm install`. The bundle includes its one dependency, `pg`, and reads `MEMORY_DATABASE_URL`,
`VOYAGE_API_KEY` and `GITHUB_TOKEN` from the environment.

| Run | Chunks | Embedded | Unchanged | Removed | Tokens |
|---|---|---|---|---|---|
| First index | 115 | 115 | 0 | 0 | 25,212 |
| After switching from truncation to splitting | 117 | 4 | 113 | 2 | 2,734 |
| After adding dates and topics to the headers | 117 | 117 | 0 | 0 | 27,438 |

- **Chunks are small and focused:** about 220–235 tokens each on average. That was the goal: a search
  returns one specific decision or section, not a whole document.
- **Change detection works:** the second run re-embedded only the two long PRs that were previously
  truncated (now two parts each). The third run re-embedded everything, as expected, because every
  header changed.
- **Indexing is cheap.** At Voyage's list price ($0.12 per million tokens) a full index costs about
  $0.003, and in practice $0, since it comes out of Voyage's 200 million free tokens. That is less
  than the Haiku spec stage in the end-to-end run ($0.006, see [lessons-learned.md](lessons-learned.md)),
  and 10–20× less than one spec written with Sonnet ($0.03) or Opus ($0.07) (see
  [cost-report.md](cost-report.md)). Embedding cost is not a reason to hold back on what gets indexed.

## Retrieval measurements

### Round 1: plain similarity

Four queries, top 8 results each, no threshold and no cap. Three should find past work; one is
deliberately unrelated to set the noise floor.

| Query | Score range | Results |
|---|---|---|
| "due date format" | 0.476 – 0.523 | 8/8 from issue #12 (due dates): six individual Decisions, the Requirements section, and PR #14 that approved the spec |
| "what status code for a duplicate" | 0.380 – 0.462 | 8/8 from issue #3 (duplicate username returned 503, changed to 409): spec Requirements, Goal, three Decisions, the issue, PR #24 and PR #25 |
| "how are database errors reported" | 0.287 – 0.362 | 8/8 from issue #45 (auth middleware reported database errors as "Invalid token"): spec sections, two Decisions, the issue, PR #46 |
| "how to bake sourdough bread" (unrelated) | 0.187 – 0.236 | Build-script PRs (#16, #17, #21, #18), the test-suite PR #22, scattered spec sections |

### Round 2: with the cap of 3 per issue

**"how are database errors reported"**, threshold off, cap on:

| Score | Source |
|---|---|
| 0.368, 0.319, 0.314 | Issue #45: decision 1, Requirements, the issue (the cap's 3 places) |
| 0.268 | Issue #3: spec Requirements (duplicate username wrongly reported as a 503) |
| 0.250 | Issue #5: PR #40 (routes returned HTML 500 errors) |
| 0.249, 0.241 | Issue #3: the issue, PR #25 |
| 0.248 | Issue #5: the issue |

With a threshold of 0.27, only the three #45 results remained. Issues #3 and #5 are about error
handling too: borderline relevant, and just above the noise floor.

**"what status code for a duplicate"**, threshold off, cap on:

| Score | Source |
|---|---|
| 0.469, 0.442, 0.433 | Issue #3: spec Requirements, decision 1, the issue |
| 0.351 | PR #22: API test suite |
| 0.335 | Issue #7: decision 8 |
| 0.295 | Issue #12: decision 4 |
| 0.282 | Issue #45: decision 1 |
| 0.277 | Issue #5: decision 4 |

Without the cap, all 8 results were issue #3. With it, PR #24 and PR #25 drop out (issue #3's
spec chunks score higher) and the free places show how status codes were chosen in five other
issues, which is more useful for a new spec than eight views of one issue.

## Findings

**1. Retrieval works by meaning, not by words.** "What status code for a duplicate" shares almost
no words with "Registering with an existing username returns 503", yet issue #3 filled all eight
results. A keyword search would not have found it.

**2. Splitting Decisions into separate chunks pays off.** For "due date format", six separate
Decisions of spec #12 came back individually. The agent gets the exact ruling, not a long section
with the answer buried in it.

**3. The margin between relevant and unrelated is small.** The weakest relevant result scored
0.287; the strongest unrelated result scored 0.236. A gap of about 0.05. Even the unrelated query
returns something: "bake bread" weakly matches "build script" (both are about making something).
General questions ("how are errors reported") score much lower than specific ones ("due date
format"), so no single threshold cleanly separates useful from useless.

**4. Memory contains reversals.** For the duplicate query, results included both
PR #24 "Revert 409 handling for duplicate usernames" and PR #25 "Return 409 when registering a
taken username". Similarity search finds what is *related*, not what is *current*. An agent that
reads only PR #24 would conclude the opposite of the truth.

**5. One topic can fill all the slots.** Every round-1 query returned 8/8 chunks from a single
issue. The cap of 3 per issue (round 2) opened the list to other issues.

**6. Dates alone weren't enough.** Issue #3, its spec, PR #24 and PR #25 all happened on
2026-11-23, so a date without a time couldn't order them. With times (UTC):

| Time | Source | What happened |
|---|---|---|
| 10:22 | PR #24 | 409 handling reverted |
| 10:28 | Spec #3 | last spec update |
| 10:43 | PR #25 | 409 re-added |
| 10:43 | Issue #3 | closed by PR #25 |

**7. Conflicts exist inside one spec, too.** Spec #12's decision Q8 says "any string that parses as
a date is accepted"; decision Q11 says "only ISO 8601 … this narrows Q8". As separate chunks, an
agent that retrieves Q8 without Q11 learns a rule that was replaced. The same spec's Requirements
section already states the final rule.

## Decisions taken from the measurements

_Status: search and the MCP tool are built. The write-spec rules below are not in the skill yet._

**Implemented in search:**

- **Threshold 0.25, as a safety net only.** Above the noise floor (0.236), and low enough to keep
  borderline results like issue #3 (0.268) and issue #5 (0.250). The margin over noise is only
  0.014, so the threshold is not the main filter.
- **At most 3 chunks per issue** in a result list.
- **Date and time, kind and issue with every result.**

**Implemented in the MCP tool (`search_project_memory`):**

- Results are **grouped by issue**, groups ordered by best score, entries **oldest first** inside
  each group, so the agent reads every issue as a timeline ending in its latest state.
- Every entry shows its **score and a strength label**: 0.45+ strong (a past decision to respect),
  0.30–0.45 related, below 0.30 weak hint.
- When nothing passes the threshold, the tool says so explicitly, so the agent doesn't invent a
  past decision.

**Left to the agent (write-spec skill), because it needs to understand the content:**

1. An approved spec's Requirements and Decisions outrank PR descriptions.
2. Within one spec, Requirements are the final state; Decisions explain why. A decision that says
   it narrows or replaces another is the one that counts.
3. Otherwise the newest source wins, by date and time.
4. If times are equal, the higher PR number is newer.

Search doesn't drop older results itself: an old decision that was never reversed is still valid,
and only reading the content shows whether a newer source replaces it.

## Limitations

- A handful of queries on one small repository (8 closed issues, 117 chunks). The numbers show the
  shape of the problem, not general thresholds.
- Scores depend on the embedding model; changing the model means re-measuring.
- Next measurement: run the full spec flow on ~5 new issues with and without memory, including a
  planted case ("duplicate todo title") where the right answer (409) only exists in past decisions.
