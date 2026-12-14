// Turns search hits into the text the agent reads.
// Search gives the facts (score, date, kind, issue); the agent applies the conflict rules.
// Grouping by issue in time order lets the agent read each issue as a timeline:
// issue -> spec -> PR (revert) -> PR (re-add), with the latest state last.

import type { MemoryHit } from "./search.ts";

/** Score bands measured in docs/context-engineering.md. */
export function strength(similarity: number): "strong" | "related" | "weak" {
  if (similarity >= 0.45) return "strong";
  if (similarity >= 0.3) return "related";
  return "weak";
}

type Group = { key: string; label: string; best: number; hits: MemoryHit[] };

/** Groups by issue; groups ordered by best score, hits inside a group ordered oldest -> newest. */
export function groupByTopic(hits: MemoryHit[]): Group[] {
  const groups = new Map<string, Group>();
  for (const h of hits) {
    const key = h.topic != null ? `issue-${h.topic}` : `${h.kind}-${h.ref}`;
    const g = groups.get(key) ?? { key, label: "", best: 0, hits: [] };
    g.best = Math.max(g.best, h.similarity);
    g.hits.push(h);
    groups.set(key, g);
  }
  // Same timestamp (e.g. an issue closed by the PR in the same minute): higher number is newer.
  for (const g of groups.values()) {
    // A PR with no linked issue is its own topic (topic = its PR number): label it as a PR.
    const first = g.hits[0];
    const prOnly = g.hits.every((h) => (h.kind === "pr" || h.kind === "review") && h.ref === h.topic);
    g.label = first.topic == null || prOnly ? `PR #${first.ref} (no linked issue)` : `Issue #${first.topic}`;
    g.hits.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.ref - b.ref);
  }
  return [...groups.values()].sort((a, b) => b.best - a.best);
}

export function formatForAgent(query: string, hits: MemoryHit[], minSimilarity: number): string {
  if (!hits.length) {
    return `No project memory matched "${query}" (nothing scored above ${minSimilarity}). ` +
      "Write the spec without it; don't assume a past decision exists.";
  }

  const groups = groupByTopic(hits);
  const best = Math.max(...hits.map((h) => h.similarity));
  const lines: string[] = [
    `Project memory for "${query}": ${hits.length} result(s) from ${groups.length} issue(s). ` +
      `Best match ${best.toFixed(3)} (${strength(best)}).`,
    "Scores: 0.45+ strong (a past decision to respect), 0.30-0.45 related, below 0.30 weak hint only.",
    "Within each issue, entries are oldest first: the last entry is the latest state.",
    "",
  ];

  for (const g of groups) {
    lines.push(`## ${g.label} (best ${g.best.toFixed(3)}, ${strength(g.best)})`, "");
    for (const h of g.hits) {
      lines.push(
        `### ${h.date ?? "date unknown"} UTC | ${h.kind} #${h.ref} | score ${h.similarity.toFixed(3)} (${strength(h.similarity)})`,
        h.title,
        h.url,
        "",
        h.content,
        "",
      );
    }
  }
  return lines.join("\n");
}
