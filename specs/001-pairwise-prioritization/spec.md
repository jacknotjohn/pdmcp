# Feature Specification: Collaborative Pairwise Feature Prioritization

**Feature Branch**: `001-pairwise-prioritization`

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Collaborative pairwise feature prioritization: a PM's AI agent (primary) or the PM by hand sets up a session where stakeholders compare features two at a time; the system turns choices into a stack ranking." (Full description and decisions captured in the grilling session of 2026-12-21; summarized below.)

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Agent sets up a session with its PM (Priority: P1)

A product manager tells their AI agent "set up a prioritization session with my team for these
features", pointing it at whatever material they have (a PRD, a spreadsheet export, a bulleted
list). The agent reads the published card template, converts the material into cards, and sends
them to the service as a draft. The service answers with a normalized preview, warnings (likely
duplicates, missing descriptions, overlong titles, a long session) and suggested questions. The
agent takes those questions back to the PM, revises the draft, sets groups and the per-person
target, and publishes. It receives an admin link, an open voting link and, if asked, personal
links for named stakeholders, which it hands to the PM.

**Why this priority**: Agent-driven setup is the product's reason to exist; without it nothing
else is reachable for the primary user.

**Independent Test**: Using only the agent interface, import a messy list, receive the expected
warnings, revise, publish, and get working links.

**Acceptance Scenarios**:

1. **Given** a list containing two near-identical features and three features without
   descriptions, **When** the agent imports it, **Then** the response contains a normalized card
   preview, a duplicate warning naming both items, a missing-description warning naming the three
   items, at least one suggested question, and nothing is saved.
2. **Given** a draft with a per-person target of 80, **When** the agent validates it, **Then** a
   long-session warning suggests a lower target and the draft can still be published unchanged.
3. **Given** a draft with 2 items or 61 items, **When** the agent tries to publish, **Then** the
   request is rejected with a message stating the 3–60 item limit.
4. **Given** a valid draft, **When** the agent publishes it, **Then** it receives an admin link,
   an open voting link, and any personal links it requested, each with an unguessable token.

---

### User Story 2 - Stakeholder votes on pairs (Priority: P1)

A stakeholder opens their link on a phone or laptop. With an open link they enter their name and
pick their group; a personal link takes them straight in. They see two feature cards, expand
descriptions if needed, and choose one or skip. They can comment on either card and add an
optional "why" for their choice. A progress bar shows how close they are to the target; when they
reach it they see a done screen and may keep going.

**Why this priority**: Without votes there is no ranking; stakeholder time is the scarce resource.

**Independent Test**: Open a published session's link, complete the target number of
comparisons using only the keyboard, and confirm each vote, comment and reason is recorded.

**Acceptance Scenarios**:

1. **Given** an open link and a session with groups Eng and Sales, **When** a stakeholder enters
   a name and picks Sales, **Then** their votes are attributed to that name and group.
2. **Given** a pair on screen, **When** the stakeholder presses ←, → or S, **Then** A, B or Skip
   is recorded and the next pair appears.
3. **Given** a stakeholder who has compared a pair, **When** later pairs are served, **Then**
   the same pair is never shown to them again.
4. **Given** the target is reached, **When** the stakeholder chooses to keep going, **Then**
   more pairs are served until no unseen pairs remain.
5. **Given** a closed session, **When** a stakeholder opens their link, **Then** they see that
   voting has ended (and the results, if the creator enabled that).

---

### User Story 3 - Agent reads results and exports them to the PM's system (Priority: P1)

While voting runs, the agent checks status and participation. When the PM is satisfied, the agent
closes the session, reads the results (overall ranking with confidence, rankings per group, skip
counts, comments and reasons), summarizes them for the PM, and saves the export bundle in the PM's
own system. It then confirms the export so the hosted copy is deleted.

**Why this priority**: The ranking and the reasons are the deliverable; data ownership is a core
promise.

**Independent Test**: For a session with seeded votes from a known true order, read results and
the export, and confirm the ranking matches and the export is complete.

**Acceptance Scenarios**:

1. **Given** votes from 3 stakeholders consistent with a known order, **When** results are read,
   **Then** the overall ranking matches that order and each item has a score and confidence band.
