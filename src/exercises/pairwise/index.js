// Pairwise ranking exercise: stakeholders pick the more important of two cards.
import { invalid } from '../../lib/errors.js';
import { toCsv } from '../../lib/csv.js';
import { LIMITS, defaultTarget } from '../../domain/limits.js';
import { fitBradleyTerry } from './bradleyTerry.js';
import { pairKey, selectPair } from './pairing.js';

const CHOICES = ['a', 'b', 'skip'];

const itemView = (it) => ({ id: it.id, title: it.title, description: it.description, link: it.link });
const round = (x) => Math.round(x);

/** Non-skip comparisons among active items, optionally limited to some participants. */
function comparisonsFor(ctx, participantIds = null) {
  const active = new Set(ctx.items.map((i) => i.id));
  const out = [];
  for (const r of ctx.responses) {
    if (participantIds && !participantIds.has(r.participant_id)) continue;
    const d = r.data;
    if (d.choice === 'skip' || !d.winner) continue;
    const loser = d.winner === d.a ? d.b : d.a;
    if (!active.has(d.winner) || !active.has(loser)) continue;
    out.push({ winner: d.winner, loser, participant_id: r.participant_id });
  }
  return out;
}

function answeredKeys(ctx, participant) {
  return new Set(ctx.responses.filter((r) => r.participant_id === participant.id).map((r) => r.task_key));
}

function totalPairs(n) {
  return (n * (n - 1)) / 2;
}

function answeredActive(ctx, participant) {
  const active = new Set(ctx.items.map((i) => i.id));
  return ctx.responses.filter((r) => r.participant_id === participant.id && active.has(r.data.a) && active.has(r.data.b))
    .length;
}

function ranking(ctx, comps, participantIds = null) {
  const ids = ctx.items.map((i) => i.id);
  const fit = fitBradleyTerry(ids, comps);
  const stats = new Map(ids.map((id) => [id, { wins: 0, losses: 0, skips: 0 }]));
  for (const c of comps) {
    stats.get(c.winner).wins++;
    stats.get(c.loser).losses++;
  }
  for (const r of ctx.responses) {
    if (participantIds && !participantIds.has(r.participant_id)) continue;
    if (r.data.choice !== 'skip') continue;
    for (const id of [r.data.a, r.data.b]) if (stats.has(id)) stats.get(id).skips++;
  }
  const rows = ctx.items.map((it) => {
    const r = fit.rating.get(it.id);
    const s = stats.get(it.id);
    return {
      item_id: it.id,
      title: it.title,
      rating: round(r.rating),
      ci_low: round(r.ciLow),
      ci_high: round(r.ciHigh),
      wins: s.wins,
      losses: s.losses,
      comparisons: s.wins + s.losses,
      skips: s.skips,
      _exact: r.rating,
    };
  });
  rows.sort((x, y) => y._exact - x._exact || x.title.localeCompare(y.title));
  return rows.map(({ _exact, ...row }, i) => ({ rank: i + 1, ...row }));
}

