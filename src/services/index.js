// Service layer: the single implementation behind the REST API, the MCP server and the pages.
import { createSessionService } from './sessions.js';
import { createVotingService } from './voting.js';
import { createResultsService } from './results.js';
import { normalizeCards, parseContent } from '../domain/import.js';
import { itemWarnings, suggestedQuestions } from '../domain/warnings.js';
import { getTemplate } from '../domain/template.js';
import { LIMITS } from '../domain/limits.js';

export function createServices(db, config) {
  const sessions = createSessionService(db, config);
  const voting = createVotingService(db, config, sessions);
  const results = createResultsService(db, config);

  function importPreview(body) {
    const { format, raw, fallback } = parseContent(body?.content, body?.format || 'auto');
    const { items, notesByIndex, skipped } = normalizeCards(raw);
    const refs = items.map((it, i) => ({ ref: i, title: it.title, description: it.description }));
    const warnings = itemWarnings(refs, notesByIndex);
    if (fallback) {
      warnings.unshift({
        code: 'IMPORT_FALLBACK_LINES',
        severity: 'info',
        message: 'No structure was recognized, so each non-empty line became one card title.',
        items: [],
        suggestion: 'For descriptions and links, send JSON or CSV using the card template.',
      });
    }
    if (skipped) {
      warnings.push({ code: 'EMPTY_SKIPPED', severity: 'info', message: `${skipped} entr(ies) had no title and were skipped.`, items: [] });
    }
    if (items.length > LIMITS.maxItems) {
      warnings.unshift({
        code: 'OVER_ITEM_LIMIT',
        severity: 'warning',
        message: `${items.length} cards found; a session can hold at most ${LIMITS.maxItems}. Creating a session with all of them will be rejected.`,
        items: [],
        suggestion: 'Narrow the list with your PM first.',
      });
    }
    return {
      format_detected: format,
      count: items.length,
      items,
      warnings,
      suggested_questions: suggestedQuestions(warnings, { status: 'import', hasParticipants: true }),
      note: 'Nothing was saved. Review the cards with your PM, then send them to create_session (POST /api/v1/sessions).',
    };
  }

  return { sessions, voting, results, importPreview, template: getTemplate };
}
