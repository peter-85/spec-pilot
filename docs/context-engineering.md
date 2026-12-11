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
| Merged pull requests | The PR description |
| Review reports | PR comments starting with `## Review` |
| Closed issues | The issue body |

Decisions get their own chunks because past decisions are the most useful memory for a new spec.

Each chunk starts with a short **contextual header** ("Past decision from Spec: #12 Due dates for
todos:") so it still makes sense when retrieved on its own.

Text longer than 4,000 characters is split into numbered parts at paragraph or line breaks, with a
400-character overlap, instead of being truncated. An early version truncated at 4,000 characters
and lost the end of two long PR descriptions.

## How it is stored and searched

- **Embeddings:** Voyage AI `voyage-4-large`, 1,024 dimensions, `input_type: document` for chunks
  and `query` for searches.
- **Storage:** PostgreSQL with the pgvector extension (0.8.1) on Prisma Postgres, in a separate
  database from the to-do app itself. HNSW index with cosine distance.
- **Search:** `1 - (embedding <=> query)` as similarity, ordered by distance, filtered by repo.
- **Change detection:** each chunk's SHA-256 content hash is stored. Re-indexing embeds only new or
  changed chunks and deletes chunks whose source is gone.
- **Rate limits:** embedding requests are batched (≤ 64 texts and ≤ ~8,000 estimated tokens per
  request) and retried with backoff on HTTP 429.

## Indexing runs

Target: `peter-85/to-do-app-node`.

| Run | Chunks | Embedded | Unchanged | Removed | Tokens |
|---|---|---|---|---|---|
| First index | 115 | 115 | 0 | 0 | 25,212 |
| After switching from truncation to splitting | 117 | 4 | 113 | 2 | 2,734 |

- **Chunks are small and focused:** about 220 tokens each on average. That was the goal: a search
  returns one specific decision or section, not a whole document.
- **Change detection works:** the second run re-embedded only the two long PRs that were previously
  truncated (now two parts each).
- **Indexing is cheap.** At Voyage's list price ($0.12 per million tokens) the first full index
  costs about $0.003, and in practice $0, since it comes out of Voyage's 200 million free tokens.
  That is less than the Haiku spec stage in the end-to-end run ($0.006, see
  [lessons-learned.md](lessons-learned.md)), and 10–20× less than one spec written with Sonnet
  ($0.03) or Opus ($0.07) (see [cost-report.md](cost-report.md)). Embedding cost is not a reason to
  hold back on what gets indexed.

## Retrieval measurements

Four queries, top 8 results each, no threshold. Three should find past work; one is deliberately
unrelated to set the noise floor.

| Query | Score range | Results |
|---|---|---|
| "due date format" | 0.476 – 0.523 | 8/8 from issue #12 (due dates): six individual Decisions, the Requirements section, and PR #14 that approved the spec |
| "what status code for a duplicate" | 0.380 – 0.462 | 8/8 from issue #3 (duplicate username returned 503, changed to 409): spec Requirements, Goal, three Decisions, the issue, PR #24 and PR #25 |
| "how are database errors reported" | 0.287 – 0.362 | 8/8 from issue #45 (auth middleware reported database errors as "Invalid token"): spec sections, two Decisions, the issue, PR #46 |
| "how to bake sourdough bread" (unrelated) | 0.187 – 0.236 | Build-script PRs (#16, #17, #21, #18), the test-suite PR #22, scattered spec sections |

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

**5. One topic can fill all the slots.** Every query returned 8/8 chunks from a single issue. For
"how are database errors reported" this likely hid issue #3, where a Prisma unique-constraint error
was also treated as a generic database failure.

## Decisions taken from the measurements

_Decided, not yet implemented: `search.ts` still uses the old 0.30 default._

- **Threshold 0.27, as a safety net only.** Just above the noise floor (0.236) and below the
  weakest relevant result (0.287). The previous default of 0.30 would have cut two relevant #45
  results.
- **Return the similarity score with every result**, so the agent can weigh it. If the best score
  is below ~0.35, memory is treated as weak context; strong matches (0.45+) are past decisions to
  respect.
- **Add dates** (merged / updated) to chunk headers and search results. When results conflict, the
  newest wins, and an approved spec's Decisions outrank PR descriptions.
- **At most 3 chunks per issue** in a result list, so one topic can't crowd out another.

## Limitations

- Four queries on one small repository (8 closed issues, 117 chunks). The numbers show the shape
  of the problem, not general thresholds.
- Scores depend on the embedding model; changing the model means re-measuring.
- Next measurement: run the full spec flow on ~5 new issues with and without memory, including a
  planted case ("duplicate todo title") where the right answer (409) only exists in past decisions.