2. **Given** participants in two groups, **When** results are read, **Then** a ranking per group
   is included alongside the overall ranking.
3. **Given** a closed session, **When** the agent requests the export, **Then** it receives a JSON
   bundle with every item, participant, vote, comment, reason and result, plus Markdown and CSV
   renderings.
4. **Given** an exported session, **When** the admin confirms the export, **Then** the session is
   deleted and its links stop working.

---

### User Story 4 - Landing page routes visitors (Priority: P2)

A visitor arrives at the site and sees three equal choices, each listing the same tradeoffs
(setup time, effort, where the data is hosted and for how long, what they need, and who it suits)
so they can pick the one that fits: "Set up via the prioritization agent", which opens a
Connect-your-agent page (service address for agent tools, one-line configuration snippets for
common agent clients, and a copy-paste starter prompt); "Create a session by hand", which opens the
creator UI; and "Do it yourself", which goes straight to the public source repository.

**Why this priority**: It is the front door, but the core loop works without it.

**Independent Test**: Load the landing page and follow each of the three paths.

**Acceptance Scenarios**:

1. **Given** the landing page, **When** the visitor chooses "Do it yourself", **Then** they are
   sent to the public source repository.
2. **Given** the Connect-your-agent page, **When** the visitor copies a configuration snippet and
   the starter prompt, **Then** pasting them into a supported agent client lets the agent run
   User Story 1.

---

### User Story 5 - PM sets up and runs a session by hand (Priority: P2)

A PM without an agent chooses "Create a session by hand", pastes a feature list into a box, sees
the same preview and warnings, sets the title, groups and target, publishes, copies links, watches
participation, adds or removes items, closes the session, and views or downloads the results.

**Why this priority**: Secondary audience; it reuses everything built for the agent.

**Independent Test**: Run a full session using only the browser creator UI.

**Acceptance Scenarios**:

1. **Given** a pasted bulleted list, **When** the PM previews it, **Then** the same warnings an
   agent would receive are shown, and the PM can publish without fixing them.
2. **Given** an open session, **When** the PM adds a new item, **Then** it appears in stakeholders'
   pairs soon after and in the results once compared.

---

### User Story 6 - Session changes and lifecycle (Priority: P3)

The admin adds or removes items mid-session, sets or changes a deadline, closes manually, or
deletes the session. Sessions that are idle for 30 days close automatically; closed sessions are
purged 30 days after closing.

**Why this priority**: Important for real use but not needed to prove the core loop.

**Independent Test**: Manipulate a session's items and lifecycle and observe results and access.

**Acceptance Scenarios**:

1. **Given** an item with recorded comparisons, **When** the admin removes it, **Then** those
   comparisons no longer affect the results.
2. **Given** a deadline in the past, **When** a stakeholder tries to vote, **Then** the session is
   closed and the vote is refused.
3. **Given** a session closed 30 days ago, **When** purge runs, **Then** the session and all its
   data are gone.

### Edge Cases

- A stakeholder has seen every possible pair: they are told they have finished all comparisons.
- An item nobody understands: high skip counts are reported per item in results.
- Two stakeholders on the open link enter the same name: they are kept as separate participants.
- An item is added late and has few comparisons: it is prioritized for pairing and its confidence
  band is shown as wide.
- A session receives no votes: results report zero participation and no ranking, not an error.
- Votes are perfectly circular (A>B, B>C, C>A): the ranking reflects near-equal scores with wide
  confidence bands.
- An item is unanimously preferred over everything: its score stays finite and it ranks first.
- A participant opens their link in two tabs: both tabs serve valid pairs and no duplicate pair is
  recorded twice.
- Import text in an unrecognized shape: each non-empty line becomes a card title, with a warning.
- An invalid or deleted token: a clear "this link is not valid" page, without revealing whether
  the session ever existed.
- Rate limit exceeded: a clear message stating when to retry.

## Requirements *(mandatory)*

### Functional Requirements

**Agent interface & templates**

- **FR-001**: The system MUST expose every capability through a documented machine interface and
  through a standard agent-tool interface (MCP) whose tools mirror it.
- **FR-002**: Tool descriptions MUST instruct agents to confirm the feature list, audience and
  groups with their PM before publishing.
