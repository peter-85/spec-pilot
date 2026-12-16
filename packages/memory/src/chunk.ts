// Turns sources into chunks: one idea per chunk, each with a short header that says
// where it comes from (a "contextual header"), so a chunk still makes sense on its own.
// Text longer than MAX_CHARS is split into several parts at paragraph boundaries,
// with a small overlap, so nothing is lost.

import type { Issue, PullRequest, Review, Spec } from "./sources.ts";

export type Chunk = {
  id: string;
  kind: "spec" | "pr" | "review" | "issue";
  ref: number;
  title: string;
  url: string;
  date: string; // ISO date of the source (merged / closed / last committed)
  topic: number | null; // the issue this chunk belongs to, for grouping
  content: string;
};

const day = (iso: string) => iso.slice(0, 10); // 2026-11-02T10:15:00Z -> 2026-11-02

const MAX_CHARS = 4000; // one focused idea per chunk
const OVERLAP_CHARS = 400; // repeated at the start of the next part, so context isn't cut mid-thought

/** Splits text into parts of at most `max` characters, preferring paragraph breaks. */
export function splitText(
  text: string,
  max = MAX_CHARS,
  overlap = OVERLAP_CHARS,
): string[] {
  if (text.length <= max) return [text];

  const parts: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + max, text.length);
    if (end < text.length) {
      // Prefer to end at a paragraph break, then a line break, in the second half of the window.
      const window = text.slice(start, end);
      const breakAt = Math.max(
        window.lastIndexOf("\n\n"),
        window.lastIndexOf("\n"),
      );
      if (breakAt > max / 2) end = start + breakAt;
    }
    parts.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    // Start the next part a little before this one ended (the overlap),
    // moved forward to a line start so the part doesn't begin mid-sentence.
    let next = Math.max(end - overlap, start + 1);
    const lineStart = text.indexOf("\n", next);
    if (lineStart !== -1 && lineStart < end) next = lineStart + 1;
    start = next;
  }
  return parts.filter(Boolean);
}

/** Builds one chunk, or several numbered parts when the body is too long. */
function toChunks(
  base: Omit<Chunk, "content">,
  header: string,
  body: string,
): Chunk[] {
  const parts = splitText(body, MAX_CHARS - header.length - 20);
  if (parts.length === 1)
    return [{ ...base, content: `${header}\n\n${parts[0]}` }];
  return parts.map((part, i) => ({
    ...base,
    id: `${base.id}-part-${i + 1}`,
    title: `${base.title} (part ${i + 1}/${parts.length})`,
    content: `${header} (part ${i + 1} of ${parts.length})\n\n${part}`,
  }));
}

function sections(markdown: string): { heading: string; body: string }[] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((s) => {
      const [heading, ...rest] = s.split("\n");
      return { heading: heading.trim(), body: rest.join("\n").trim() };
    })
    .filter((s) => s.body && !/^_?none/i.test(s.body));
}

export function chunkSpec(repo: string, spec: Spec): Chunk[] {
  const title =
    /^#\s*(.+)$/m.exec(spec.markdown)?.[1] ?? `Spec #${spec.number}`;
  const chunks: Chunk[] = [];

  for (const { heading, body } of sections(spec.markdown)) {
    if (/^files likely affected$/i.test(heading)) continue; // code location: grep finds it better
    if (/^precedents from project memory$/i.test(heading)) continue; // copies of other memory; indexing it would echo them

    if (/^decisions$/i.test(heading)) {
      // One chunk per decision: the most valuable memory for future specs.
      const decisions = body
        .split(/\n(?=- \*\*)/)
        .map((d) => d.trim())
        .filter(Boolean);
      decisions.forEach((d, i) =>
        chunks.push(
          ...toChunks(
            {
              id: `${repo}#spec-${spec.number}-decision-${i + 1}`,
              kind: "spec",
              ref: spec.number,
              title: `${title} — decision ${i + 1}`,
              url: spec.url,
              date: spec.date,
              topic: spec.number,
            },
            `Past decision from ${title} (spec last updated ${day(spec.date)}):`,
            d,
          ),
        ),
      );
      continue;
    }

    chunks.push(
      ...toChunks(
        {
          id: `${repo}#spec-${spec.number}-${heading.toLowerCase().replace(/\W+/g, "-")}`,
          kind: "spec",
          ref: spec.number,
          title: `${title} — ${heading}`,
          url: spec.url,
          date: spec.date,
          topic: spec.number,
        },
        `${title}, section "${heading}" (spec last updated ${day(spec.date)}):`,
        body,
      ),
    );
  }
  return chunks;
}

export function chunkPull(repo: string, pr: PullRequest): Chunk[] {
  return toChunks(
    {
      id: `${repo}#pr-${pr.number}`,
      kind: "pr",
      ref: pr.number,
      title: `PR #${pr.number}: ${pr.title}`,
      url: pr.url,
      date: pr.date,
      topic: pr.issue ?? pr.number,
    },
    `Pull request #${pr.number} "${pr.title}", merged ${day(pr.date)}${pr.issue ? `, for issue #${pr.issue}` : ""}:`,
    pr.body,
  );
}

export function chunkReview(
  repo: string,
  review: Review,
  index: number,
  topic: number | null,
): Chunk[] {
  return toChunks(
    {
      id: `${repo}#review-${review.pr}-${index + 1}`,
      kind: "review",
      ref: review.pr,
      title: `Review of PR #${review.pr}`,
      url: review.url,
      date: review.date,
      topic: topic ?? review.pr,
    },
    `Code review findings on pull request #${review.pr}, posted ${day(review.date)}:`,
    review.body,
  );
}

export function chunkIssue(repo: string, issue: Issue): Chunk[] {
  return toChunks(
    {
      id: `${repo}#issue-${issue.number}`,
      kind: "issue",
      ref: issue.number,
      title: `Issue #${issue.number}: ${issue.title}`,
      url: issue.url,
      date: issue.date,
      topic: issue.number,
    },
    `Issue #${issue.number} "${issue.title}", closed ${day(issue.date)}:`,
    issue.body,
  );
}
