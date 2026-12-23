// OpenAPI 3.1 description of /api/v1. Every route in ROUTES (routes.js) must appear here
// (enforced by tests/contract/openapi.test.js).
import { CARD_SCHEMA } from '../domain/template.js';

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema) => ({ content: { 'application/json': { schema } } });
const body = (schema, required = true) => ({ required, ...json(schema) });
const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });

const SETTINGS = obj({
  groups: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 12, description: 'Groups to compare. Send [] to confirm one combined ranking (stops the NO_GROUPS warning).' },
  target: { type: ['integer', 'null'], minimum: 1, maximum: 1000, description: 'Comparisons each person is asked for: a suggested minimum, not a cap (people may keep going). null = default (about 1.5x cards).' },
  results_visibility: { enum: ['admin', 'participants_after_close'] },
  deadline: { type: ['string', 'null'], format: 'date-time', description: 'When voting closes automatically. Send null to confirm there is no deadline.' },
});

const FACTOR_VALUE = { type: ['number', 'null'], description: 'Reach/Impact: 3, 2, 1, 0.5 or 0.25. Confidence: 100, 80 or 50 (percent). Effort: a positive number in the session unit. null = "don\'t know".' };
const KNOWN = {
  type: ['object', 'null'],
  description: 'RICE only: values already known for this card. Each factor is a number (locked) or { value, mode: "locked" | "suggested" }. Locked factors are not asked; suggested ones are shown as a starting point. null clears. Never invent values.',
  properties: Object.fromEntries(['reach', 'impact', 'confidence', 'effort'].map((f) => [f, { oneOf: [{ type: 'number' }, obj({ value: { type: 'number' }, mode: { enum: ['locked', 'suggested'] } }, ['value'])] }])),
};
const RICE_SETTINGS = obj({
  assignment: {
    description: 'Who estimates what: "everyone" (default), "split" (the Eng/Engineering group estimates Effort; everyone else Reach, Impact, Confidence), or { reach, impact, confidence, effort } lists of group names (empty list = everyone).',
    oneOf: [{ enum: ['everyone', 'split'] }, obj(Object.fromEntries(['reach', 'impact', 'confidence', 'effort'].map((f) => [f, { type: 'array', items: { type: 'string' } }])))],
  },
  effort_unit: { enum: ['person-weeks', 'person-months'], description: 'Default person-months.' },
  labels: { description: 'Scale labels for Reach and Impact: null = off (default), true = default labels, or { reach?, impact? } each { high?, middle?, low? } (missing labels use defaults).' },
  known_values: { enum: ['none', 'provided'], description: 'Answer to the "known values" setup question: "none" confirms everyone estimates everything; giving "known" on cards also answers it.' },
});
SETTINGS.properties.rice = { ...RICE_SETTINGS, description: 'RICE sessions only. Each field you send marks its setup question answered.' };

const AGENT_RESPONSE = obj({
  current_setup: { type: 'array', items: { type: 'string' }, description: 'What is already decided, in plain language: read it back to your PM so they can correct anything wrong.' },
  warnings: { type: 'array', items: ref('Warning') },
  suggested_questions: { type: 'array', items: { type: 'string' }, description: 'Plain-language questions an agent can ask its PM.' },
  setup_questions: {
    type: 'array',
    description: 'Unanswered setup questions for this exercise (RICE: at most three), each with options and a marked default. Ask only these; answered ones are in current_setup.',
    items: obj({ id: { type: 'string' }, setting: { type: 'string' }, question: { type: 'string' }, why: { type: 'string' }, options: { type: 'array', items: obj({ value: {}, label: { type: 'string' }, description: { type: 'string' }, default: { type: 'boolean' } }) }, answered: { type: 'boolean' } }),
  },
});
const CARD_IN = { allOf: [ref('Card'), obj({ known: KNOWN })] };
const EXPORT_FORMAT = { enum: ['json', 'markdown', 'csv', 'pdf', 'contested_markdown', 'contested_pdf'], description: 'contested_markdown and contested_pdf: RICE only, the contested report (high vs low estimators\' notes side by side).' };

