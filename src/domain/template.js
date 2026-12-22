// The card template agents use to turn a PM's material into cards (Principle II: the agent translates).
import { LIMITS, SOFT } from './limits.js';

export const CARD_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Feature card',
  type: 'object',
  required: ['title'],
  additionalProperties: false,
  properties: {
    title: {
      type: 'string',
      minLength: 1,
      maxLength: LIMITS.titleMax,
      description: 'Short, outcome-level name a stakeholder recognizes at a glance.',
    },
    description: {
      type: 'string',
      maxLength: LIMITS.descriptionMax,
      description: 'One to three plain sentences: what it is and who benefits. Links allowed.',
    },
    link: {
      type: 'string',
      format: 'uri',
      description: 'Optional http(s) link to a spec, ticket or doc.',
    },
  },
};

export const EXAMPLE = {
  items: [
    {
      title: 'Bulk edit for invoices',
      description: 'Finance admins can change due dates and owners on many invoices at once instead of one by one.',
      link: 'https://example.com/tickets/1234',
    },
    {
      title: 'SSO with Okta',
      description: 'Enterprise customers sign in with their company identity provider; unblocks two large deals.',
    },
    {
      title: 'Usage-based billing alerts',
      description: 'Customers get an email before they cross their plan limit, reducing surprise overage tickets.',
    },
  ],
};

export const CSV_TEMPLATE =
  'title,description,link\r\n' +
  '"Bulk edit for invoices","Finance admins can change due dates and owners on many invoices at once.",https://example.com/tickets/1234\r\n' +
  '"SSO with Okta","Enterprise customers sign in with their company identity provider.",\r\n';

export const GUIDANCE = [
  'One card = one outcome-level feature that a stakeholder could reasonably want more or less than another.',
  'Split bundles: "Search and filters and saved views" should be three cards.',
  `Keep titles under ${LIMITS.titleMax} characters and free of internal codenames people may not know.`,
  'Write descriptions in plain language: what it is and who benefits, in one to three sentences.',
  "Do not invent features or merge them without the PM's agreement. Ask when unsure.",
  `Aim for ${SOFT.fewItems}-30 cards. Fewer than ${SOFT.fewItems} is easy to rank by discussion; more than ${SOFT.manyItems} needs many comparisons.`,
  'Before publishing, confirm the card list, who should vote, and which groups to compare with your PM.',
];

export function getTemplate() {
  return {
    schema: CARD_SCHEMA,
    example: EXAMPLE,
    csv_template: CSV_TEMPLATE,
    guidance: GUIDANCE,
    accepted_import_formats: ['json', 'csv', 'markdown', 'lines'],
    limits: {
      items_per_session: { min: LIMITS.minItems, max: LIMITS.maxItems },
      participants_per_session: LIMITS.maxParticipants,
      title_max_chars: LIMITS.titleMax,
      description_max_chars: LIMITS.descriptionMax,
    },
  };
}
