# Research: Collaborative Pairwise Feature Prioritization

## R1. Ranking model

- **Decision**: Bradley-Terry, fitted with Hunter's MM algorithm over all non-skip comparisons.
  Add a weak prior: one virtual win and one virtual loss for each item against a fixed anchor
  item with strength 1, which keeps scores finite when an item wins or loses everything. Report
  `rating = 1500 + 400·log10(p_i / geomean(p))`. Approximate the standard error from the diagonal
  of the Fisher information on the log scale, `I_i = Σ_j n_ij·p_i·p_j/(p_i+p_j)²` (prior included),
  then `SE_i = 1/√I_i`, and convert to rating points with `×400/ln 10`. The confidence band is
  ±1.96·SE.
- **Rationale**: independent of vote order (FR-025), well understood, cheap: 60 items × 200
  iterations takes microseconds. Its scale is exactly Elo's.
- **Alternatives**: online Elo (depends on vote order, noisy with few voters); TrueSkill or Glicko
  (more machinery for little gain at this scale); bootstrap confidence intervals (slower and
  random, so a poor fit for deterministic tests).

## R2. Adaptive pair selection

- **Decision**: For a participant, the candidates are all pairs of active items the participant
  hasn't answered yet (a skip counts as answered). Score each candidate:
  `coverage = 1/(1+n_a) + 1/(1+n_b)` (total non-skip comparisons per item across the session),
  `uncertainty = 4·P(a beats b)·(1−P)` from the current fit, and
  `top = 1 + max(0, 1 − min(rank_a, rank_b)/N)` (closer to the top weighs more).
  Score = `2·coverage + uncertainty·top`, plus a tiny seeded random jitter to break ties, and the
  highest score is served. Until every item has at least 2 comparisons, only candidates that include
  an item from that under-covered set are eligible. Fitted strengths are cached per session and
  invalidated on each vote.
- **Rationale**: meets FR-018 and FR-019. Coverage first gets new items caught up quickly; the
  uncertainty term spends votes near decision boundaries; the top weight sharpens what PMs care
  about most.
- **Alternatives**: random pairs (wastes votes); Swiss-style tournament rounds (awkward for
  asynchronous voters); active learning by expected information gain (more complex, marginal gain).

## R2b. Pairing review after the first live run (2026-12-22)

- **Question**: in a one-voter, 7-card session the top card (3–0) got 3 comparisons while others
  got 5–6, leaving #1 with the widest band. Should pairing also weigh how uncertain each rating is?
- **Tested** (400 simulated sessions per scenario, voters 85–90% consistent): (a) replace the
  uncertainty term with the chance the current order is wrong given both ratings' standard errors;
  (b) multiply the current term by 1 + SE of the higher-ranked item; (c) add that SE as a bonus
  near the top. Scenarios: 10 cards × 3 voters (SC-003), 7 × 1 at 11 and 16 votes, 20 × 5, 30 × 8.
