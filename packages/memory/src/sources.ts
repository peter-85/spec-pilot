// Reads the project's history from GitHub: specs, merged PRs, review reports, closed issues.
// (Self-contained for now; can move into packages/github later.)

const API = "https://api.github.com";

async function gh(path: string, accept = "application/vnd.github+json") {
  const res = await fetch(`${API}${path}`, {
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API ${res.status} on ${path}: ${await res.text()}`);
  return accept.includes("raw") ? res.text() : res.json();
}

export type Spec = { number: number; path: string; url: string; markdown: string };
export type PullRequest = { number: number; title: string; url: string; body: string };
export type Review = { pr: number; url: string; body: string };
export type Issue = { number: number; title: string; url: string; body: string };

/** Spec files on the default branch: specs/issue-<n>.md */
export async function listSpecs(repo: string): Promise<Spec[]> {
  const files = ((await gh(`/repos/${repo}/contents/specs`)) ?? []) as any[];
  const specs: Spec[] = [];
  for (const f of files) {
    const m = /^issue-(\d+)\.md$/.exec(f.name);
    if (!m) continue;
    const markdown = (await gh(`/repos/${repo}/contents/${f.path}`, "application/vnd.github.raw+json")) as string;
    specs.push({ number: Number(m[1]), path: f.path, url: f.html_url, markdown });
  }
  return specs;
}

/** Merged pull requests with their descriptions. */
export async function listMergedPulls(repo: string): Promise<PullRequest[]> {
  const pulls = (await gh(`/repos/${repo}/pulls?state=closed&per_page=100`)) as any[];
  return pulls
    .filter((p) => p.merged_at && p.body)
    .map((p) => ({ number: p.number, title: p.title, url: p.html_url, body: p.body }));
}

/** SpecPilot review reports posted on a PR (comments starting with "## Review"). */
export async function listReviews(repo: string, pr: number): Promise<Review[]> {
  const comments = ((await gh(`/repos/${repo}/issues/${pr}/comments?per_page=100`)) ?? []) as any[];
  return comments
    .filter((c) => /^##\s*Review/m.test(c.body ?? ""))
    .map((c) => ({ pr, url: c.html_url, body: c.body }));
}

/** Closed issues (not pull requests). */
export async function listClosedIssues(repo: string): Promise<Issue[]> {
  const issues = (await gh(`/repos/${repo}/issues?state=closed&per_page=100`)) as any[];
  return issues
    .filter((i) => !i.pull_request && i.body)
    .map((i) => ({ number: i.number, title: i.title, url: i.html_url, body: i.body }));
}
