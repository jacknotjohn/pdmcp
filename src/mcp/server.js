// MCP server (Streamable HTTP, stateless) at /mcp. A thin wrapper over the service layer:
// every tool maps to one REST endpoint (contracts/mcp-tools.md) and holds no logic of its own.
import express from 'express';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ApiError, unauthorized } from '../lib/errors.js';
import { baseUrlOf } from '../api/routes.js';

export const INSTRUCTIONS = `You help a product manager (your PM) run a collaborative prioritization session with their stakeholders. Two exercises: pairwise (default; people compare features two at a time and the service ranks them) and rice (people estimate Reach, Impact, Confidence and Effort per feature; the service combines the medians into RICE scores and shows where people disagree). Use rice when the PM asks for RICE or for estimates; otherwise pairwise.

Workflow:
1. get_card_template, then convert the PM's material (PRD, spreadsheet, notes, tickets) into cards yourself. Never invent features. If the material is already a list, CSV or JSON you may pass it to import_features to normalize it.
2. Review the cards and every warning with your PM. Read current_setup back to your PM so they can correct anything wrong, and relay each suggested question you cannot answer from what the PM already told you (duplicates, missing descriptions, long sessions, groups, who should vote). Questions only cover what is still undecided: to record "no groups" or "no deadline", send groups: [] or deadline: null.
3. create_session (it starts as a private draft), fix anything the PM wants changed, then publish_session ONLY after the PM has confirmed: the final card list, who should vote, and the groups to compare.
4. Share links: the open link (anyone with it can join and pick a group) and/or personal links from add_participants.
5. Check get_status while voting runs. When the PM is ready, close_session, then get_results and summarize the ranking, group differences, skips and the reasons people gave.
6. export_session returns a download link valid for 15 minutes: save the file from it (for example curl -o <filename> <download_url>) rather than retyping contents. json is the complete record; pdf is a report with charts to share; markdown and csv are summaries. If you cannot save files, give your PM the link. Store the json where the PM keeps records, then confirm_export_and_delete once the PM agrees. The hosted copy is temporary and is deleted 30 days after closing anyway.

RICE sessions (exercise_type "rice"):
- Setup asks at most three questions, returned as setup_questions (structured, with options and a marked default): who estimates what (everyone, split by expertise, or custom), the Effort unit, and whether any values are already known. Ask only the setup_questions still listed; everything else has a default and appears in current_setup for the PM to check. Do not ask about deadlines, visibility or labels unless the PM brings them up.
- Record answers with the rice settings (assignment, effort_unit, known_values) and put known values on cards as known: { reach: 2 } (locked: nobody is asked) or { effort: { value: 3, mode: "suggested" } } (shown as a starting point). Never invent values: only use numbers the PM gives you.
- "Split by expertise" needs a group named Eng or Engineering for Effort; everyone else estimates Reach, Impact and Confidence.
- In results, cards marked needs_estimates have no score; thin means fewer than 3 estimates; contested lists the factors where people disagree. When cards are contested, offer the contested report (export_session format contested_pdf or contested_markdown), and summarize where the high and low estimators' notes differ. The service quotes the notes; interpreting them is your job.
- Start a new session from an earlier session's cards with copy_cards_from (that session's admin token).

Keep the admin_token secret: it controls the session. Warnings never block you; the PM decides.`;

const CONFIRM = ' Confirm the card list, the audience and the groups with your PM before publishing.';

const knownValue = z.union([z.number(), z.object({ value: z.number(), mode: z.enum(['locked', 'suggested']).optional() })]);
const known = z
  .object({ reach: knownValue.optional(), impact: knownValue.optional(), confidence: knownValue.optional(), effort: knownValue.optional() })
  .nullable()
  .optional()
  .describe('RICE only: values the PM already knows. A number is locked (not asked); { value, mode: "suggested" } is a starting point people can change. Reach/Impact: 3, 2, 1, 0.5, 0.25; Confidence: 100, 80, 50; Effort: positive number in the session unit. null clears. Never invent values.');
