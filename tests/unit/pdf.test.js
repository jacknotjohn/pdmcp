import test from 'node:test';
import assert from 'node:assert/strict';
import { winAnsi } from '../../src/exercises/pairwise/pdf.js';

test('winAnsi keeps Latin text and replaces what the standard PDF fonts cannot draw', () => {
  assert.equal(winAnsi('Café – “quoted” €5 · naïve'), 'Café – “quoted” €5 · naïve');
  assert.equal(winAnsi('Ship → win ≥ 2×'), 'Ship -> win >= 2x');
  assert.equal(winAnsi('Zürich ŝ 日本 🚀'), 'Zürich s ?? ?');
  assert.equal(winAnsi(null), '');
});
