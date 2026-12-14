// Semantic search over the project memory. Used by the MCP tool (step 2) and by the CLI below.
// Defaults come from the measurements in docs/context-engineering.md.

import { pool, toVector } from "./db.ts";
import { embed } from "./embed.ts";

// The MCP server imports everything from this one entry point.
export { formatForAgent, groupByTopic, strength } from "./format.ts";

export type MemoryHit = {
  kind: string;
  ref: number;
  topic: number | null; // the issue this chunk belongs to
  title: string;
  url: string;
  date: string | null; // "YYYY-MM-DD HH:MM" UTC of the source (merged / closed / last committed)
  content: string;
  similarity: number; // 1 = same meaning, 0 = unrelated
};

export type SearchOptions = {
  limit?: number; // results returned
  minSimilarity?: number; // noise floor measured at 0.236; borderline-relevant results from 0.241
  maxPerTopic?: number; // so one issue can't fill every slot
};

export async function searchMemory(
  repo: string,
  query: string,
  { limit = 5, minSimilarity = 0.25, maxPerTopic = 3 }: SearchOptions = {},
): Promise<MemoryHit[]> {
  const { vectors } = await embed([query], "query");
  // Fetch extra candidates, because the per-topic cap below throws some away.
  const { rows } = await pool.query<MemoryHit>(
    `SELECT kind, ref, topic, title, url, to_char(source_date AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS date, content,
            1 - (embedding <=> $1) AS similarity
       FROM memory_chunks
      WHERE repo = $2
      ORDER BY embedding <=> $1
      LIMIT $3`,
    [toVector(vectors[0]), repo, limit * 5],
  );

  const perTopic = new Map<number | string, number>();
  const hits: MemoryHit[] = [];
  for (const r of rows) {
    if (r.similarity < minSimilarity) break; // rows are sorted, so the rest are lower
    const key = r.topic ?? `${r.kind}-${r.ref}`;
    const seen = perTopic.get(key) ?? 0;
    if (seen >= maxPerTopic) continue;
    perTopic.set(key, seen + 1);
    hits.push(r);
    if (hits.length === limit) break;
  }
  return hits;
}

// CLI, for tuning:
//   pnpm memory:search peter-85/to-do-app-node "duplicate todo title"
//   pnpm memory:search peter-85/to-do-app-node "duplicate todo title" --all   (cap stays, no threshold)
//   pnpm memory:search peter-85/to-do-app-node "duplicate todo title" --raw   (no threshold, no cap)
if (process.argv[1]?.endsWith("search.ts")) {
  const args = process.argv.slice(2);
  const raw = args.includes("--raw"); // no threshold, no cap
  const all = args.includes("--all"); // cap stays, threshold off
  const [repo, ...words] = args.filter((a) => a !== "--raw" && a !== "--all");
  if (repo && words.length) {
    const hits = await searchMemory(
      repo,
      words.join(" "),
      raw
        ? { limit: 8, minSimilarity: 0, maxPerTopic: Infinity }
        : all
          ? { limit: 8, minSimilarity: 0 }
          : { limit: 8 },
    );
    if (!hits.length) console.log("No results above the threshold.");
    for (const h of hits) {
      const topic = h.topic && h.topic !== h.ref ? ` → issue #${h.topic}` : "";
      console.log(
        `${h.similarity.toFixed(3)}  ${h.date ?? "????-??-?? ??:??"}  [${h.kind} #${h.ref}${topic}] ${h.title}\n        ${h.url}`,
      );
    }
    await pool.end();
  }
}
