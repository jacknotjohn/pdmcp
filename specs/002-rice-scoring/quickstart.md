# Quickstart: validating RICE scoring

1. `npm test` — unit (scoring and contested rules), contract (both exercise types), integration
   (RICE REST flow, copy cards, revisions, exports).
2. `npm run e2e` — includes `tests/e2e/rice-loop.spec.js`: a scripted MCP agent creates a
   "Split by expertise" session with one locked Reach, three browser voters in Eng and Sales score
   the cards, and the test checks the ranking, a contested card with high and low notes, a
   "needs estimates" card, and the json, pdf and contested exports.
3. Manual: create a RICE session at `/create`, answer the three questions, vote on a phone-sized
   window, close, and open the contested report.
4. Live agent: follow `docs/smoke-test.md` with a RICE prompt and log the run.
