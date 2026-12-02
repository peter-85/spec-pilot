// SpecPilot implement runner (Claude Agent SDK).
//
// Implements an approved spec in a checked-out target repo, non-interactively.
// It reuses skills/implement-from-spec/SKILL.md as its instructions, adds CI rules,
// and limits what the agent may do with canUseTool.
//
// Usage:
//   node agent/src/implement/run.ts --issue 12 --repo /path/to/to-do-app-node
//        [--model claude-sonnet-5-5] [--max-turns 60] [--max-budget 2]
//
// Model: --model if given, else the issue's `model:haiku|sonnet|opus` label
// (read from GitHub, needs GITHUB_TOKEN), else Sonnet. See model.ts.
//
// Writes into <repo>/.specpilot-out/:
//   plan.md, summary.md (or blocked.md) written by the agent
//   result.json with cost, turns, duration and outcome

import { query } from "@anthropic-ai/claude-agent-sdk";
import { getIssue } from "@spec-pilot/github";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pickModel } from "./model.ts";

const { values } = parseArgs({
  options: {
    issue: { type: "string" },
    repo: { type: "string" },
    model: { type: "string" }, // no default: falls back to the issue's model label
    "max-turns": { type: "string", default: "60" },
    "max-budget": { type: "string", default: "1" },
  },
});

const issue = Number(values.issue);
const repo = values.repo;
if (!issue || !repo) {
  console.error(
    "Usage: run.ts --issue <number> --repo <path> [--model ...] [--max-turns ...] [--max-budget ...]",
  );
  process.exit(2);
}

// Only ask GitHub for the labels when the flag doesn't decide the model.
const labels = values.model ? [] : (await getIssue(issue)).labels;
const { model, source: modelSource } = pickModel({
  flag: values.model,
  labels,
});
console.log(`Model: ${model} (from ${modelSource})`);

const outDir = join(repo, ".specpilot-out");
await mkdir(outDir, { recursive: true });

// The skill is the single source of truth for how SpecPilot implements a spec.
const skillFile = new URL(
  "../../../skills/implement-from-spec/SKILL.md",
  import.meta.url,
);
const skill = (await readFile(skillFile, "utf8")).replace(
  /^---[\s\S]*?---\s*/,
  "",
);

const ciRules = `
# Running in CI

You are running in GitHub Actions with no human present. These rules override the instructions above where they differ:

- Never ask questions or wait for approval.
- You are already on branch specpilot/issue-${issue} with a clean working tree. Do not create, switch, or reset branches.
- Instead of waiting for plan approval, write your plan to .specpilot-out/plan.md, then implement it.
- The test database is running and DATABASE_URL is set. Run the tests with \`npm test\`.
- Commit your work with clear messages. Never push.
- Do not change anything in specs/ or .github/.
- When done, write .specpilot-out/summary.md: what you changed, each acceptance criterion and how it is covered (a test name, or "manual check: ..."), and the final test result. It becomes the pull request description.
- If you cannot finish (the spec is wrong or incomplete, or tests still fail after three attempts), write the reason to .specpilot-out/blocked.md and stop.
`;

// Least privilege: file tools, plus a short list of shell commands.
const allowedTools = new Set([
  "Read",
  "Grep",
  "Glob",
  "Edit",
  "Write",
  "TodoWrite",
]);
const allowedCommands = [
  /^npm (test|ci)\b/,
  /^npm run [\w:-]+$/,
  /^npx prisma\b/,
  /^git (status|diff|log|add|commit)\b/,
];
const shellChaining = /[;&|`]|\$\(/;

async function canUseTool(toolName: string, input: Record<string, unknown>) {
  if (allowedTools.has(toolName))
    return { behavior: "allow" as const, updatedInput: input };

  if (toolName === "Bash") {
    const command = String(input.command ?? "").trim();
    if (
      !shellChaining.test(command) &&
      allowedCommands.some((re) => re.test(command))
    ) {
      return { behavior: "allow" as const, updatedInput: input };
    }
    return {
      behavior: "deny" as const,
      message: `Command not allowed in CI: ${command}`,
    };
  }

  return {
    behavior: "deny" as const,
    message: `Tool not allowed in CI: ${toolName}`,
  };
}

let result: any;
for await (const message of query({
  prompt: `Implement the approved spec for issue #${issue} (specs/issue-${issue}.md).`,
  options: {
    cwd: repo,
    model,
    maxTurns: Number(values["max-turns"]),
    maxBudgetUsd: Number(values["max-budget"]),
    settingSources: ["project"], // load the target repo's CLAUDE.md
    systemPrompt: {
      type: "preset",
      preset: "claude_code",
      append: `${skill}\n${ciRules}`,
    },
    canUseTool,
  },
})) {
  if (message.type === "assistant") {
    for (const block of message.message.content) {
      if (block.type === "tool_use")
        console.log(
          `→ ${block.name} ${JSON.stringify(block.input).slice(0, 120)}`,
        );
    }
  }
  if (message.type === "result") result = message;
}

const summary = {
  issue,
  model,
  model_source: modelSource, // flag | label | default
  outcome: result?.subtype ?? "no_result", // success | error_max_turns | error_max_budget_usd | ...
  is_error: result?.is_error ?? true,
  cost_usd: result?.total_cost_usd ?? null,
  turns: result?.num_turns ?? null,
  duration_s: result?.duration_ms
    ? Math.round(result.duration_ms / 1000)
    : null,
};
await writeFile(join(outDir, "result.json"), JSON.stringify(summary, null, 2));
console.log(summary);

if (summary.outcome !== "success" || summary.is_error) process.exit(1);
