# PdMCP

Product-management exercises your AI agent can run for you, over MCP. The first is collaborative
feature prioritization; collaborative RICE scoring is next.

**Rank features together, two at a time.** Stakeholders across a team repeatedly pick the more
important of two features. Their choices become a stack ranking with confidence bands, broken
down by team, plus the comments and reasons they gave.

It's built to be **set up by an AI agent**. A product manager hands their agent a PRD, a
spreadsheet or a messy list. The agent turns it into cards, checks duplicates and gaps with the
PM, publishes the session, shares the links, and later reads back the results and saves them
where the PM keeps records. PMs without an agent can do the same by hand in the browser.

## Use it with your agent

Add the MCP server (Streamable HTTP, no sign-in) to your agent, then ask it to "set up a
prioritization session for these features". The **Connect your agent** page on any running
instance has copy-paste config for Claude Code, Claude and other MCP clients, plus a starter
prompt.

```bash
claude mcp add --transport http pdmcp https://<your-instance>/mcp
```

Prefer plain HTTP? Everything is a REST API, documented at `/openapi.json`.

## How it works

1. **Cards.** One outcome-level feature per card. The import accepts JSON, CSV, Markdown or
   plain lines, and flags likely duplicates, missing descriptions and overly long sessions.
   These are warnings, never blockers.
2. **Compare.** Each person answers about 1.5× as many pairs as there are cards, on any device,
   with no accounts. Personal links or one open link (people pick their group). Pairs are chosen
   adaptively: every card gets coverage first, then votes go where the order is still uncertain,
   especially near the top.
3. **Rank.** A Bradley-Terry model (the statistics behind Elo) is fitted to all votes, so the
   result doesn't depend on vote order. Ratings center on 1500, with a 95% band, overall and
   per group.
4. **Keep your data.** Export a complete JSON bundle, a PDF report with charts, a Markdown report or
   a CSV (agents get a download link, so they save the file instead of copying it). Closed sessions
   are deleted from the hosted service after 30 days, or right away once you confirm the export.

## Run your own

```bash
docker build -t pdmcp .
docker run -p 3000:3000 -v pdmcp-data:/data pdmcp
```

Or `npm install && npm start` with Node.js 22+. Developing with an AI coding agent? Point it at
[`AGENTS.md`](AGENTS.md): architecture, tests, self-hosting and how to add new exercise types.

## Status

V1: pairwise prioritization. Next: collaborative RICE scoring. Built spec-first with
[GitHub Spec Kit](https://github.com/github/spec-kit); specs live in [`specs/`](specs/).

MIT licensed.
