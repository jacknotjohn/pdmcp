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

## RICE variant (feature 002)

Same procedure with a RICE prompt ("set up a collaborative RICE scoring session for my product
council"). Pass criteria: it asks only the unanswered `setup_questions` (who estimates what,
Effort unit, known values) plus card-quality questions, never invents known values, publishes
only after you confirm, and after voting summarizes the scores, the needs-estimates and contested
cards (using the high vs low notes), and saves the exports including the contested report.

## Log

| Date | Model / client | Result | Notes |
|---|---|---|---|
| 2026-12-22 | Claude Code (VS Code), hosted instance | Pass, partly | Used a real 7-item backlog instead of the sample PRD, so duplicate and missing-description handling was not exercised. Confirmed cards, voters, groups and deadline before publishing; waited for the PM; published, shared a personal link, closed, summarized, exported json and markdown; left delete to the PM. Findings fixed in 001 tasks T049–T056: repeated questions about decided settings, no way to say "no groups", unmarked exact ties, target meaning unclear, thin markdown export, export only inline (agent had to retype the JSON). Pairing reviewed, kept (research R2b). Rerun with the sample PRD still to do. |
| 2026-12-22 | Claude Code (headless, `claude -p`), hosted instance, maintainer as PM | Pass | Sample PRD. Before creating anything it flagged both SSO cards as one feature, the bundled branding/domain card, the five missing descriptions, the over-long title, voters, groups and deadline; read back the setup and waited for "publish". After 4 voters (Eng, Sales, Design, Support) it closed, summarized ranking, group differences and reasons, saved json and pdf with curl from download links, and deleted the hosted copy only when told. It also noticed the votes were scripted and said so. Finding: the service's duplicate check missed "Single sign-on (SSO)" vs "SSO login" (backlog). |
| 2026-12-22 | Claude Code (headless, `claude -p`), local instance (RICE not yet deployed), maintainer as PM | Pass (RICE) | Sample PRD, RICE prompt. Asked the three RICE setup questions with defaults and no deadline/visibility questions; flagged the SSO duplicate, the bundled branding card (proposed a split) and five missing descriptions; warned that each factor would have only 3 estimators. Recorded split by expertise, person-weeks and a locked Reach from the PM's analytics, read the setup back and published on confirmation. After scripted votes from 6 people it closed, ranked by score, explained the contested Effort on Faster search from the high and low notes ("add an index" vs "new search service") and its effect on rank, called out Custom domain as needing an Effort estimate, and saved json, pdf, markdown, csv and both contested reports with curl. It offered to delete the hosted copy and waited for an answer. About $1.51 for three turns. |
