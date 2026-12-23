# Feature Specification: Collaborative RICE scoring

**Feature Branch**: `002-rice-scoring`

**Created**: 2026-12-22

**Status**: Draft

**Input**: Collaborative RICE scoring for PdMCP, the second exercise type. Decisions from the
grilling rounds with the product owner on 2026-12-22 (Q1–Q19), summarized in the requirements
below.

## User Scenarios & Testing *(mandatory)*

RICE scores a feature as Reach × Impact × Confidence ÷ Effort. In this exercise, stakeholders
estimate those factors for each card, and the service combines their estimates into a score,
a ranking, and a clear picture of where people disagree.

### User Story 1 - Agent sets up a RICE session with its PM in three questions (Priority: P1)

A PM asks their AI agent to run a RICE exercise on a list of features. The agent turns the
material into cards (as in 001) and asks the PM at most three setup questions: who scores which
factor (everyone scores everything, split by expertise, or custom), which unit Effort is in
(person-weeks or person-months), and whether any numbers are already known (for example Reach
from analytics). Everything else takes a default. The agent reads the full setup back so the PM
can correct it, then publishes only after the PM confirms.

**Why this priority**: Without setup there is no exercise, and a long configuration would lose
the PM (the product owner asked for a short, easily parsed setup).

**Independent Test**: Through the agent interface alone, create a "Split by expertise" session
with one pre-filled Reach value, read back the setup, and publish it.

**Acceptance Scenarios**:

1. **Given** a draft RICE session, **When** the agent asks for the setup questions, **Then** it
   gets at most three, each with plain-language options and the default marked.
2. **Given** the PM chose "Split by expertise" and groups Eng and Sales, **When** the setup is
   read back, **Then** it states that Eng estimates Effort and everyone else estimates Reach,
   Impact and Confidence.
3. **Given** the PM supplied a Reach value for one card, **When** it is saved as locked, **Then**
   nobody is asked for that card's Reach and the read-back lists it as known.
4. **Given** a setting the PM has not decided, **When** the session is validated, **Then** a
   suggested question covers only that undecided setting.

---

### User Story 2 - Stakeholder scores cards on a phone (Priority: P1)

A stakeholder opens their link, sees one card per screen and gives only the estimates their
group is assigned: Reach and Impact on a five-step scale, Confidence as 100, 80 or 50%, and
Effort as a number in the session's unit. They can answer "don't know" for any factor, add one
optional note on why, skip a card, and come back to change an answer until voting closes. They
never see other people's estimates.

**Why this priority**: Estimates are the exercise.

**Independent Test**: Join by personal link and by open link, score every card, revise one, skip
one, and confirm progress and saved values.

**Acceptance Scenarios**:

1. **Given** a participant in Eng under "Split by expertise", **When** a card is shown, **Then**
   only Effort is asked.
2. **Given** a card with a locked pre-filled factor, **When** it is shown, **Then** that factor is
   displayed as known and not asked.
3. **Given** a card with a "suggested" pre-filled factor, **When** it is shown, **Then** the value
   appears as a starting point the participant can change.
4. **Given** scale labels are enabled, **When** Reach or Impact is asked, **Then** the high,
   middle and low steps show the PM's labels (or the defaults), and the steps in between read as
   "between" their neighbors.
5. **Given** a participant has scored a card, **When** they return to it before closing, **Then**
   they can change their estimates and note.
6. **Given** the session has more than 15 cards, **When** the PM sets it up, **Then** they get a
   warning about length (never a block).

---

### User Story 3 - Agent reads RICE results and where people disagree (Priority: P1)

When voting ends, the agent closes the session and gets a ranking by RICE score with each
factor's middle value, spread and number of estimates; flags for cards that need estimates,
have thin data, or are contested; and the same per group. It summarizes for the PM, offers the
contested report, and saves the exports.

**Why this priority**: The result is why the PM ran the exercise; disagreement is the most useful
part of a collaborative estimate.

**Independent Test**: With known estimates, verify the scores, ranking, flags, per-group values
and exports.

**Acceptance Scenarios**:

1. **Given** estimates for every factor of a card, **When** results are computed, **Then** its
   score is Reach × Impact × Confidence ÷ Effort using each factor's median estimate.
2. **Given** a card where nobody estimated a factor, **When** results are computed, **Then** it
   has no score, is listed as "needs estimates", and a warning and suggested question name it.
3. **Given** a card with fewer than 3 estimates on a factor, **When** results are computed,
   **Then** its score is shown and marked "thin".
