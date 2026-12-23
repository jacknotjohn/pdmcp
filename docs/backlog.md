# Backlog

PdMCP grows one exercise at a time. Every exercise uses the same pieces: a session, its
participants and its items, plus one exercise type behind a shared interface (see
`specs/001-pairwise-prioritization/contracts/exercise-interface.md`). Each item below becomes a
numbered Spec Kit feature when work starts.

## Next, in order

1. ~~Collaborative RICE scoring~~: shipped as feature 002 (`specs/002-rice-scoring`).
2. **Card stack-ranking.** Each stakeholder drags the whole list into their own order, and the
   service combines the orders into one ranking. Much of 001 should carry over: cards, import
   and warnings, links, groups, results, exports. A full ordering also contains every pairwise
   preference, so the Bradley-Terry fit could produce the combined ranking with confidence bands.
3. **The $100 method.** Each stakeholder splits a fixed budget, such as $100, across the cards.
   Results show the total and average allocation per card, how the money was spread, and the
   differences between groups.
4. **Method guide over MCP.** A tool that describes each exercise: what it is, how it works,
   pros and cons, when to use it, how long it takes, and how many people it needs. An agent can
   then recommend an exercise to its PM and explain the tradeoffs before setting one up.

## Later

- **Other product-management exercises beyond prioritization**, starting with organizing design
  sprints. These will need their own design round. They may not fit the "items + exercise type"
  model as it stands.

## Follow-ups from RICE (002)

- **Delphi-style second round.** After a first round, show each person the group's spread (not
  names) and let them revise, so outliers can explain or converge.
- **Group weighting.** Let the PM weight groups (for example Sales' Reach counts double) instead
  of every person counting equally.
- **Side-by-side comparison.** Compare a pairwise ranking and a RICE ranking of the same cards
  (sessions started from the same cards), and highlight where they disagree.

## Smaller items

- **Duplicate detection misses acronyms.** "Single sign-on (SSO)" and "SSO login" were not
  flagged as likely duplicates; the agent caught them itself (smoke test, 2026-12-22). Consider
  matching an acronym against its expansion (`SSO` against `single sign-on`).
