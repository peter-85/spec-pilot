// Semantic search over the project memory. Used by the MCP tool (step 2) and by the CLI below.

import { pool, toVector } from "./db.ts";
import { embed } from "./embed.ts";

export type MemoryHit = {
  kind: string;
  ref: number;
  title: string;
  url: string;
  content: string;
  similarity: number; // 1 = same meaning, 0 = unrelated
};

export async function searchMemory(
  repo: string,
  query: string,
  { limit = 5, minSimilarity = 0.3 } = {},
): Promise<MemoryHit[]> {
  const { vectors } = await embed([query], "query");
  const { rows } = await pool.query<MemoryHit>(
    `SELECT kind, ref, title, url, content, 1 - (embedding <=> $1) AS similarity
       FROM memory_chunks
      WHERE repo = $2
      ORDER BY embedding <=> $1
      LIMIT $3`,
    [toVector(vectors[0]), repo, limit],
  );
  return rows.filter((r) => r.similarity >= minSimilarity);
}

// CLI, for tuning:  node --env-file=.env src/search.ts peter-85/to-do-app-node "duplicate todo title"
if (process.argv[1]?.endsWith("search.ts")) {
  const [repo, ...words] = process.argv.slice(2);
  if (repo && words.length) {
    const hits = await searchMemory(repo, words.join(" "), { limit: 8, minSimilarity: 0 });
    for (const h of hits) {
      console.log(`${h.similarity.toFixed(3)}  [${h.kind} #${h.ref}] ${h.title}\n        ${h.url}`);
    }
    await pool.end();
  }
}