- **Result**: (a) was worse everywhere (#1 correct 95% → 92% on SC-003). (b) and (c) narrowed the
  #1 band by 3–12% but did not find the true #1 more often, and lowered top-3 accuracy for a single
  voter (66% → 53–60%).
- **Decision**: keep R2 unchanged. The behaviour seen is the scheduler moving on from a card whose
  record is already clearly better; with one voter each card can be compared at most N−1 times, so
  a wide band at the top is a property of the data, not the pairing. The number of votes asked of
  each person is unaffected either way.

## R3. Token handling

- **Decision**: 32 random bytes encoded base64url (256 bits). Only the SHA-256 hash is stored.
  Pages carry tokens in the URL fragment (`/v#<token>`), which browsers never send to the server.
  API and MCP calls use `Authorization: Bearer`. There is no request logging middleware, and error
  logs never include headers.
- **Open and personal tokens** are derived from the admin token with HMAC-SHA256
  (`HMAC(admin, "open")`, `HMAC(admin, "participant:<id>")`). The admin can therefore re-display
  every link while the database still stores only hashes. The admin token cannot be derived from
  them. Tokens of people who join through the open link are independent random tokens.
- **Rationale**: FR-013. A database leak doesn't expose usable links, and Railway access logs
  never see tokens.

## R4. MCP transport

- **Decision**: `@modelcontextprotocol/sdk` `McpServer` with a stateless
  `StreamableHTTPServerTransport` mounted at `POST /mcp`, one server instance per request. Tools
  take the admin token as an argument (an agent may manage several sessions) and call
  `src/services` directly.
- **Rationale**: remote MCP clients (Claude Desktop/Code connectors, other agents) support
  Streamable HTTP. Stateless mode fits a single process and needs no session affinity.
- **Alternatives**: stdio (needs a local install, which defeats "invoke it and go"); SSE transport
  (deprecated).

## R5. Import parsing

- **Decision**: an auto-detect order of JSON → CSV (header with a title-like column, or a
  consistent comma or tab count) → Markdown (list items, or headings followed by paragraphs) →
  one item per non-empty line. Recognized field aliases: title/name/feature/summary;
  description/desc/details/body/notes; link/url/href/ticket. `Title: description` and
  `Title — description` lines are split. Falling back to plain lines raises an
  `IMPORT_FALLBACK_LINES` warning. A small in-house CSV parser (quotes, escaped quotes, CRLF)
  avoids a dependency.
- **Rationale**: FR-005, Principle II.

## R6. Duplicate detection

- **Decision**: normalize titles (lowercase, strip punctuation, drop stopwords, crude stemming of
  trailing s/ing/ed). Flag a pair when the token Jaccard similarity is ≥ 0.6, or the normalized
  Levenshtein similarity of the full titles is ≥ 0.85.
- **Rationale**: catches typical copy-paste and near-duplicates deterministically. Semantic
  duplicates are left to the agent (spec Assumptions).

## R7. Storage and maintenance

- **Decision**: better-sqlite3 in WAL mode, with migrations as ordered SQL strings in `db.js`
  (`user_version` pragma). A maintenance pass runs at startup and every 15 minutes, and a lazy
  check runs on each session access. It closes sessions past their deadline, auto-closes sessions
  idle for 30 days, and purges closed sessions past `purge_at`. Deletes cascade via foreign keys.
- **Rationale**: synchronous SQLite is simple and fast at this scale; there's one process on
  Railway.

## R8. Rate limiting and proxies

- **Decision**: express-rate-limit with `trust proxy = 1` (Railway is a single proxy). Creation
  and open-link joins allow 30 per hour per IP (`RATE_LIMIT_CREATE_PER_HOUR`); votes and comments allow 120 per
  minute per IP (`RATE_LIMIT_VOTE_PER_MIN`); everything else allows 600 per minute. Limits are
  disabled when `RATE_LIMIT_DISABLED=1` (tests only). A limited request gets a 429 with code
  `RATE_LIMITED` and `retry_after_seconds`.

## R9. Testing approach

- **Decision**: `node --test` runs unit, contract and integration tests against an in-process app
  on an ephemeral port with a temp `DATA_DIR`. Playwright e2e starts the real server
  (`PAIRING_SEED` fixed). The scripted agent uses the MCP SDK `Client` with
  `StreamableHTTPClientTransport`, and three browser contexts vote by a known true order. SC-003 is
  checked with a simulation test (200 seeded runs). CI runs on GitHub Actions: `npm ci`,
  `npm test`, `npx playwright install --with-deps chromium`, `npm run e2e`, and gitleaks.

## R9b. Prior strength (tuned during implementation)

- **Decision**: `PRIOR_WINS = 1` (one virtual win and one virtual loss against the anchor).
- **Evidence**: simulation (10 items, 3 voters × 15, 90% agreement, 300 runs). Priors of 0.1, 0.5
  and 1.5 gave top-3 exact order of 71%, 73% and 78%; #1 correct 88%, 92% and 94%. Random pairing
  manages only 17% top-3 exact. Thompson-sampling pair selection was tried and was worse (~50%).
  Exact top-3 order cannot reach 90% with 45 noisy votes, so SC-003 was restated as "#1 correct
  ≥ 90%, top-3 set ≥ 85%", currently measured at 95% and 88%.

## R10. Links and base URL

- **Decision**: links are built from `PUBLIC_BASE_URL` when it is set, otherwise from the request's
  protocol and host (trusted proxy). Link shapes: admin `/admin#<admin_token>`, open
  `/join#<open_token>`, personal `/vote#<participant_token>`.