// [method, path, summary, security, requestSchema?, extra?]
const OPS = [
  ['get', '/template', 'Card template: JSON Schema, example, CSV template, authoring guidance', null],
  ['post', '/import', 'Normalize a feature list into cards with warnings (saves nothing)', null, obj({ content: { type: 'string' }, format: { enum: ['auto', 'json', 'csv', 'markdown', 'lines'] } }, ['content'])],
  ['post', '/sessions', 'Create a draft session; returns admin_token and admin link', null, obj({ title: { type: 'string', maxLength: 120 }, exercise_type: { enum: ['pairwise', 'rice'], description: 'pairwise (default): people pick the more important of two cards. rice: people estimate Reach, Impact, Confidence and Effort per card.' }, items: { type: 'array', items: CARD_IN }, settings: SETTINGS, open_link_enabled: { type: 'boolean' }, copy_cards_from: { type: 'string', description: 'Admin token of another session: its current cards are copied in (after any items given).' } }, ['title'])],
  ['get', '/site', 'Repository, MCP and API URLs for this deployment', null],
  ['get', '/admin/session', 'Session details, cards, links, warnings', 'admin'],
  ['patch', '/admin/session', 'Update title, settings or open link', 'admin', obj({ title: { type: 'string' }, settings: SETTINGS, open_link_enabled: { type: 'boolean' } })],
  ['delete', '/admin/session', 'Delete the session and all data now', 'admin'],
  ['post', '/admin/validate', 'Blocking problems, warnings and suggested questions before publishing', 'admin'],
  ['post', '/admin/items', 'Add cards', 'admin', obj({ items: { type: 'array', items: CARD_IN } }, ['items'])],
  ['patch', '/admin/items/{itemId}', 'Edit a card', 'admin', obj({ title: { type: 'string' }, description: { type: 'string' }, link: { type: 'string' }, known: KNOWN })],
  ['delete', '/admin/items/{itemId}', 'Remove a card (its comparisons stop counting)', 'admin'],
  ['post', '/admin/publish', 'Open the session for voting; returns the open link', 'admin'],
  ['post', '/admin/participants', 'Create personal voting links', 'admin', obj({ participants: { type: 'array', items: obj({ name: { type: 'string', maxLength: 60 }, group: { type: 'string' } }, ['name']) } }, ['participants'])],
  ['get', '/admin/participants', 'Participation and personal links', 'admin'],
  ['post', '/admin/close', 'Close voting and freeze results', 'admin'],
  ['get', '/admin/results', 'Ranking, per-group rankings, skips, comments, reasons (pairwise) or factor medians, spreads, flags and contested cards (RICE); RICE adds warnings and suggested_questions', 'admin'],
  ['get', '/admin/export', 'Download an export: json bundle (everything), markdown report, csv ranking or pdf report with charts; RICE adds the contested report', 'admin', null, { parameters: [{ name: 'format', in: 'query', schema: EXPORT_FORMAT }] }],
  ['post', '/admin/export/link', 'Create a 15-minute download link for an export (lets an agent save the file without pasting its contents)', 'admin', obj({ format: EXPORT_FORMAT })],
  ['post', '/admin/export/confirm', 'Confirm export and delete the hosted copy now', 'admin'],
  ['get', '/downloads/{token}', 'Download an export from a link made by POST /admin/export/link (the token in the path is the credential)', null],
  ['get', '/join', 'Open-link session info (title, groups)', 'open'],
  ['post', '/join', 'Join via the open link; returns a participant token', 'open', obj({ name: { type: 'string', maxLength: 60 }, group: { type: 'string' } }, ['name'])],
  ['get', '/me', 'Participant info and progress', 'participant'],
  ['get', '/me/next', 'Next task: a pair to compare (pairwise) or a card to estimate (RICE); null when none are left', 'participant'],
  ['get', '/me/task', 'A specific task with your current answer, to revise it (RICE: key = card id)', 'participant', null, { parameters: [{ name: 'key', in: 'query', required: true, schema: { type: 'string' } }] }],
  ['post', '/me/responses', 'Answer a task. Pairwise: { key, choice, reason? }. RICE: { key, skipped?, estimates, note? }; sending again replaces your answer until voting closes', 'participant', { oneOf: [obj({ key: { type: 'string' }, choice: { enum: ['a', 'b', 'skip'] }, reason: { type: 'string', maxLength: 1000 } }, ['key', 'choice']), obj({ key: { type: 'string' }, skipped: { type: 'boolean' }, estimates: obj({ reach: FACTOR_VALUE, impact: FACTOR_VALUE, confidence: FACTOR_VALUE, effort: FACTOR_VALUE }), note: { type: 'string', maxLength: 1000 } }, ['key'])] }],
  ['post', '/me/comments', 'Comment on a card', 'participant', obj({ item_id: { type: 'string' }, text: { type: 'string', maxLength: 1000 } }, ['item_id', 'text'])],
  ['get', '/me/results', 'Anonymized results, if the creator shares them after close', 'participant'],
];

export function openApiDocument(baseUrl) {
  const paths = {};
  for (const [method, p, summary, security, reqSchema, extra] of OPS) {
    const op = {
      summary,
      operationId: `${method}${p.replace(/\{(\w+)\}/g, 'By_$1').replace(/[^A-Za-z0-9]+(\w)?/g, (_, c) => (c ? c.toUpperCase() : ''))}`,
      responses: {
        200: { description: 'OK', ...json(p.startsWith('/admin') || p === '/import' || p === '/sessions' ? AGENT_RESPONSE : { type: 'object' }) },
        default: { description: 'Error', ...json(ref('Error')) },
      },
      ...(security ? { security: [{ [security]: [] }] } : {}),
      ...(reqSchema ? { requestBody: body(reqSchema) } : {}),
      ...(extra || {}),
    };
    if (p.includes('{itemId}')) op.parameters = [{ name: 'itemId', in: 'path', required: true, schema: { type: 'string' } }];
    if (p.includes('{token}')) op.parameters = [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }];
    (paths[`/api/v1${p}`] ||= {})[method] = op;
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'PdMCP API',
      version: '0.1.0',
      description:
        'Collaborative product-management exercises for PMs and their AI agents: pairwise feature prioritization and RICE scoring. The same capabilities are available as MCP tools at /mcp. Tokens are capability links: keep admin tokens secret.',
      license: { name: 'MIT', identifier: 'MIT' },
    },
    servers: [{ url: baseUrl }],
    paths,
    components: {
      securitySchemes: {
        admin: { type: 'http', scheme: 'bearer', description: 'admin_token from POST /sessions' },
        open: { type: 'http', scheme: 'bearer', description: 'Token from the open link (/join#<token>)' },
        participant: { type: 'http', scheme: 'bearer', description: 'Token from a personal link (/vote#<token>) or POST /join' },
      },
      schemas: {
        Card: { ...CARD_SCHEMA, $schema: undefined },
        Warning: obj(
          {
            code: { type: 'string' },
            severity: { enum: ['warning', 'info'] },
            message: { type: 'string' },
            items: { type: 'array', items: { type: ['string', 'integer'] } },
            suggestion: { type: 'string' },
          },
          ['code', 'severity', 'message'],
        ),
        Error: obj({ error: obj({ code: { type: 'string' }, message: { type: 'string' }, details: { type: 'object' } }, ['code', 'message']) }, ['error']),
      },
    },
  };
}
