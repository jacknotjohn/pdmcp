// Results and exports. The JSON bundle is self-contained (Principle V): it alone reconstructs results.
import { ApiError } from '../lib/errors.js';
import { newToken, hashToken } from '../lib/tokens.js';
import { exerciseFor, loadContext, nowIso } from './context.js';

export const EXPORT_FORMATS = {
  json: { ext: 'json', contentType: 'application/json; charset=utf-8' },
  markdown: { ext: 'md', contentType: 'text/markdown; charset=utf-8' },
  csv: { ext: 'csv', contentType: 'text/csv; charset=utf-8' },
  pdf: { ext: 'pdf', contentType: 'application/pdf' },
};
export const DOWNLOAD_TTL_MS = 15 * 60 * 1000;

const slug = (t) =>
  String(t || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

export function exportFilename(session, format) {
  return `${slug(session.title) || 'prioritization'}-${session.id}.${formatsFor(session)[format].ext}`;
}

/** Every export format a session offers: the common four plus its exercise's extras. */
export function formatsFor(session) {
  const extra = exerciseFor(session).extraExports || {};
  return { ...EXPORT_FORMATS, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { ext: v.ext, contentType: v.contentType }])) };
}

function checkFormat(session, format) {
  const formats = formatsFor(session);
  if (!formats[format]) throw new ApiError('INVALID_INPUT', `"format" must be one of ${Object.keys(formats).join(', ')}.`);
  return formats[format];
}

export function createResultsService(db, config) {
  // Short-lived download links (token hash -> { sessionId, format, expiresAt }). In memory on
  // purpose: they last 15 minutes, and a restart only means asking for a new link.
  const downloads = new Map();
  const sweep = (now = Date.now()) => {
    for (const [k, v] of downloads) if (v.expiresAt <= now) downloads.delete(k);
  };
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
        target: ex.progress(ctx, p).target,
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
    if (ex.resultWarnings) Object.assign(results, ex.resultWarnings(results));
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

    /** Any export format as bytes or text, ready to send or save. */
    async render(session, format = 'json') {
      const { contentType } = checkFormat(session, format);
      const filename = exportFilename(session, format);
      const extra = exerciseFor(session).extraExports?.[format];
      if (extra) {
        const { ctx, results } = compute(session);
        return { contentType, filename, body: await extra.render(ctx, results) };
      }
      if (format === 'pdf') {
        const { ctx, ex, results } = compute(session);
        return { contentType, filename, body: await ex.exportPdf(ctx, results) };
      }
      const out = this.export(session, format);
      return { contentType, filename, body: format === 'json' ? JSON.stringify(out.body, null, 2) : out.body };
    },

    /** A link anyone holding it can download the export from, without the admin token, for 15 minutes. */
    createDownload(session, format, baseUrl) {
      checkFormat(session, format);
      sweep();
      const token = newToken();
      const expiresAt = Date.now() + DOWNLOAD_TTL_MS;
      downloads.set(hashToken(token), { sessionId: session.id, format, expiresAt });
      return {
        format,
        filename: exportFilename(session, format),
        download_url: `${baseUrl}/api/v1/downloads/${token}`,
        expires_at: new Date(expiresAt).toISOString(),
        note: 'Save the file from this URL (e.g. curl -o <filename> <download_url>). It works for 15 minutes without the admin token; do not share it.',
      };
    },

    /** The { sessionId, format } a download token grants, or null. */
    resolveDownload(token) {
      sweep();
      return downloads.get(hashToken(token)) || null;
    },

    export(session, format = 'json') {
      const { ctx, ex, results } = compute(session);
      if (format === 'markdown') return { contentType: 'text/markdown; charset=utf-8', body: ex.exportMarkdown(ctx, results) };
      if (format === 'csv') return { contentType: 'text/csv; charset=utf-8', body: ex.exportCsv(ctx, results) };
      const bundle = {
        format: 'productprioritization.export', // pre-rename id, kept so existing exports stay recognizable
        version: 1,
        exported_at: nowIso(),
        note: 'Complete, self-contained record of this session. Store it in your own system; the hosted copy is temporary.',
        session: results.session,
        items: ctx.allItems.map(({ id, title, description, link, position, created_at, removed_at, data }) => ({
          id,
          title,
          description,
          link,
          position,
          created_at,
          removed_at,
          ...(data?.known ? { known: data.known } : {}),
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