4. **Given** Effort estimates of 1, 1, 4 and 6 person-months for a card, **When** results are
   computed, **Then** the card is contested on Effort, with the spread by group.
5. **Given** contested cards, **When** the agent asks for the contested report, **Then** it gets,
   per contested factor, the spread by group and the notes from people who estimated high next to
   those who estimated low.
6. **Given** a closed session, **When** the admin exports, **Then** JSON, Markdown, CSV and PDF are
   available, and the PDF shows the ranking with factor spreads and a value-versus-effort chart.

---

### User Story 4 - PM runs RICE by hand in the browser (Priority: P2)

A PM without an agent picks "RICE scoring" on the creator page, pastes the cards, answers the
same three setup questions in a short form (with a collapsed "More options"), publishes, shares
links, watches progress, closes, and views and downloads the results and the contested report.

**Why this priority**: Secondary audience; reuses everything the agent path builds.

**Independent Test**: Run a full RICE session using only the browser.

**Acceptance Scenarios**:

1. **Given** the creator page, **When** the PM chooses RICE, **Then** the three setup questions
   appear and the rest sits under "More options".
2. **Given** a closed session with contested cards, **When** the PM opens results, **Then** a
   button downloads the contested report.

---

### User Story 5 - Start a session from another session's cards (Priority: P3)

A PM who ran pairwise prioritization wants a RICE pass over the same list (or the reverse). From
the old session, the agent (or the PM) starts a new draft session of the other exercise type
with the same cards.

**Why this priority**: Convenience; the cards can always be re-entered.

**Independent Test**: From a pairwise session, create a RICE draft with identical cards.

**Acceptance Scenarios**:

1. **Given** the admin of an existing session, **When** they start a new session from its cards,
   **Then** the new draft has the same active cards (titles, descriptions, links) and none of the
   votes, participants or settings.

---

### Edge Cases

- Everyone answers "don't know" on a factor for a card: the card needs estimates (no score).
- A card is added mid-session: participants who already finished see it as unscored.
- A card is removed: its estimates stop counting and it leaves the ranking.
- A participant's group has no assigned factors (for example a group not in the custom
  assignment): they are told there is nothing for them to score, and the PM gets a warning at setup.
- A group named in "Split by expertise" does not exist (no group called Eng or Engineering): the
  setup warns and asks the PM which group estimates Effort.
- Effort entered as zero, negative or not a number: rejected with a clear message.
- Median of an even number of estimates on the five-step scale falls between steps: the average of
  the two middle values is used as is.
- All pre-filled factors are locked for a card: participants only see it if a factor remains,
  otherwise it is shown as fully known and needs no estimates.
- The open link is used by someone who picks a group with no assigned factors: same as above.

## Requirements *(mandatory)*

### Functional Requirements

**Setup**

- **FR-201**: The system MUST offer RICE scoring as a second exercise type, selectable when a
  session is created, with one exercise type per session.
- **FR-202**: Setup MUST ask at most three questions, each with plain-language options and a
  marked default: (1) who scores what, with presets "Everyone scores everything" (default) and
  "Split by expertise" (the engineering group estimates Effort; everyone else estimates Reach,
  Impact and Confidence) plus a custom factor-to-groups assignment; (2) the Effort unit,
  person-weeks or person-months; (3) values already known.
- **FR-203**: Every other setting MUST take a default and be listed in the setup read-back, where
  the PM can correct it. Optional settings (scale labels, pre-fill details, results visibility,
  deadline, links) MUST be grouped as "More options" in the browser and MUST NOT be asked by
  default through the agent interface.
- **FR-204**: The PM or agent MUST be able to pre-fill any factor on any card. A pre-filled value
  MUST be locked by default (not asked) or, if chosen, "suggested" (shown as a starting value).
  The agent interface MUST state that agents never invent values.
- **FR-205**: Scale labels for Reach and Impact MUST be off by default. When enabled, the PM MAY
  name the high (3), middle (1) and low (0.25) steps; any unnamed step MUST use a default label;
  the steps 2 and 0.5 MUST read as "between" their neighbors.

**Scoring by participants**

- **FR-206**: Reach and Impact MUST be estimated on the steps 3, 2, 1, 0.5 and 0.25; Confidence on
  100%, 80% and 50%; Effort as a positive number in the session's unit. Every factor MUST allow
  "don't know".
- **FR-207**: A participant MUST be asked only the factors assigned to their group that are not
  locked, one card per screen, with one optional note per card, the ability to skip a card, a
  progress indicator, and the ability to revise answers until the session closes.
