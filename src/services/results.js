// Results and exports. The JSON bundle is self-contained (Principle V): it alone reconstructs results.
import { ApiError } from '../lib/errors.js';
import { exerciseFor, loadContext, nowIso } from './context.js';

export function createResultsService(db, config) {
  function compute(session) {
    const ctx = loadContext(db, config, session);
    const ex = exerciseFor(session);
    const iById = new Map(ctx.allItems.map((i) => [i.id, i]));
    const pById = new Map(ctx.participants.map((p) => [p.id, p]));
    const answeredBy = new Map();
    for (const r of ctx.responses) answeredBy.set(r.participant_id, (answeredBy.get(r.participant_id) || 0) + 1);
    const { target_auto, ...settings } = session.settings;
    const results = {
      session: {
        id: session.id,
        title: session.title,
        exercise_type: session.exercise_type,
        status: session.status,
        settings,
        created_at: session.created_at,
        published_at: session.published_at,
        closed_at: session.closed_at,
        close_reason: session.close_reason,
        purge_at: session.purge_at,
      },
      totals: {
        items: ctx.items.length,
        participants: ctx.participants.length,
        active_participants: [...answeredBy.keys()].length,
        responses: ctx.responses.length,
        comments: ctx.comments.length,
      },
      participation: ctx.participants.map((p) => ({
        participant_id: p.id,
        name: p.name,
        group: p.group_name,
        source: p.source,
        answered: answeredBy.get(p.id) || 0,
        target: session.settings.target,
        last_seen_at: p.last_seen_at,
      })),
      exercise: ex.results(ctx),
      comments: ctx.comments.map((c) => ({
        item_id: c.item_id,
        item_title: iById.get(c.item_id)?.title ?? null,
        participant: pById.get(c.participant_id)?.name ?? null,
        group: pById.get(c.participant_id)?.group_name ?? null,
        text: c.text,
        created_at: c.created_at,
      })),
      frozen: session.status === 'closed',
    };
    return { ctx, ex, results };
  }

  return {
    results(session) {
      return compute(session).results;
    },

    /** Anonymized results for participants, only after close and only if the creator allowed it. */
    participantResults(session) {
      if (session.status !== 'closed' || session.settings.results_visibility !== 'participants_after_close') {
        throw new ApiError('RESULTS_NOT_AVAILABLE', 'Results are not shared with participants for this session (or voting is still open).');
      }
      const { results } = compute(session);
      return {
        session: { title: results.session.title, status: results.session.status, closed_at: results.session.closed_at },
        totals: results.totals,
        ranking: results.exercise.ranking,
        by_group: results.exercise.by_group,
      };
    },

    export(session, format = 'json') {
      const { ctx, ex, results } = compute(session);
      if (format === 'markdown') return { contentType: 'text/markdown; charset=utf-8', body: ex.exportMarkdown(ctx, results) };
      if (format === 'csv') return { contentType: 'text/csv; charset=utf-8', body: ex.exportCsv(ctx, results) };
      const bundle = {
        format: 'productprioritization.export',
        version: 1,
        exported_at: nowIso(),
        note: 'Complete, self-contained record of this session. Store it in your own system; the hosted copy is temporary.',
        session: results.session,
        items: ctx.allItems.map(({ id, title, description, link, position, created_at, removed_at }) => ({
          id,
          title,
          description,
          link,
          position,
          created_at,
          removed_at,
        })),
        participants: ctx.participants.map((p) => ({
          id: p.id,
          name: p.name,
          group: p.group_name,
          source: p.source,
          created_at: p.created_at,
          last_seen_at: p.last_seen_at,
        })),
        responses: ctx.responses.map((r) => ({ id: r.id, participant_id: r.participant_id, task_key: r.task_key, data: r.data, created_at: r.created_at })),
        comments: ctx.comments.map((c) => ({ id: c.id, participant_id: c.participant_id, item_id: c.item_id, text: c.text, created_at: c.created_at })),
        results,
        markdown_report: ex.exportMarkdown(ctx, results),
      };
      return { contentType: 'application/json; charset=utf-8', body: bundle };
    },
  };
}
