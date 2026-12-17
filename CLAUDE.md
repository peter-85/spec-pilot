# CLAUDE.md — SpecPilot

Context for Claude Code working in this repository. Read this before making changes.

## What this project is

SpecPilot turns GitHub issues into reviewed pull requests: issue → spec → plan → implementation → PR → AI review → human approval. It is a portfolio project, so code clarity and good documentation matter as much as features.

## Repository layout

- `agent/` — orchestration (spec writer, planner, implementer, reviewer) using the Claude Agent SDK
- `mcp-servers/github/` — MCP server exposing GitHub issue and PR tools; `dist/server.mjs` is its committed bundle
- `mcp-servers/memory/` — MCP server exposing `search_project_memory`; `dist/server.mjs` is its committed bundle
- `packages/github/` — shared GitHub REST client (`@spec-pilot/github`), used by the agent and the MCP server
- `packages/memory/` — project memory (`@spec-pilot/memory`): indexer and semantic search; `dist/index-repo.mjs` is the committed indexer bundle that other repositories' CI runs
- `skills/` — Claude Code skills used by the agents
- `agents/` — Claude Code subagents (`spec-reviewer` checks a branch against its spec)
- `dashboard/` — React + TypeScript (Vite) dashboard
- `docs/` — write-ups: model comparison, lessons learned, context engineering, cost routing
- `.claude-plugin/`, `.mcp.json` — packages the skills, subagents and MCP server as the `specpilot` Claude Code plugin

## Tech and conventions

- TypeScript everywhere, `strict` mode on. No `any` unless commented with a reason.
- Node.js 24+, pnpm workspaces.
- No build step in development: Node runs the `.ts` files directly by stripping types. So:
  - relative imports end in `.ts` (`import { x } from "./x.ts"`);
  - only erasable syntax — no enums, namespaces or constructor parameter properties (`erasableSyntaxOnly` enforces this);
  - workspace packages export their `.ts` source (`"exports": "./github.ts"`).
- Small, pure functions; keep side effects (API calls, file I/O, DB) at the edges.
- Validate external input (issues, API responses, tool arguments) with zod.
- GitHub API calls go through `packages/github` (`@spec-pilot/github`); don't call `fetch` against GitHub elsewhere.
- Every LLM call goes through `agent/src/llm/clients.ts` so tokens and cost are always logged. Never call the API directly elsewhere.
- Prompts live in `agent/prompts/*.md`, not inline in code.
- Tests: Vitest. New logic needs tests; bug fixes need a regression test.
- Commits: Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).

## Commands

```bash
pnpm install          # install all workspaces
pnpm test             # run every package's tests
pnpm typecheck        # tsc in every package

pnpm --filter @spec-pilot/agent spec <issue> [model] [--cache]   # write a spec to agent/specs/
pnpm --filter @spec-pilot/agent cost                             # regenerate docs/cost-report.md
pnpm --filter @spec-pilot/github-mcp-server start                # run the GitHub MCP server (stdio)
pnpm --filter @spec-pilot/github-mcp-server build                # bundle it to mcp-servers/github/dist/server.mjs
pnpm --filter @spec-pilot/mcp-memory build                       # bundle it to mcp-servers/memory/dist/server.mjs
pnpm --filter @spec-pilot/memory build                           # bundle the indexer to packages/memory/dist/index-repo.mjs
```

The only builds are the committed bundles, which run where there is no `node_modules`: the MCP servers inside the installed plugin, and the indexer in other repositories' CI. Whenever you change a bundle's source, run its build and commit the updated file:

- `mcp-servers/github/src/` or `packages/github/` → the GitHub MCP server
- `mcp-servers/memory/src/`, or `search.ts` / `format.ts` in `packages/memory/src/` → the memory MCP server
- `index-repo.ts`, `chunk.ts` or `sources.ts` in `packages/memory/src/` → the indexer
- `db.ts` or `embed.ts` in `packages/memory/src/` → both

There is no lint step yet.

To try the server in the MCP Inspector, put it with its `GITHUB_TOKEN` in a local `inspector.config.json` (gitignored, never commit it) and run `pnpm dlx @modelcontextprotocol/inspector --config inspector.config.json --server github`. Use `pnpm dlx`, not `npx`: npm refuses to run in this repo because `devEngines` requires pnpm.

## Spec format

Specs produced by the spec writer must use these sections, in this order:

1. **Goal** — one or two sentences
2. **Requirements** — numbered, testable statements
3. **Acceptance criteria** — what must be true for the change to be done
4. **Files likely affected**
5. **Out of scope**
6. **Open questions** — anything the issue left unclear (never guess silently)

## How to work in this repo

- For any non-trivial change, write or update a plan first and confirm it before editing code.
- Run `pnpm test` and `pnpm typecheck` before saying a task is done.
- Keep changes focused: one concern per commit and per PR.
- Update the relevant `docs/` file when behavior or results change.

## Do not

- Commit secrets, tokens, or `.env` files. Add new variables to `agent/.env.example`.
- Bypass the LLM client wrapper (cost logging would break).
- Merge or push to `main` directly; always work on a branch.
- Change guardrail limits (cost, files changed) without being asked.

## Environment variables

See `agent/.env.example`; the agent reads `agent/.env`. Current variables: `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`. Planned with the guardrails: `MAX_COST_PER_RUN_USD`, `MAX_FILES_CHANGED`.