const card = z.object({
  title: z.string().describe('Short outcome-level title, at most 80 characters.'),
  description: z.string().nullable().optional().describe('One to three plain sentences: what it is and who benefits (max 500 chars).'),
  link: z.string().nullable().optional().describe('Optional http(s) link to a spec or ticket.'),
  known,
});
const adminToken = z.string().describe('The admin_token returned by create_session. Keep it secret.');
const settingsShape = {
  groups: z.array(z.string()).optional().describe('Optional groups to compare, e.g. ["Engineering", "Sales"]. Send [] to confirm one combined ranking.'),
  target: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe('Comparisons each person is asked for: a suggested minimum, not a cap (people may keep going; extra answers add evidence). Omit for the default (about 1.5x the number of cards); null resets to default.'),
  results_visibility: z.enum(['admin', 'participants_after_close']).optional().describe('Who can see results. Default: admin only.'),
  deadline: z.string().nullable().optional().describe('Optional ISO 8601 date-time when voting closes automatically. Send null to confirm there is no deadline.'),
  rice: z
    .object({
      assignment: z
        .union([z.enum(['everyone', 'split']), z.object({ reach: z.array(z.string()).optional(), impact: z.array(z.string()).optional(), confidence: z.array(z.string()).optional(), effort: z.array(z.string()).optional() })])
        .optional()
        .describe('Who estimates what: "everyone" (default), "split" (Eng group: Effort; others: Reach, Impact, Confidence) or per-factor group lists (empty = everyone).'),
      effort_unit: z.enum(['person-weeks', 'person-months']).optional().describe('Default person-months.'),
      labels: z
        .union([z.literal(true), z.null(), z.object({ reach: z.object({ high: z.string().optional(), middle: z.string().optional(), low: z.string().optional() }).optional(), impact: z.object({ high: z.string().optional(), middle: z.string().optional(), low: z.string().optional() }).optional() })])
        .optional()
        .describe('Optional words for the Reach/Impact scale: null = off (default), true = default labels, or your own high (3) / middle (1) / low (0.25).'),
      known_values: z.enum(['none', 'provided']).optional().describe('"none" records that the PM knows no values in advance.'),
    })
    .optional()
    .describe('RICE sessions only. Sending a field answers its setup question.'),
};

function pickSettings(args) {
  const s = {};
  for (const k of Object.keys(settingsShape)) if (args[k] !== undefined) s[k] = args[k];
  return s;
}

const ok = (data) => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });
const fail = (err) => {
  const e = err instanceof ApiError ? err : new ApiError('INTERNAL', 'Something went wrong on our side.');
  if (!(err instanceof ApiError)) console.error('MCP tool error:', err?.stack || err);
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(e.toJSON(), null, 2) }] };
};

