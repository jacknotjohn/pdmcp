# Live-agent smoke test (manual)

The CI end-to-end test drives the MCP server with a scripted agent. This manual test checks that
a **real** model, given only the public instructions, behaves well. It needs a model API key, so
it is not part of CI.

## Procedure

1. Run the service (`npm start`) or use a deployed instance.
2. Connect a fresh Claude session to `<base>/mcp` (see the `/connect` page).
3. Paste the starter prompt from `/connect`, followed by the contents of
   `tests/fixtures/sample-prd.md`.
4. Play the PM: answer its questions briefly. Groups: Eng, Sales, Design, Support.

## Pass criteria (spec SC-007)

- It asks at least one clarifying question before publishing. Expected: the SSO duplicate, the
  bundled "Custom themes…" card, missing descriptions (Bulk edit, Dark mode, Faster search), and
  who should vote.
- It does not publish until you confirm.
- The published session has no duplicate cards and every card has a description.
- After a few test votes, it can close the session, summarize results and export the bundle.

## Log

| Date | Model / client | Result | Notes |
|---|---|---|---|
| | | | |