- **FR-003**: The system MUST publish a card template: a machine-readable schema, a filled
  example, a CSV template, and authoring guidance (one outcome-level feature per card, split
  bundles, titles ≤ 80 characters).
- **FR-004**: The system MUST NOT call any AI model; converting source material and summarizing
  results is the calling agent's responsibility.

**Import & drafts**

- **FR-005**: The system MUST accept imports as structured data, CSV, Markdown or bulleted lists,
  or one-item-per-line text, and return a normalized preview with warnings without saving.
- **FR-006**: A card MUST have a title (≤ 80 characters) and MAY have a description (≤ 500
  characters, plain text, links allowed) and a link. Overlong titles are flagged and truncated
  in the preview, not rejected.
- **FR-007**: New sessions MUST start as drafts that are not visible to stakeholders.
- **FR-008**: Validating a draft MUST return structured warnings (code, message, affected items)
  for likely duplicates, missing descriptions, overlong titles, and long sessions or high targets,
  plus suggested questions an agent can put to its PM.
- **FR-009**: Warnings MUST NOT prevent publishing. Only hard limits reject: 3–60 items, up to 100
  participants, rate limits, malformed input. Rejections MUST say what to change.
- **FR-010**: The creator MUST be able to set a title, an optional list of groups, a per-person
  comparison target (default about 1.5 × the item count, with a warning above 40), results
  visibility (admin only by default, or participants after close) and an optional deadline.

**Access**

- **FR-011**: Creating a session MUST return an admin link; no accounts exist for creators or
  stakeholders.
- **FR-012**: The admin MUST be able to enable an open link and create personal links for named
  participants with an optional preset group.
- **FR-013**: All links MUST carry unguessable tokens (at least 128 bits of randomness), and
  tokens MUST NOT appear in logs.
- **FR-014**: The system MUST apply per-client rate limits to session creation and voting.

**Voting**

- **FR-015**: Open-link stakeholders MUST enter a name and, if groups exist, pick one before voting.
- **FR-016**: The voting page MUST show two cards with expandable descriptions and offer choose A,
  choose B and Skip, with keyboard shortcuts ←, → and S, and work on phone-sized screens.
- **FR-017**: Stakeholders MUST be able to leave an optional comment on any card and an optional
  reason after a choice; both are free text and visible only to the admin.
- **FR-018**: The system MUST never serve the same pair to the same stakeholder twice.
- **FR-019**: Pair selection MUST first ensure every item gets compared, then favor pairs whose
  relative order is most uncertain, weighting the top of the ranking.
- **FR-020**: The voting page MUST show progress toward the target, a done screen when it is
  reached, and the option to keep going.

**Lifecycle**

- **FR-021**: Sessions MUST move draft → open → closed. Closing MUST happen manually, at the
  deadline, or automatically after 30 days without activity; results freeze on close.
- **FR-022**: The admin MUST be able to add items to and remove items from an open session; removed
  items' comparisons MUST be excluded from results, and new items MUST be prioritized for pairing.
- **FR-023**: The admin MUST be able to delete a session at any time.

**Results & data ownership**

- **FR-024**: Results MUST include status, participation per person, an overall ranking with a
  score on a familiar rating scale (centered near 1500) and a confidence band per item,
  rankings per group, skip counts per item, and all comments and reasons with author and time.
- **FR-025**: The ranking MUST NOT depend on the order in which votes arrived, and all votes MUST
  weigh equally.
- **FR-026**: The admin MUST be able to export at any time a complete JSON bundle (items,
  participants, votes, comments, reasons, results, settings), a Markdown report, a CSV and a PDF
  report. The Markdown report MUST include session details (dates, deadline, close reason,
  settings), the rankings, participation, reasons, comments and every card's description and
  link. The PDF report MUST show the same charts as the web results (ranking with confidence
  bands, a per-group comparison, participation) plus the same text.
- **FR-026a**: An agent MUST be able to save any export as a file without reproducing its
  contents: the service MUST offer a download link that works without the admin token for 15
  minutes and stops working if the session is deleted.
- **FR-027**: Closed sessions MUST be purged 30 days after closing, or immediately when the admin
  confirms export. Responses MUST state when a session will be purged.
- **FR-028**: The system MUST be self-hostable with a single documented container command.

**Site & repository**