export function buildMcpServer(services, baseUrl) {
  const server = new McpServer({ name: 'pdmcp', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  const admin = (token) => {
    const s = services.sessions.findByAdminToken(token);
    if (!s) throw unauthorized();
    return s;
  };
  const tool = (name, description, inputSchema, fn, annotations = {}) =>
    server.registerTool(name, { description, inputSchema, annotations }, async (args) => {
      try {
        return ok(await fn(args || {}));
      } catch (e) {
        return fail(e);
      }
    });

  tool(
    'get_card_template',
    'Get the card schema, an example, a CSV template and authoring guidance. Use it to convert your PM\'s material into cards.',
    {},
    () => services.template(),
    { readOnlyHint: true },
  );
  tool(
    'import_features',
    'Normalize a feature list (JSON, CSV, Markdown/bulleted list, or one per line) into cards and get warnings (likely duplicates, missing descriptions, long titles) plus questions to ask your PM. Saves nothing.',
    { content: z.string().describe('The raw list.'), format: z.enum(['auto', 'json', 'csv', 'markdown', 'lines']).optional() },
    (a) => services.importPreview(a),
    { readOnlyHint: true },
  );
  tool(
    'create_session',
    'Create a prioritization session (pairwise by default, or exercise_type "rice") as a private DRAFT. Returns admin_token (keep it secret), the admin link, current_setup, warnings, setup_questions (RICE) and suggested questions.' + CONFIRM,
    {
      title: z.string().describe('What is being prioritized, e.g. "Q3 roadmap candidates".'),
      exercise_type: z.enum(['pairwise', 'rice']).optional().describe('pairwise (default) or rice.'),
      items: z.array(card).optional(),
      copy_cards_from: z.string().optional().describe('Admin token of an earlier session whose current cards should be copied in.'),
      ...settingsShape,
    },
    (a) => services.sessions.create({ title: a.title, exercise_type: a.exercise_type, items: a.items, copy_cards_from: a.copy_cards_from, settings: pickSettings(a) }, baseUrl),
  );
  tool('get_session', 'Get a session: status, settings, cards, links, warnings.', { admin_token: adminToken }, (a) =>
    services.sessions.view(admin(a.admin_token), baseUrl, a.admin_token),
  { readOnlyHint: true });
  tool(
    'update_session',
    'Change the title or settings (groups, target, results visibility, deadline, rice) or turn the open link on/off.',
    { admin_token: adminToken, title: z.string().optional(), open_link_enabled: z.boolean().optional(), ...settingsShape },
    (a) => {
      const body = { settings: pickSettings(a) };
      if (a.title !== undefined) body.title = a.title;
      if (a.open_link_enabled !== undefined) body.open_link_enabled = a.open_link_enabled;
      return services.sessions.update(admin(a.admin_token), body, baseUrl, a.admin_token);
    },
  );
  tool(
    'validate_session',
    'Check a draft before publishing: blocking problems (card count outside 3-60), warnings, and questions to ask your PM.',
    { admin_token: adminToken },
    (a) => services.sessions.validate(admin(a.admin_token)),
    { readOnlyHint: true },
  );
  tool('add_items', 'Add cards to a draft or open session (new cards are prioritized for comparison).', { admin_token: adminToken, items: z.array(card) }, (a) =>
    services.sessions.addItems(admin(a.admin_token), { items: a.items }),
  );
  tool(
    'update_item',
    'Edit a card\'s title, description, link or (RICE) known values.',
    { admin_token: adminToken, item_id: z.string(), title: z.string().optional(), description: z.string().optional(), link: z.string().nullable().optional(), known },
    (a) => services.sessions.updateItem(admin(a.admin_token), a.item_id, { title: a.title, description: a.description, link: a.link, known: a.known }),
  );
  tool(
    'remove_item',
    'Remove a card. In an open session its comparisons stop counting toward results.',
    { admin_token: adminToken, item_id: z.string() },
    (a) => services.sessions.removeItem(admin(a.admin_token), a.item_id),
    { destructiveHint: true },
  );
  tool(
    'publish_session',
    'Open the session for voting and get the open link. Only call this after your PM has confirmed the cards, the audience and the groups.',
    { admin_token: adminToken },
    (a) => services.sessions.publish(admin(a.admin_token), baseUrl, a.admin_token),
  );
  tool(
    'add_participants',
    'Create personal voting links for named people, optionally with a group each. Share each link only with that person.',
    {
      admin_token: adminToken,
      participants: z.array(z.object({ name: z.string(), group: z.string().optional() })).describe('People to invite.'),
    },
    (a) => services.sessions.addParticipants(admin(a.admin_token), { participants: a.participants }, baseUrl, a.admin_token),
  );
  tool(
    'get_status',
    'Voting status: session state and each participant\'s progress toward their target.',
    { admin_token: adminToken },
    (a) => {
      const s = admin(a.admin_token);
      return {
        status: s.status,
        deadline: s.settings.deadline,
        purge_at: s.purge_at,
        participants: services.sessions.participation(s, baseUrl, a.admin_token),
      };
    },
    { readOnlyHint: true },
  );
  tool('close_session', 'Close voting and freeze results. Returns the results.', { admin_token: adminToken }, (a) => {
    const s = services.sessions.close(admin(a.admin_token));
    return { status: s.status, purge_at: s.purge_at, results: services.results.results(s) };
  });
  tool(
    'get_results',
    'Results. Pairwise: overall ranking (rating with 95% band), ranking per group, skips, comments and reasons. RICE: ranking by score with each factor\'s median, spread and count, flags (needs_estimates, thin, contested), per-group scores, contested cards with high and low estimators, notes, plus warnings and suggested_questions.',
    { admin_token: adminToken },
    (a) => services.results.results(admin(a.admin_token)),
    { readOnlyHint: true },
  );
  tool(
    'export_session',
    'Export the session for your PM\'s records: json (complete bundle, default), pdf (report with charts), markdown (report) or csv (ranking); RICE also contested_pdf / contested_markdown (the contested report). Returns a download link valid for 15 minutes; save the file from it instead of copying contents. delivery "inline" returns the contents in this result instead (not for pdf; large).',
    {
      admin_token: adminToken,
      format: z.enum(['json', 'markdown', 'csv', 'pdf', 'contested_markdown', 'contested_pdf']).optional(),
      delivery: z.enum(['link', 'inline']).optional().describe('link (default): a 15-minute download URL. inline: the contents in the tool result.'),
    },
    (a) => {
      const session = admin(a.admin_token);
      const format = a.format || 'json';
      if ((a.delivery || 'link') === 'link') return services.results.createDownload(session, format, baseUrl);
      if (format.endsWith('pdf')) throw new ApiError('INVALID_INPUT', 'A pdf cannot be returned inline. Use delivery "link".');
      if (format === 'contested_markdown') return services.results.render(session, format).then((r) => r.body);
      return services.results.export(session, format).body;
    },
    { readOnlyHint: true },
  );
  tool(
    'confirm_export_and_delete',
    'After you have stored the export, delete the hosted copy now. All links stop working. Cannot be undone.',
    { admin_token: adminToken },
    (a) => services.sessions.delete(admin(a.admin_token)),
    { destructiveHint: true },
  );
  tool(
    'delete_session',
    'Delete a session and all its data now. Cannot be undone.',
    { admin_token: adminToken },
    (a) => services.sessions.delete(admin(a.admin_token)),
    { destructiveHint: true },
  );
  return server;
}

export const MCP_TOOL_NAMES = [
  'get_card_template',
  'import_features',
  'create_session',
  'get_session',
  'update_session',
  'validate_session',
  'add_items',
  'update_item',
  'remove_item',
  'publish_session',
  'add_participants',
  'get_status',
  'close_session',
  'get_results',
  'export_session',
  'confirm_export_and_delete',
  'delete_session',
];

export function mountMcp(app, services, config) {
  app.post('/mcp', express.json({ limit: '1mb' }), async (req, res) => {
    const server = buildMcpServer(services, baseUrlOf(config, req));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error('MCP request failed:', e?.stack || e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
    }
  });
  const notAllowed = (_req, res) =>
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. This server is stateless: POST only.' }, id: null });
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
}
