// Builds or refreshes the project memory for one repository.
//   node --env-file=.env src/index-repo.ts peter-85/to-do-app-node
// Only new or changed chunks are embedded; chunks whose source is gone are deleted.

import { createHash } from "node:crypto";
import { pool, toVector } from "./db.ts";
import { embed, EMBEDDING_MODEL } from "./embed.ts";
import {
  chunkIssue,
  chunkPull,
  chunkReview,
  chunkSpec,
  type Chunk,
} from "./chunk.ts";
import {
  listClosedIssues,
  listMergedPulls,
  listReviews,
  listSpecs,
} from "./sources.ts";

const repo = process.argv[2];
if (!repo?.includes("/")) {
  console.error("Usage: index-repo.ts <owner/repo>");
  process.exit(2);
}

// 1. Collect
const chunks: Chunk[] = [];
for (const spec of await listSpecs(repo)) chunks.push(...chunkSpec(repo, spec));
const pulls = await listMergedPulls(repo);
for (const pr of pulls) {
  chunks.push(...chunkPull(repo, pr));
  (await listReviews(repo, pr.number)).forEach((r, i) =>
    chunks.push(...chunkReview(repo, r, i, pr.issue)),
  );
}
for (const issue of await listClosedIssues(repo))
  chunks.push(...chunkIssue(repo, issue));

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

// 2. Find what changed since the last run
// A chunk also counts as changed if its date or topic is missing (rows from before those columns existed).
const { rows } = await pool.query<{ id: string; content_hash: string }>(
  "SELECT id, CASE WHEN source_date IS NULL THEN '' ELSE content_hash END AS content_hash FROM memory_chunks WHERE repo = $1",
  [repo],
);
const existing = new Map(rows.map((r) => [r.id, r.content_hash]));
const changed = chunks.filter((c) => existing.get(c.id) !== hash(c.content));
const currentIds = new Set(chunks.map((c) => c.id));
const removed = rows.map((r) => r.id).filter((id) => !currentIds.has(id));

// 3. Embed and store only what changed
const { vectors, tokens } = changed.length
  ? await embed(
      changed.map((c) => c.content),
      "document",
    )
  : { vectors: [], tokens: 0 };

for (const [i, c] of changed.entries()) {
  await pool.query(
    `INSERT INTO memory_chunks (id, repo, kind, ref, title, url, content, content_hash, embedding, source_date, topic, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
     ON CONFLICT (id) DO UPDATE SET
       kind = EXCLUDED.kind, ref = EXCLUDED.ref, title = EXCLUDED.title, url = EXCLUDED.url,
       content = EXCLUDED.content, content_hash = EXCLUDED.content_hash,
       embedding = EXCLUDED.embedding, source_date = EXCLUDED.source_date, topic = EXCLUDED.topic,
       updated_at = now()`,
    [
      c.id,
      repo,
      c.kind,
      c.ref,
      c.title,
      c.url,
      c.content,
      hash(c.content),
      toVector(vectors[i]),
      c.date,
      c.topic,
    ],
  );
}
if (removed.length)
  await pool.query("DELETE FROM memory_chunks WHERE id = ANY($1)", [removed]);

console.log({
  repo,
  model: EMBEDDING_MODEL,
  chunks: chunks.length,
  embedded: changed.length,
  unchanged: chunks.length - changed.length,
  removed: removed.length,
  tokens,
});
await pool.end();