- **FR-208**: Participants MUST NOT see other participants' estimates while voting.
- **FR-209**: Participation MUST use the same no-account open link and personal links as 001, on
  a mobile-first page.
- **FR-210**: Sessions with more than 15 cards MUST produce a length warning, never a block.

**Results**

- **FR-211**: For each card and factor, the system MUST use the median of all estimates (each
  participant counting equally), or the locked value if pre-filled, and compute the score as
  Reach × Impact × Confidence ÷ Effort.
- **FR-212**: A card with a factor that has no estimate and no locked value MUST have no score,
  MUST be listed as "needs estimates", and MUST produce a warning and a suggested question.
- **FR-213**: A score where any estimated factor has fewer than 3 estimates MUST be marked "thin".
- **FR-214**: A card MUST be marked contested on a factor that has at least 3 estimates when: for
  Effort, the interquartile range spans more than 2.5× (upper quartile ÷ lower quartile > 2.5);
  for Reach or Impact, the interquartile range spans 2 or more scale steps; for Confidence, the
  estimates include both 50% and 100%. These thresholds MUST be documented with the results.
- **FR-215**: Results MUST rank cards by score and show, per card: each factor's median, spread
  (lowest, quartiles, highest), number of estimates and source (estimated, locked, suggested),
  the flags (needs estimates, thin, contested) and the score; the same per group; participation;
  and every note with author, group and time.
- **FR-216**: Each contested card MUST produce a warning and a suggested question naming the
  factor and which groups differ.
- **FR-217**: The system MUST provide a contested report, as Markdown and PDF and through the
  agent interface, giving for each contested card and factor: the spread by group, and the notes
  of participants who estimated high beside those who estimated low (with group and value). The
  service MUST NOT interpret the notes; the agent interface MUST instruct agents to summarize
  where opinions differ.
- **FR-218**: Exports MUST include a complete JSON bundle, a Markdown report, a CSV and a PDF
  report with a ranking chart showing each factor's spread, a value-versus-effort chart, and a
  per-group comparison. The 001 download links MUST work for every RICE export, including the
  contested report.

**Reuse and model**

- **FR-219**: The admin of any session MUST be able to start a new draft session, of either
  exercise type, from its active cards.
- **FR-220**: Limits, lifecycle (draft → open → closed, deadline, idle auto-close), adding and
  removing cards, purging, deletion, results visibility, download links and the setup read-back
  MUST behave as in 001.
- **FR-221**: RICE MUST be implemented behind the same exercise interface as pairwise and pass
  the shared exercise contract test, without changing pairwise behavior.

### Key Entities

- **RICE settings** (per session): factor assignment (preset or custom map of factor → groups),
  Effort unit, scale labels (enabled, high/middle/low for Reach and Impact).
- **Known value** (per card and factor): value and mode (locked or suggested).
- **RICE answer** (per participant and card): estimates for the asked factors (each a value or
  "don't know"), one optional note, time of last change.
- **RICE result** (per card, overall and per group): per factor the median, quartiles, range,
  count and source; flags; score; rank.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-201**: Through an agent, a PM can go from a feature list to a published RICE session
  answering no more than three setup questions.
- **SC-202**: A stakeholder can score a 10-card session on a phone in under 8 minutes.
- **SC-203**: For a session with known estimates, every card's score matches a hand calculation
  from the factor medians exactly, and every needs-estimates, thin and contested flag matches the
  documented rules.
- **SC-204**: In the contested report, every note from a contested card appears on the correct
  side (high or low) for each contested factor.
- **SC-205**: The end-to-end test (scripted agent over the agent interface, three browser voters
  in two groups, split by expertise with one pre-filled value) recovers the expected ranking and
  flags and completes the exports, on every run.
- **SC-206**: Pairwise sessions behave exactly as before (the 001 test suite passes unchanged).

## Assumptions

- "Engineering group" for the split-by-expertise preset means a group whose name is Eng,
  Engineering or Engineers (case-insensitive); otherwise the PM is asked which group it is.
- "High" and "low" estimators for the contested report are those at or above the upper quartile
  and at or below the lower quartile for that factor.
- Scale default labels: Reach 3 "nearly all users", 1 "some users", 0.25 "very few users"; Impact
  3 "massive", 1 "medium", 0.25 "minimal".
- People weigh equally regardless of group size; group weighting, a second Delphi-style round and
  a side-by-side comparison of pairwise and RICE rankings are in the backlog, not in this feature.
- The service makes no LLM calls (constitution II); summarizing notes is the agent's job.
