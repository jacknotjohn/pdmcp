// Draft-quality warnings and suggested questions (Principle III: warnings, never blockers).
import { SOFT, LIMITS } from './limits.js';

const STOPWORDS = new Set(
  'a an the and or of for to in on with by at from as is are be our your their my we us it its this that into via per new add support allow enable improve better'.split(
    ' ',
  ),
);

function stem(w) {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('es')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1);
  return w;
}

export function titleTokens(title) {
  return String(title)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .map(stem);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

export function similarity(titleA, titleB) {
  const ta = new Set(titleTokens(titleA));
  const tb = new Set(titleTokens(titleB));
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const union = ta.size + tb.size - inter;
  const jaccard = union ? inter / union : 0;
  const a = String(titleA).toLowerCase().trim();
  const b = String(titleB).toLowerCase().trim();
  const edit = 1 - levenshtein(a, b) / Math.max(a.length, b.length, 1);
  return { jaccard, edit };
}

/** Likely duplicate pairs by index: token Jaccard >= 0.6 or edit similarity >= 0.85 (research R6). */
export function findLikelyDuplicates(items) {
  const pairs = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const { jaccard, edit } = similarity(items[i].title, items[j].title);
      if (jaccard >= 0.6 || edit >= 0.85) pairs.push([i, j]);
    }
  }
  return pairs;
}

const w = (code, message, items = [], suggestion = undefined, severity = 'warning') => ({
  code,
  severity,
  message,
  items,
  ...(suggestion ? { suggestion } : {}),
});

const NOTE_TEXT = {
  TITLE_TRUNCATED: ['Title was longer than 80 characters and was shortened; the full text moved to the description.', 'Give it a shorter, recognizable title.'],
  DESCRIPTION_TRUNCATED: ['Description was longer than 500 characters and was shortened.', 'Trim it to the essentials, or link to the full spec.'],
  INVALID_LINK_DROPPED: ['Link was not a valid http(s) URL and was dropped.', 'Provide a full https:// link.'],
};

/**
 * Warnings about the cards themselves.
 * items: [{ ref, title, description }] where ref is a preview index or an item id.
 * notes: optional per-item note codes from normalization (parallel to items).
 */
export function itemWarnings(items, notes = []) {
  const out = [];
  for (const code of Object.keys(NOTE_TEXT)) {
    const refs = items.filter((_, i) => (notes[i] || []).includes(code)).map((it) => it.ref);
    if (refs.length) out.push(w(code, `${refs.length} card(s): ${NOTE_TEXT[code][0]}`, refs, NOTE_TEXT[code][1]));
  }
  for (const [i, j] of findLikelyDuplicates(items)) {
    out.push(
      w(
        'DUPLICATE_LIKELY',
        `"${items[i].title}" and "${items[j].title}" look like the same feature.`,
        [items[i].ref, items[j].ref],
        'Merge them, remove one, or reword them so voters can tell them apart.',
      ),
    );
  }
  const missing = items.filter((it) => !String(it.description || '').trim());
  if (missing.length) {
    out.push(
      w(
        'MISSING_DESCRIPTION',
        `${missing.length} card(s) have no description: ${missing.map((m) => `"${m.title}"`).join(', ')}.`,
        missing.map((m) => m.ref),
        'Add one or two sentences on what each is and who benefits, so voters are not guessing.',
      ),
    );
  }
  if (items.length > 0 && items.length < SOFT.fewItems) {
    out.push(w('FEW_ITEMS', `Only ${items.length} card(s). A short list may be quicker to rank in a discussion.`, [], undefined, 'info'));
  }
  if (items.length > SOFT.manyItems) {
    out.push(
      w(
        'MANY_ITEMS',
        `${items.length} cards is a lot to compare; rankings will need many votes to settle.`,
        [],
        'Consider pre-filtering to the 20-30 strongest candidates.',
      ),
    );
  }
  return out;
}

/** Warnings about session settings, audience and timing. */
export function sessionWarnings({ settings, itemCount, participantCount, status, openLinkEnabled, longSessionTarget = SOFT.longSessionTarget }) {
  const out = [];
  if (longSessionTarget !== null && settings.target > longSessionTarget) {
    out.push(
      w(
        'LONG_SESSION',
        `Each person is asked for ${settings.target} comparisons, which takes roughly ${Math.ceil(settings.target / 6)} minutes and risks drop-off.`,
        [],
        `Consider a target of ${Math.min(SOFT.longSessionTarget, Math.max(10, Math.round(itemCount * 1.5)))} or fewer.`,
      ),
    );
  }
  if (!settings.groups.length && !settings.groups_chosen) {
    out.push(
      w(
        'NO_GROUPS',
        'No groups are set, so results cannot be compared across teams (for example Engineering vs Sales).',
        [],
        'Add groups if you want to see where teams disagree, or set groups to [] to confirm one combined ranking.',
        'info',
      ),
    );
  }
  if (status !== 'closed' && participantCount === 0 && !openLinkEnabled) {
    out.push(w('NO_PARTICIPANTS', 'The open link is off and nobody has a personal link, so nobody can vote yet.', [], 'Add participants or enable the open link.'));
  }
  if (settings.deadline && Date.parse(settings.deadline) < Date.now() && status !== 'closed') {
    out.push(w('DEADLINE_PAST', 'The deadline is in the past; the session will close as soon as it is checked.', [], 'Move the deadline or remove it.'));
  }
  if (itemCount > LIMITS.maxItems || (status !== 'draft' && itemCount < LIMITS.minItems)) {
    // Not a warning per se; blocking errors are reported separately by validate.
  }
  return out;
}

/**
 * Questions an agent can relay to its PM, derived from warnings plus standing checks. Only asks
 * about what is still undecided; what is decided is listed in current_setup for the PM to check.
 */
export function suggestedQuestions(warnings, { status, hasParticipants, settings, standing = true } = {}) {
  const qs = [];
  const has = (c) => warnings.find((x) => x.code === c);
  const dup = warnings.filter((x) => x.code === 'DUPLICATE_LIKELY');
  for (const d of dup.slice(0, 3)) qs.push(`${d.message.replace(/ look like the same feature\.$/, '')}: are these the same feature, and should I merge them?`);
  if (has('MISSING_DESCRIPTION')) qs.push('Some cards have no description. Can you give me a sentence on each, or point me to where they are described?');
  if (has('TITLE_TRUNCATED')) qs.push('A few titles were too long. What short names would your team recognize for them?');
  if (has('LONG_SESSION')) qs.push(`${has('LONG_SESSION').suggestion} Is the longer session intentional?`);
  if (has('MANY_ITEMS')) qs.push('Should we narrow the list before asking people to compare everything?');
  if (standing && (status === 'draft' || status === undefined)) {
    if (has('NO_GROUPS')) qs.push('Do you want to compare groups (for example Engineering, Sales, Design), or is one combined ranking enough?');
    if (!hasParticipants) qs.push('Who should vote? Should I create personal links for named people, use one open link, or both?');
    if (!settings || (!settings.deadline && !settings.deadline_chosen)) qs.push('Should voting close automatically at a deadline, or will you close it yourself?');
  }
  return qs;
}