- **FR-029**: The landing page MUST offer three equal options: "Set up via the prioritization
  agent" (to a Connect-your-agent page with connection details, configuration snippets for common
  agent clients and a starter prompt), "Create a session by hand" (to the creator UI) and "Do it
  yourself" (to the public repository). Each option MUST state the same tradeoffs: setup time,
  the visitor's effort, where data is hosted and for how long, what they need, and who it suits.
- **FR-030**: The creator UI MUST cover import with warnings, settings, publishing, copying links,
  participation, adding and removing items, closing, and viewing and exporting results, and MUST
  NOT offer anything the machine interface cannot do.
- **FR-031**: The repository MUST include an instructions file for developers' AI agents covering
  architecture, running, testing, self-hosting and adding an exercise type.
- **FR-032**: The domain MUST be modeled as Session → Participants → Items → one exercise type, so
  that further exercise types (collaborative RICE next) can be added without changing the others.

**From the first live-agent run (2026-12-22)**

- **FR-033**: Agent-facing session responses MUST list what is already decided in plain language
  (`current_setup`: cards, groups, voters and links, per-person target, deadline, results
  visibility), so the agent can read it back and the PM can correct it. Suggested questions MUST
  only cover what is still undecided.
- **FR-034**: The creator MUST be able to record "no groups" and "no deadline" as deliberate
  choices; after that the service MUST NOT warn or ask about them again.
- **FR-035**: Items with exactly equal ratings MUST share a rank and be marked as tied in results
  and exports; the tie-break order for display MUST be documented.
- **FR-036**: The per-person target MUST be described everywhere as a suggested minimum, not a cap:
  people may keep going, and extra answers only add evidence.

### Key Entities

- **Session**: one collaborative exercise; title, exercise type (pairwise), status (draft, open,
  closed), settings (groups, target, results visibility, deadline), timestamps, purge date, admin
  and open-link tokens.
- **Item**: a feature card in a session; title, description, link, active or removed.
- **Participant**: a stakeholder in a session; display name, optional group, personal token,
  joined via open or personal link.
- **Comparison**: one participant's answer to one pair; the two items, choice (A, B or skip),
  optional reason, time.
- **Item comment**: free text one participant left on one item, with time.
- **Result**: derived ranking (overall and per group) with scores, confidence bands, comparison
  and skip counts.
- **Export bundle**: self-contained snapshot of all of the above.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An agent can go from raw feature material to shareable links in at most 5
  interactions with the service (template, import, create, revise, publish).
- **SC-002**: A stakeholder can complete a 15-comparison session in under 3 minutes on a phone.
- **SC-003**: In simulated sessions with 10 items, 3 voters and the default target, where voters
  agree with a known order 90% of the time, the true #1 item ranks first in at least 90% of runs
  and the true top 3 make up the ranked top 3 in at least 85% of runs. (Revised during
  implementation: exact top-3 order is capped near 78% by how little evidence 45 noisy votes carry.)
- **SC-004**: 100% of quality issues seeded in the acceptance test (duplicates, missing
  descriptions, long session) are reported as warnings, and none blocks publishing.
- **SC-005**: An export bundle alone is enough to reconstruct the full results, with no data loss.
- **SC-006**: A developer can self-host the service from the repository instructions in under 10
  minutes.
- **SC-007**: In a live trial, an AI agent given only the Connect-your-agent instructions and a
  sample PRD asks its PM at least one clarifying question and creates a clean session.

## Assumptions

- Sessions are small-team exercises (≤ 60 items, ≤ 100 participants); no organization-wide scale.
- Anyone holding a link has its powers; sharing links responsibly is the creator's job.
- Duplicate detection uses simple text similarity; it will miss semantic duplicates, which the
  agent is better placed to catch.
- No notifications are sent by the service; the agent or PM distributes links.
- Results polling is sufficient; no push notifications or webhooks in this feature.
- Out of scope: collaborative RICE (feature 002), webhooks, a hosted AI agent (possible future paid
  option), accounts, and direct writes to third-party storage.
- Public name: **PdMCP** (decided 2026-12-22). A few internal identifiers keep the earlier name
  "productprioritization" so existing data and exports stay valid: the database file name, the
  export bundle's `format` id and the Railway project name.
