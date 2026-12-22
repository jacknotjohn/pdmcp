// Lenient, deterministic import: JSON, CSV, Markdown lists/headings, or one item per line.
// Returns normalized cards plus warnings; saves nothing (FR-005).
import { parseCsv } from '../lib/csv.js';
import { invalid } from '../lib/errors.js';
import { LIMITS } from './limits.js';

const TITLE_KEYS = ['title', 'name', 'feature', 'summary', 'item', 'card', 'headline'];
const DESC_KEYS = ['description', 'desc', 'details', 'detail', 'body', 'notes', 'note', 'problem', 'why'];
const LINK_KEYS = ['link', 'url', 'href', 'ticket', 'issue', 'spec'];
const FORMATS = ['auto', 'json', 'csv', 'markdown', 'lines'];

const pick = (obj, keys) => {
  const lower = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase().trim(), v]));
  for (const k of keys) {
    const v = lower[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v);
  }
  return '';
};

export function isHttpUrl(s) {
  try {
    const u = new URL(String(s).trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

const clean = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Normalize one raw card. Returns { card, notes } where notes are warning codes about this card,
 * or null when the card has no usable title.
 */
export function normalizeCard(raw) {
  const notes = [];
  let title = clean(raw.title);
  let description = String(raw.description ?? '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  let link = clean(raw.link);
  if (!title) return null;
  if (title.length > LIMITS.titleMax) {
    // Keep the full title in the description so nothing is lost.
    description = description ? `${title}\n\n${description}` : title;
    title = title.slice(0, LIMITS.titleMax - 1).trimEnd() + '…';
    notes.push('TITLE_TRUNCATED');
  }
  if (description.length > LIMITS.descriptionMax) {
    description = description.slice(0, LIMITS.descriptionMax - 1).trimEnd() + '…';
    notes.push('DESCRIPTION_TRUNCATED');
  }
  if (link && !isHttpUrl(link)) {
    link = '';
    notes.push('INVALID_LINK_DROPPED');
  }
  return { card: { title, description, link: link || null }, notes };
}

// "Title: description", "Title — description", "Title - description"
function splitTitle(text) {
  const t = text.trim();
  const dash = t.match(/^(.{2,80}?)\s+[—–-]{1,2}\s+(.+)$/);
  if (dash) return { title: dash[1], description: dash[2] };
  const colon = t.match(/^([^:]{2,80}):\s+(.+)$/);
  if (colon && !/https?$/i.test(colon[1])) return { title: colon[1], description: colon[2] };
  return { title: t, description: '' };
}

function stripInlineMarkdown(text) {
  let link = '';
  let t = text
    .replace(/^\[[ xX]\]\s+/, '') // task checkbox
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
  // A markdown link: keep its text, remember the first URL as the card link.
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => {
    if (!link) link = url;
    return label;
  });
  return { text: t.trim(), link };
}

function fromTextEntry(text) {
  const { text: plain, link } = stripInlineMarkdown(text);
  const { title, description } = splitTitle(plain);
  return { title, description, link };
}

function parseJson(content) {
  let data;
  try {
    data = JSON.parse(content);
  } catch (e) {
    throw invalid(`Content is not valid JSON: ${e.message}`);
  }
  let list = data;
  if (!Array.isArray(list) && data && typeof data === 'object') {
    list = data.items || data.features || data.cards || data.data || null;
  }
  if (!Array.isArray(list)) throw invalid('JSON must be an array of cards, or an object with an "items" array.');
  return list.map((entry) => {
    if (typeof entry === 'string') return fromTextEntry(entry);
    if (entry && typeof entry === 'object') {
      return { title: pick(entry, TITLE_KEYS), description: pick(entry, DESC_KEYS), link: pick(entry, LINK_KEYS) };
    }
    return { title: '' };
  });
}

function detectDelimiter(firstLine) {
  const tabs = (firstLine.match(/\t/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const semis = (firstLine.match(/;/g) || []).length;
  if (tabs >= 1 && tabs >= commas) return '\t';
  if (semis > commas) return ';';
  return ',';
}

function csvHeaderIndex(header) {
  const h = header.map((c) => c.toLowerCase().trim());
  const find = (keys) => h.findIndex((c) => keys.includes(c));
  return { title: find(TITLE_KEYS), description: find(DESC_KEYS), link: find(LINK_KEYS) };
}

function looksLikeCsvWithHeader(content) {
  const first = content.split(/\r?\n/).find((l) => l.trim() !== '') || '';
  if (!/[,\t;]/.test(first)) return false;
  const rows = parseCsv(first, detectDelimiter(first));
  return rows.length > 0 && csvHeaderIndex(rows[0]).title >= 0;
}

function parseCsvContent(content) {
  const first = content.split(/\r?\n/).find((l) => l.trim() !== '') || '';
  const rows = parseCsv(content, detectDelimiter(first));
  if (!rows.length) return [];
  const idx = csvHeaderIndex(rows[0]);
  const hasHeader = idx.title >= 0;
  const body = hasHeader ? rows.slice(1) : rows;
  const col = hasHeader ? idx : { title: 0, description: 1, link: 2 };
  return body.map((r) => {
    let description = col.description >= 0 ? r[col.description] || '' : '';
    let link = col.link >= 0 ? r[col.link] || '' : '';
    if (!hasHeader && link && !isHttpUrl(link)) {
      // Headerless rows with extra commas: fold everything after the title into the description.
      description = r.slice(1).join(', ');
      link = '';
    }
    return { title: r[col.title] || '', description, link };
  });
}

const LIST_RE = /^(\s*)(?:[-*+•]|\d+[.)])\s+(.*)$/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;

function looksLikeMarkdown(content) {
  const lines = content.split(/\r?\n/);
  return lines.some((l) => LIST_RE.test(l)) || lines.some((l) => HEADING_RE.test(l));
}

function parseMarkdown(content) {
  const lines = content.split(/\r?\n/);
  const hasList = lines.some((l) => LIST_RE.test(l));
  const out = [];
  if (hasList) {
    // Top-level list items are cards; deeper items and continuation lines become description.
    const baseIndent = Math.min(...lines.filter((l) => LIST_RE.test(l)).map((l) => l.match(LIST_RE)[1].length));
    let current = null;
    for (const line of lines) {
      const m = line.match(LIST_RE);
      if (m && m[1].length <= baseIndent) {
        current = fromTextEntry(m[2]);
        out.push(current);
      } else if (current && line.trim() && !HEADING_RE.test(line)) {
        const extra = stripInlineMarkdown(m ? m[2] : line.trim());
        if (!current.link && extra.link) current.link = extra.link;
        current.description = [current.description, extra.text].filter(Boolean).join(m ? '\n• ' : ' ');
      } else if (HEADING_RE.test(line)) {
        current = null;
      }
    }
    return out;
  }
  // Headings with following paragraphs. A lone top heading followed by more headings is a document title.
  let current = null;
  const headings = lines.filter((l) => HEADING_RE.test(l)).map((l) => l.match(HEADING_RE)[1].length);
  const minLevel = Math.min(...headings);
  const skipTop = headings.filter((h) => h === minLevel).length === 1 && headings.length > 1;
  for (const line of lines) {
    const h = line.match(HEADING_RE);
    if (h) {
      if (skipTop && h[1].length === minLevel) {
        current = null;
        continue;
      }
      const { text, link } = stripInlineMarkdown(h[2]);
      current = { title: text, description: '', link };
      out.push(current);
    } else if (current && line.trim()) {
      const { text, link } = stripInlineMarkdown(line.trim());
      if (!current.link && link) current.link = link;
      current.description = [current.description, text].filter(Boolean).join(' ');
    }
  }
  return out;
}

function parseLines(content) {
  return content
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)
    .map(fromTextEntry);
}

/**
 * Parse content into raw cards. Returns { format, raw, fallback }.
 */
export function parseContent(content, format = 'auto') {
  if (typeof content !== 'string') throw invalid('"content" must be a string.');
  if (!FORMATS.includes(format)) throw invalid(`"format" must be one of ${FORMATS.join(', ')}.`);
  if (content.length > LIMITS.importMaxChars) {
    throw invalid(`Content is too long (${content.length} characters; the limit is ${LIMITS.importMaxChars}).`);
  }
  const text = content.replace(/^\uFEFF/, '');
  const trimmed = text.trim();
  if (!trimmed) throw invalid('Content is empty.');
  let fmt = format;
  if (fmt === 'auto') {
    if (/^[[{]/.test(trimmed)) fmt = 'json';
    else if (looksLikeCsvWithHeader(trimmed)) fmt = 'csv';
    else if (looksLikeMarkdown(trimmed)) fmt = 'markdown';
    else fmt = 'lines';
  }
  const parsers = { json: parseJson, csv: parseCsvContent, markdown: parseMarkdown, lines: parseLines };
  const raw = parsers[fmt](trimmed);
  return { format: fmt, raw, fallback: format === 'auto' && fmt === 'lines' };
}

/** Normalize raw cards; returns { items, notesByIndex, skipped }. */
export function normalizeCards(raw) {
  const items = [];
  const notesByIndex = [];
  let skipped = 0;
  for (const r of raw) {
    const n = normalizeCard(r || {});
    if (!n) {
      skipped++;
      continue;
    }
    items.push(n.card);
    notesByIndex.push(n.notes);
  }
  return { items, notesByIndex, skipped };
}
