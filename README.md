# PdMCP

Product-management exercises your AI agent can run for you, over MCP: collaborative feature
prioritization, by pairwise ranking or by RICE scoring.

**Rank features together, two at a time.** Stakeholders across a team repeatedly pick the more
important of two features. Their choices become a stack ranking with confidence bands, broken
down by team, plus the comments and reasons they gave.

It's built to be **set up by an AI agent**. A product manager hands their agent a PRD, a
spreadsheet or a messy list. The agent turns it into cards, checks duplicates and gaps with the
PM, publishes the session, shares the links, and later reads back the results and saves them
where the PM keeps records. PMs without an agent can do the same by hand in the browser.

**Or score them with RICE.** Each person estimates Reach, Impact, Confidence and Effort, or only
the factors they know (for example, engineering estimates Effort). Numbers you already have are
filled in, never guessed. Each card's score comes from the median estimates, and you see which
cards need more estimates and where people disagree. A contested report puts the reasoning of
high and low estimators side by side.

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

For RICE, setup asks at most three questions (who estimates what, the Effort unit, and which
values are already known); everything else has a sensible default. Exports add the contested
report (PDF or Markdown), and the PDF report includes a value-versus-effort chart.

## Run your own

```bash
docker build -t pdmcp .
docker run -p 3000:3000 -v pdmcp-data:/data pdmcp
```

Or `npm install && npm start` with Node.js 22+. Developing with an AI coding agent? Point it at
[`AGENTS.md`](AGENTS.md): architecture, tests, self-hosting and how to add new exercise types.

## Status

Shipped: pairwise prioritization (001) and collaborative RICE scoring (002). Next: see
[`docs/backlog.md`](docs/backlog.md). Built spec-first with
[GitHub Spec Kit](https://github.com/github/spec-kit); specs live in [`specs/`](specs/).

MIT licensed.
