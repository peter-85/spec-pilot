---
name: write-spec
description: Turn a GitHub issue into an implementation spec saved in specs/. Use when asked to write, draft, or create a spec for an issue, e.g. "/write-spec 12".
---

# Write a spec from a GitHub issue

The argument is the issue number (e.g. `12`). If none is given, ask for it.

## Steps

1. **Find the repository.** Run `git remote get-url origin` and take the owner and repo from the URL.
2. **Read the issue** with the github-specpilot `get_issue` tool.
3. **Learn the project.** CLAUDE.md is already in context; do not re-read it. Read the README only if CLAUDE.md does not cover something the issue touches, and then only the relevant section.
4. **Check project memory.** Use the specpilot-memory `search_project_memory` tool with `repo` = `<owner>/<repo>` from step 1. See "Using project memory" below.
5. **Explore only the code the issue touches.** Start with Grep/Glob to locate it, then read just those files (or the relevant ranges). Skip areas the issue doesn't involve, e.g. skip the frontend for an API-only issue. Base the spec on the real code, not guesses.
6. **Write the spec** to `specs/issue-<number>.md` using the format below. If the file exists, ask before overwriting it.
7. **Report back**: the file path, the precedents you used (one line each), and a short list of the open questions, blocking ones first.

## Using project memory

Project memory holds this repository's past specs, decisions, merged PRs, review reports and closed issues. It tells you what was already decided, so the new spec stays consistent with it.

**Searching**

- List the topics the issue touches that a past decision could cover: status codes, error format, validation, naming, data model, tests. Search once per topic, usually 2–4 searches.
- Write each query as a plain, specific question, e.g. "what status code is returned when a unique value already exists", not keywords like "duplicate 409".
- For a topic that would change the API contract or the data model, search a second time with different wording and combine the results.
- If the tool says nothing matched, or memory is unavailable, continue without it and write "None found" in the Precedents section. Never invent a past decision.

**Weighing results**

- Every result has a score and a label. Strong (0.45+): a past decision to follow unless the issue says otherwise. Related (0.30–0.45): a precedent to consider. Weak (below 0.30): a hint only; don't base a requirement on it. The boundaries are rough: the same memory can score 0.42 or 0.47 depending on wording.
- A precedent from a different feature (e.g. duplicate usernames, when the issue is about duplicate todos) is a reason to propose the same answer, not a rule. Say that it is by analogy.

**When results conflict**, in this order:

1. An approved spec's Requirements and Decisions outrank PR descriptions and issue text.
2. Within one spec, Requirements are the final state; Decisions explain why. A decision that says it narrows or replaces another is the one that counts.
3. Otherwise the newest source wins, by date and time. Results are grouped by issue and listed oldest first, so the last entry in a group is the latest state.
4. If times are equal, the higher PR number is newer.

**Checking**

- Every claim taken from memory gets a link to its source. Before writing a claim, check that the result you cite actually says it. Don't merge two results into one claim.
- Memory describes the past; the code is the present. If the code you read in step 5 contradicts a precedent, the code is the truth: say so as an open question.

## Rules

- Requirements and acceptance criteria are specific and testable. Each is one clear sentence.
- Acceptance criteria should be checkable by an automated test where possible.
- In "Files likely affected", name only files you actually found.
- Follow the project's existing conventions and libraries (check CLAUDE.md).
- Keep scope tight. Put tempting extras in "Out of scope". Respect anything the issue marks as out of scope.
- Match the spec's length to the issue's size. A one-line fix gets a short spec.
- No implementation code in the spec.
- Never guess silently. Every decision the issue leaves open becomes an open question with a proposed answer and whether it blocks implementation. A question is blocking if a wrong guess would change the data model, API contract, validation, or tests.
- When a precedent answers an open question, still list the question, with the precedent as the proposed answer and its link.
- If the issue assumes functionality the code doesn't have, say so as an open question.
- Status is `draft` while any blocking question is open, otherwise `approved`.
- Do not change any code. This skill only writes the spec.

## Spec format

```md
# Spec: #<number> <issue title>

Status: draft
Issue: <issue URL>

## Goal

<One or two sentences.>

## Requirements

- <Specific, testable requirement>

## Acceptance criteria

- <Checkable criterion, ideally as a test>

## Files likely affected

- `<path>`: <what changes there>

## Out of scope

- <Item>

## Precedents from project memory

- <What was decided, in one sentence> ([spec #3, decision 1](link), <date>, <strong|related>)

_Or "None found" when memory had nothing relevant._

## Open questions

- **Q1:** <question>
  - Proposed: <answer, citing a precedent if one applies>
  - Blocking: yes | no

## Decisions

_None yet._
```
