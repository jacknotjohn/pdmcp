# Research: Collaborative RICE scoring

## R1. Combining estimates

- **Decision**: per factor, the median of all estimates (each participant once; "don't know" is
  not an estimate). A locked known value replaces estimates for that factor. Score =
  Reach × Impact × Confidence ÷ Effort from those values. Quartiles use linear interpolation
  between order statistics (the common "type 7" definition), so they are deterministic and match
  spreadsheet `QUARTILE.INC`.
- **Rationale**: medians resist one wild guess and still work when different groups estimate
  different factors (grilling Q4). Computing per-person scores and taking their median fails as
  soon as factors are split by expertise.
- **Alternatives**: mean (outlier-sensitive); geometric mean for Effort (better for ratios but
  harder to explain); per-person RICE then median (breaks with split assignments).

## R2. Contested rules

- **Decision** (grilling Q18), on any factor with ≥ 3 estimates: Effort Q3 ÷ Q1 > 2.5; Reach or
  Impact Q3 − Q1 ≥ 2 steps, measuring on step positions (0.25 → 0, 0.5 → 1, 1 → 2, 2 → 3, 3 → 4);
  Confidence includes both 50% and 100%.
- **High and low sides**: estimators with a value ≥ Q3 are "high"; ≤ Q1 are "low" (an estimator
  can only be on one side of a contested factor, since Q1 < Q3 there). Each side lists the
  estimator's group, value and note.
- **Rationale**: interquartile spans ignore a single outlier, and steps (not raw ratios) match how
  people read the five-step scale.

## R3. Per-group scores

- **Decision**: a group's score uses that group's medians for the factors it estimated and the
  overall value for factors it did not (for example Sales under "Split by expertise" uses the
  overall Effort). Flags are computed per group the same way.
- **Rationale**: with split assignments a group cannot have a full score on its own; borrowing
  overall values keeps per-group rankings comparable and shows where a group's view of value
  differs.

## R4. Revisable answers

- **Decision**: an exercise may declare `revisable: true`. The voting service then upserts on
  (participant, task_key) instead of rejecting a second answer, and `GET /me/task?key=` returns a
  specific task with the participant's current answer. Pairwise stays non-revisable.
- **Alternatives**: a separate answers table (duplicates the response model for no gain).

## R5. Setup questions

- **Decision**: exercises may expose `setupQuestions(session, items)` returning up to three
  structured questions `{ id, question, why, options: [{ value, label, description, default }],
  answered }`. Session and validate responses include `setup_questions` (only unanswered ones;
  answered ones appear in `current_setup`). The plain-text `suggested_questions` also carry them,
  so agents that read only text still ask.
- **Answering**: each question maps to a setting; setting it (even to the default) marks it
  answered (`*_chosen`), like `groups_chosen` in 001.
- **Rationale**: the product owner asked that setup be easy for a PM to parse on the site or via an
  agent (grilling Q6/Q15).

## R6. Known values

- **Decision**: cards accept `known: { reach?, impact?, confidence?, effort?: { value, mode } }`
  with mode `locked` (default) or `suggested`. Stored in `items.data`. Locked factors are never
  asked; suggested ones are asked with the value pre-selected.
- **Alternatives**: a settings map keyed by item id (breaks for cards created in the same call).

## R7. Engineering group for "Split by expertise"

- **Decision**: the preset assigns Effort to the first group named Eng, Engineering or Engineers
  (case-insensitive) and Reach, Impact and Confidence to every other group. If there is no such
  group, the session warns (`RICE_NO_ENG_GROUP`) and asks which group estimates Effort; until
  answered, everyone estimates everything.

## R8. Copy cards

- **Decision**: `POST /sessions` accepts `copy_cards_from: <admin token of the source session>`;
  the active cards (title, description, link) are copied after any `items` given. Requiring the
  source admin token keeps the capability model: only the source's admin can read its cards.

## R9. Exports

- **Decision**: exercises may declare extra export formats. RICE adds `contested_markdown` and
  `contested_pdf`. The PDF report shows a horizontal score chart with a small spread strip per
  factor, a value-versus-effort scatter (value = R × I × C, Effort on a log scale), and a
  per-group score table. Download links (001) work for every format.
