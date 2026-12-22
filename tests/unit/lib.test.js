import test from 'node:test';
import assert from 'node:assert/strict';
import { newToken, hashToken, newId } from '../../src/lib/tokens.js';
import { parseCsv, toCsv } from '../../src/lib/csv.js';
import { createRng } from '../../src/lib/random.js';

test('tokens carry at least 128 bits and hash deterministically', () => {
  const t = newToken();
  assert.ok(Buffer.from(t, 'base64url').length >= 16);
  assert.match(t, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(t, newToken());
  assert.equal(hashToken(t), hashToken(t));
  assert.equal(hashToken(t).length, 64);
  assert.match(newId(), /^[0-9A-Za-z]{12}$/);
});

test('csv parses quotes, escaped quotes, CRLF and blank lines', () => {
  const rows = parseCsv('title,description\r\n"A, with comma","He said ""hi"""\r\n\r\nB,plain\n');
  assert.deepEqual(rows, [
    ['title', 'description'],
    ['A, with comma', 'He said "hi"'],
    ['B', 'plain'],
  ]);
  assert.deepEqual(parseCsv('a\tb\n1\t2', '\t'), [
    ['a', 'b'],
    ['1', '2'],
  ]);
});

test('csv round-trips', () => {
  const rows = [
    ['x', 'y'],
    ['a,b', 'line\nbreak'],
    ['"q"', ''],
  ];
  assert.deepEqual(parseCsv(toCsv(rows)), rows.slice(0, 2).concat([['"q"', '']]));
});

test('seeded rng is reproducible', () => {
  const a = createRng(7);
  const b = createRng(7);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});
