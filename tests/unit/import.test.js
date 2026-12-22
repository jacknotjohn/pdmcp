import test from 'node:test';
import assert from 'node:assert/strict';
import { parseContent, normalizeCards } from '../../src/domain/import.js';
import { itemWarnings, findLikelyDuplicates } from '../../src/domain/warnings.js';

const cards = (content, format) => normalizeCards(parseContent(content, format).raw).items;

test('JSON: arrays of strings, objects with aliases, wrapped items', () => {
  assert.equal(parseContent('["A","B"]').format, 'json');
  assert.deepEqual(cards('[{"name":"Search","details":"Find things","url":"https://x.io/1"}]'), [
    { title: 'Search', description: 'Find things', link: 'https://x.io/1' },
  ]);
  assert.equal(cards('{"features":[{"Feature":"A"},{"summary":"B"}]}').length, 2);
  assert.throws(() => parseContent('{"nope":1}'), /items/);
  assert.throws(() => parseContent('[oops'), /not valid JSON/);
});

test('CSV with header, aliases and tabs', () => {
  const r = parseContent('Name,Notes,Ticket\n"Bulk edit","Edit many at once",https://t/1\nSSO,,\n');
  assert.equal(r.format, 'csv');
  assert.deepEqual(normalizeCards(r.raw).items, [
    { title: 'Bulk edit', description: 'Edit many at once', link: 'https://t/1' },
    { title: 'SSO', description: '', link: null },
  ]);
  assert.equal(cards('title\tdescription\nA\tdesc a\nB\tdesc b').length, 2);
});

test('Markdown lists: nesting, links, bold, checkboxes, title splits', () => {
  const md = `# Roadmap ideas

- **Dark mode**: easier on the eyes at night
  - also helps battery
- [SSO](https://example.com/sso) — sign in with Okta
- [ ] Bulk edit
1. Usage alerts - warn before limits`;
  const r = parseContent(md);
  assert.equal(r.format, 'markdown');
  const items = normalizeCards(r.raw).items;
  assert.equal(items.length, 4);
  assert.deepEqual(items[0], { title: 'Dark mode', description: 'easier on the eyes at night\n• also helps battery', link: null });
  assert.deepEqual(items[1], { title: 'SSO', description: 'sign in with Okta', link: 'https://example.com/sso' });
  assert.equal(items[2].title, 'Bulk edit');
  assert.deepEqual(items[3], { title: 'Usage alerts', description: 'warn before limits', link: null });
});

test('Markdown headings with paragraphs; lone top heading treated as document title', () => {
  const md = '# PRD\n\n## Search\nFind anything fast.\n\n## Saved views\nKeep filters.';
  const items = cards(md);
  assert.deepEqual(
    items.map((i) => [i.title, i.description]),
    [
      ['Search', 'Find anything fast.'],
      ['Saved views', 'Keep filters.'],
    ],
  );
});

test('plain lines fall back with a flag; URLs in a line are not split on the colon', () => {
  const r = parseContent('Search\nSaved views\nhttps://example.com is the docs site');
  assert.equal(r.format, 'lines');
  assert.equal(r.fallback, true);
  assert.equal(normalizeCards(r.raw).items[2].title, 'https://example.com is the docs site');
});

test('normalization truncates long fields and drops bad links, never rejects', () => {
  const long = 'x'.repeat(120);
  const { items, notesByIndex } = normalizeCards([{ title: long, description: 'd'.repeat(600), link: 'not a url' }]);
  assert.equal(items[0].title.length, 80);
  assert.ok(items[0].description.length <= 500);
  assert.equal(items[0].link, null);
  assert.deepEqual(notesByIndex[0].sort(), ['DESCRIPTION_TRUNCATED', 'INVALID_LINK_DROPPED', 'TITLE_TRUNCATED']);
});

test('empty and oversized content is rejected with a clear message', () => {
  assert.throws(() => parseContent('   '), /empty/);
  assert.throws(() => parseContent('x'.repeat(200_001)), /too long/);
  assert.throws(() => parseContent('a', 'xml'), /format/);
});

test('duplicate detection catches near-duplicates and leaves distinct titles alone', () => {
  const items = ['Dark mode', 'Dark-mode support', 'Bulk edit for invoices', 'Bulk-edit invoices', 'SSO with Okta', 'Usage alerts'].map(
    (title) => ({ title }),
  );
  const pairs = findLikelyDuplicates(items).map(([i, j]) => [items[i].title, items[j].title]);
  assert.deepEqual(pairs, [
    ['Dark mode', 'Dark-mode support'],
    ['Bulk edit for invoices', 'Bulk-edit invoices'],
  ]);
});

test('item warnings: duplicates, missing descriptions, few items', () => {
  const ws = itemWarnings([
    { ref: 0, title: 'Search', description: 'x' },
    { ref: 1, title: 'Search!', description: '' },
    { ref: 2, title: 'Export', description: '' },
  ]);
  const codes = ws.map((w) => w.code);
  assert.ok(codes.includes('DUPLICATE_LIKELY'));
  assert.deepEqual(ws.find((w) => w.code === 'MISSING_DESCRIPTION').items, [1, 2]);
  assert.ok(codes.includes('FEW_ITEMS'));
});
