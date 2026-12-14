// SpecPilot project memory as an MCP server (stdio).
// One tool: search_project_memory. Reads MEMORY_DATABASE_URL and VOYAGE_API_KEY from the environment.
// stdout is the MCP channel: log only with console.error.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { formatForAgent, searchMemory } from "@spec-pilot/memory";

const MIN_SIMILARITY = 0.25; // measured: noise up to 0.236 (docs/context-engineering.md)

const server = new McpServer({ name: "specpilot-memory", version: "0.1.0" });

server.registerTool(
  "search_project_memory",
  {
    title: "Search project memory",
    description:
      "Search this repository's past specs, decisions, merged PRs, review reports and closed issues by meaning. " +
      "Use it before writing a spec, once per topic the issue touches (e.g. 'status code for duplicates', " +
      "'date format validation'). Results are grouped by issue, oldest first within each issue, " +
      "each with a similarity score, date and link. Returns a 'no memory matched' message when nothing is relevant.",
    inputSchema: {
      repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/).describe("Repository as owner/name, e.g. peter-85/to-do-app-node"),
      query: z.string().min(3).describe("What you want to know, in plain words"),
      limit: z.number().int().min(1).max(10).default(6).describe("Maximum results (default 6)"),
    },
  },
  async ({ repo, query, limit }) => {
    try {
      const hits = await searchMemory(repo, query, { limit, minSimilarity: MIN_SIMILARITY, maxPerTopic: 3 });
      return { content: [{ type: "text", text: formatForAgent(query, hits, MIN_SIMILARITY) }] };
    } catch (err) {
      console.error("search_project_memory failed:", err);
      return {
        isError: true,
        content: [{ type: "text", text: `Project memory is unavailable (${(err as Error).message}). Continue without it and say so in the spec.` }],
      };
    }
  },
);

await server.connect(new StdioServerTransport());
console.error("specpilot-memory MCP server running on stdio");