export default {
  type: 'pairwise',
  label: 'Pairwise ranking',

  defaultSettings(itemCount) {
    return { target: defaultTarget(itemCount) };
  },

  settingsWarnings({ settings, items, participantCount }) {
    const out = [];
    const n = items.length;
    const voters = Math.max(participantCount, 1);
    // Rough coverage check: each item should appear in at least ~3 comparisons overall.
    if (n >= 3 && participantCount > 0 && settings.target * voters * 2 < n * 3) {
      out.push({
        code: 'LOW_COVERAGE',
        severity: 'warning',
        message: `With ${participantCount} participant(s) at ${settings.target} comparisons each, many of the ${n} cards will be compared only once or twice.`,
        items: [],
        suggestion: 'Invite more people, raise the target, or trim the list.',
      });
    }
    return out;
  },

  nextTask(ctx, participant) {
    const answered = answeredKeys(ctx, participant);
    const comps = comparisonsFor(ctx);
    const counts = new Map(ctx.items.map((i) => [i.id, 0]));
    for (const c of comps) {
      counts.set(c.winner, counts.get(c.winner) + 1);
      counts.set(c.loser, counts.get(c.loser) + 1);
    }
    const { strength } = fitBradleyTerry(
      ctx.items.map((i) => i.id),
      comps,
      { maxIter: 200, tol: 1e-6 },
    );
    const pair = selectPair({ itemIds: ctx.items.map((i) => i.id), counts, strength, answered, rng: ctx.rng });
    if (!pair) return null;
    const byId = new Map(ctx.items.map((i) => [i.id, i]));
    return { type: 'pair', key: `${pair[0]}|${pair[1]}`, a: itemView(byId.get(pair[0])), b: itemView(byId.get(pair[1])) };
  },

  parseResponse(ctx, participant, body) {
    const key = typeof body?.key === 'string' ? body.key : '';
    const [a, b, extra] = key.split('|');
    const active = new Set(ctx.items.map((i) => i.id));
    if (!a || !b || extra !== undefined || a === b || !active.has(a) || !active.has(b)) {
      throw invalid('"key" must be the key of a pair served by /me/next (two current card ids joined by "|").');
    }
    const choice = body.choice;
    if (!CHOICES.includes(choice)) throw invalid('"choice" must be "a", "b" or "skip".');
    let reason = body.reason === undefined || body.reason === null ? '' : String(body.reason).trim();
    if (reason.length > LIMITS.reasonMax) throw invalid(`"reason" must be at most ${LIMITS.reasonMax} characters.`);
    const winner = choice === 'a' ? a : choice === 'b' ? b : null;
    if (choice === 'skip') reason = reason || '';
    return { task_key: pairKey(a, b), data: { a, b, choice, winner, reason } };
  },

  progress(ctx, participant) {
    const answered = answeredActive(ctx, participant);
    const target = ctx.session.settings.target;
    return {
      answered,
      target,
      remaining_possible: Math.max(0, totalPairs(ctx.items.length) - answered),
      reached_target: answered >= target,
    };
  },

  results(ctx) {
    const comps = comparisonsFor(ctx);
    const groups = ctx.session.settings.groups || [];
    const byGroup = {};
    for (const g of groups) {
      const ids = new Set(ctx.participants.filter((p) => p.group_name === g).map((p) => p.id));
      const groupComps = ids.size ? comparisonsFor(ctx, ids) : [];
      byGroup[g] = groupComps.length ? ranking(ctx, groupComps, ids) : [];
    }
    const pById = new Map(ctx.participants.map((p) => [p.id, p]));
    const iById = new Map(ctx.allItems.map((i) => [i.id, i]));
    const reasons = ctx.responses
      .filter((r) => r.data.reason)
      .map((r) => ({
        a: iById.get(r.data.a)?.title ?? r.data.a,
        b: iById.get(r.data.b)?.title ?? r.data.b,
        choice: r.data.choice,
        winner: r.data.winner ? (iById.get(r.data.winner)?.title ?? r.data.winner) : null,
        participant: pById.get(r.participant_id)?.name ?? null,
        group: pById.get(r.participant_id)?.group_name ?? null,
        reason: r.data.reason,
        created_at: r.created_at,
      }));
    return {
      method: 'Bradley-Terry (MM fit, weak prior); rating = 1500 + 400*log10(relative strength); ci = 95% band',
      comparisons: comps.length,
      skips: ctx.responses.filter((r) => r.data.choice === 'skip').length,
      // No comparisons yet: report no ranking rather than every card tied at 1500.
      ranking: comps.length ? ranking(ctx, comps) : [],
      by_group: byGroup,
      reasons,
    };
  },

  exportCsv(ctx, results) {
    const groups = Object.keys(results.exercise.by_group);
    const header = ['rank', 'title', 'rating', 'ci_low', 'ci_high', 'wins', 'losses', 'comparisons', 'skips', ...groups.map((g) => `rank_${g}`)];
    const groupRank = Object.fromEntries(
      groups.map((g) => [g, new Map(results.exercise.by_group[g].map((r) => [r.item_id, r.rank]))]),
    );
    const rows = results.exercise.ranking.map((r) => [
      r.rank,
      r.title,
      r.rating,
      r.ci_low,
      r.ci_high,
      r.wins,
      r.losses,
      r.comparisons,
      r.skips,
      ...groups.map((g) => groupRank[g].get(r.item_id) ?? ''),
    ]);
    return toCsv([header, ...rows]);
  },

  exportMarkdown(ctx, results) {
    const ex = results.exercise;
    const lines = [];
    lines.push(`# ${ctx.session.title}`, '');
    lines.push(
      `Pairwise prioritization · status **${results.session.status}** · ${results.totals.participants} participant(s) · ${ex.comparisons} comparison(s) · ${ex.skips} skip(s)`,
      '',
    );
    lines.push('## Overall ranking', '', '| # | Feature | Rating | 95% band | W–L | Skips |', '|---|---|---|---|---|---|');
    for (const r of ex.ranking) lines.push(`| ${r.rank} | ${r.title.replace(/\|/g, '\\|')} | ${r.rating} | ${r.ci_low}–${r.ci_high} | ${r.wins}–${r.losses} | ${r.skips} |`);
    for (const [g, rows] of Object.entries(ex.by_group)) {
      lines.push('', `## Ranking: ${g}`, '');
      if (!rows.length) {
        lines.push('_No participants in this group._');
        continue;
      }
      lines.push('| # | Feature | Rating |', '|---|---|---|');
      for (const r of rows) lines.push(`| ${r.rank} | ${r.title.replace(/\|/g, '\\|')} | ${r.rating} |`);
    }
    if (ex.reasons.length) {
      lines.push('', '## Reasons given', '');
      for (const r of ex.reasons) {
        const who = [r.participant, r.group].filter(Boolean).join(', ');
        const pick = r.winner ? `chose **${r.winner}** over ${r.winner === r.a ? r.b : r.a}` : `skipped ${r.a} vs ${r.b}`;
        lines.push(`- ${who}: ${pick}: "${r.reason}"`);
      }
    }
    if (results.comments.length) {
      lines.push('', '## Comments on features', '');
      for (const c of results.comments) lines.push(`- **${c.item_title}** (${[c.participant, c.group].filter(Boolean).join(', ')}): "${c.text}"`);
    }
    lines.push('', `_Method: ${ex.method}._`, '');
    return lines.join('\n');
  },
};
