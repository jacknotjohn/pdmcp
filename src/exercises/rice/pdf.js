// PDF reports for a RICE session: the full report (ranking with factor spreads, value vs effort,
// groups, notes) and the contested report (high vs low notes side by side). Standard Helvetica
// only, so all text goes through winAnsi.
import PDFDocument from 'pdfkit';
import { winAnsi } from '../pairwise/pdf.js';
import { FACTORS, STEPS, stepPosition } from './scoring.js';

const C = {
  text: '#1d1d1b',
  muted: '#6a6a64',
  border: '#deddd5',
  track: '#f0efe9',
  accent: '#2f5bd3',
  accentSoft: '#e6ecfb',
  warn: '#b5522b',
  warnSoft: '#f8e6dc',
  ok: '#1f7a4d',
};
const NAME = { reach: 'Reach', impact: 'Impact', confidence: 'Confidence', effort: 'Effort' };
const fmt = (v) => (v === null || v === undefined ? '-' : String(Math.round(v * 100) / 100));
const fv = (f, v) => (v === null || v === undefined ? '-' : f === 'confidence' ? `${fmt(v)}%` : fmt(v));
const fmtDate = (iso) => (iso ? new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const rk = (r) => (r.rank === null ? '-' : `${r.rank}${r.tied ? '=' : ''}`);

function makeDoc(title) {
  const doc = new PDFDocument({ size: 'LETTER', margin: 50, bufferPages: true, info: { Title: winAnsi(title), Creator: 'PdMCP' } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const L = doc.page.margins.left;
  const W = doc.page.width - L - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (h) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const font = (bold, size, color = C.text) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
  const fit = (text, width) => {
    let t = winAnsi(text);
    if (doc.widthOfString(t) <= width) return t;
    while (t.length > 1 && doc.widthOfString(`${t}...`) > width) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };
  const heading = (text) => {
    ensure(60);
    doc.moveDown(0.8);
    font(true, 14).text(winAnsi(text), L, doc.y, { width: W });
    doc.moveDown(0.3);
  };
  const para = (text, { size = 10, color = C.text, bold = false, indent = 0, width = W - indent } = {}) => {
    font(bold, size, color);
    ensure(doc.heightOfString(winAnsi(text), { width }) + 2);
    doc.text(winAnsi(text), L + indent, doc.y, { width });
  };
  const finish = () => {
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const keep = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      font(false, 8, C.muted).text(fit(`${title} · page ${i + 1} of ${range.count}`, W), L, doc.page.height - 32, { width: W, align: 'center', lineBreak: false });
      doc.page.margins.bottom = keep;
    }
    doc.end();
    return done;
  };
  return { doc, L, W, bottom, ensure, font, fit, heading, para, finish };
}

/** Scale helpers for a factor's spread strip: maps a value to 0..1. */
function scaleFor(f, rows) {
  if (f === 'confidence') return (v) => (v - 50) / 50;
  if (f === 'effort') {
    const vals = rows.flatMap((r) => [r.factors.effort.min, r.factors.effort.max, r.factors.effort.value]).filter((v) => v > 0);
    const lo = Math.log(Math.min(...vals, 1));
    const hi = Math.log(Math.max(...vals, 2));
    return (v) => (hi === lo ? 0.5 : (Math.log(v) - lo) / (hi - lo));
  }
  return (v) => stepPosition(v) / (STEPS.length - 1);
}

/** @returns {Promise<Buffer>} */
export function buildRicePdf(ctx, results) {
  const P = makeDoc(ctx.session.title);
  const { doc, L, W, bottom, ensure, font, fit, heading, para } = P;
  const ex = results.exercise;
  const sess = results.session;
  const st = sess.settings;

  font(true, 22).text(winAnsi(ctx.session.title), L, doc.y, { width: W });
  doc.moveDown(0.2);
  const status = sess.status === 'closed' ? `Final results, closed ${fmtDate(sess.closed_at)}` : `Results so far (voting is ${sess.status})`;
  para(`RICE scoring · ${status}`, { color: C.muted });
  para(`${results.totals.active_participants} of ${results.totals.participants} people answered · ${plural(ex.answers, 'card answer')} · ${plural(ex.skips, 'skip')} · ${plural(results.totals.items, 'card')} · Effort in ${ex.effort_unit}`, { color: C.muted });

  heading('Ranking');
  para('Score = Reach x Impact x Confidence / Effort, from each factor\'s median. Each strip shows a factor\'s estimates: the line spans lowest to highest, the box the middle half, the tick the median (log scale for Effort). A solid square marks a locked value. Orange marks a contested factor.', { size: 9, color: C.muted });
  doc.moveDown(0.5);
  rankingChart(ex.ranking);

  const flagged = ex.ranking.filter((r) => r.flags.needs_estimates);
  if (flagged.length) {
    doc.moveDown(0.5);
    para('Needs estimates (no score)', { bold: true });
    for (const r of flagged) para(`${r.title}: nobody estimated ${FACTORS.filter((f) => r.factors[f].source === 'none').map((f) => NAME[f]).join(', ')}`, { size: 9.5, indent: 10 });
  }

  const scored = ex.ranking.filter((r) => r.score !== null);
  if (scored.length) scatter(scored);

  const groups = Object.keys(ex.by_group).filter((g) => ex.by_group[g].length);
  if (groups.length) groupTable(groups);

  if (ex.contested.length) {
    heading(`Contested (${ex.contested.length})`);
    for (const c of ex.contested) {
      para(`${c.title}: ${NAME[c.factor]} ${fv(c.factor, c.overall.min)} to ${fv(c.factor, c.overall.max)} (${Object.entries(c.by_group).map(([g, s]) => `${g} ${fv(c.factor, s.median)}`).join(', ')})`, { size: 9.5 });
    }
    para('The contested report puts the notes of high and low estimators side by side.', { size: 9, color: C.muted });
  }

  heading('Participation');
  if (!results.participation.length) para('Nobody has joined.', { color: C.muted });
  for (const p of results.participation) {
    ensure(16);
    const y = doc.y;
    font(false, 9.5).text(fit(p.name, 170), L, y, { lineBreak: false });
    font(false, 9, C.muted).text(fit(p.group || '-', 100), L + 180, y, { lineBreak: false });
    const barX = L + 290;
    doc.save().roundedRect(barX, y + 1, 150, 8, 4).fill(C.track).restore();
    const w = p.target ? (150 * Math.min(p.answered, p.target)) / p.target : 0;
    if (w > 0) doc.save().roundedRect(barX, y + 1, Math.max(4, w), 8, 4).fill(p.answered >= p.target ? C.ok : C.accent).restore();
    font(false, 9, C.muted).text(`${p.answered} / ${p.target}`, barX + 158, y, { lineBreak: false });
    doc.y = y + 16;
  }
  doc.x = L;

  if (ex.notes.length) {
    heading(`Notes (${ex.notes.length})`);
    for (const n of ex.notes) {
      const vals = Object.entries(n.estimates || {}).map(([f, v]) => `${NAME[f]} ${v === null ? "don't know" : fv(f, v)}`).join(', ');
      para(`${n.title} · ${[n.participant, n.group].filter(Boolean).join(', ')}${n.skipped ? ' · skipped' : vals ? ` · ${vals}` : ''}`, { bold: true, size: 9.5 });
      para(`"${n.note}"`, { size: 9.5, indent: 10 });
      doc.moveDown(0.3);
    }
  }
  if (results.comments.length) {
    heading(`Comments on cards (${results.comments.length})`);
    for (const c of results.comments) {
      para(`${c.item_title} (${[c.participant, c.group].filter(Boolean).join(', ')})`, { bold: true, size: 9.5 });
      para(`"${c.text}"`, { size: 9.5, indent: 10 });
      doc.moveDown(0.3);
    }
  }

  heading('Cards');
  for (const r of ex.ranking) {
    const it = ctx.items.find((i) => i.id === r.item_id);
    if (!it) continue;
    ensure(40);
    para(`${r.rank === null ? '' : `#${rk(r)} `}${it.title}`, { bold: true });
    para(it.description || 'No description.', { size: 9.5, color: it.description ? C.text : C.muted });
    const k = it.data?.known || {};
    const kn = FACTORS.filter((f) => k[f]).map((f) => `${NAME[f]} ${fv(f, k[f].value)} (${k[f].mode})`);
    if (kn.length) para(`Known: ${kn.join(', ')}`, { size: 9, color: C.muted });
    if (it.link) para(it.link, { size: 9, color: C.accent });
    doc.moveDown(0.5);
  }

  heading('Session details');
  const details = [
    ['Created', fmtDate(sess.created_at)],
    ['Voting opened', fmtDate(sess.published_at) || 'not yet'],
    ['Voting closed', sess.closed_at ? `${fmtDate(sess.closed_at)} (${sess.close_reason || 'closed'})` : 'still open'],
    ['Deadline', st.deadline ? fmtDate(st.deadline) : 'none'],
    ['Groups', st.groups.length ? st.groups.join(', ') : 'none'],
    ...FACTORS.map((f) => [`${NAME[f]} estimated by`, ex.assignment[f]]),
    ['Effort unit', ex.effort_unit],
    ['Results visible to', st.results_visibility === 'admin' ? 'admin only' : 'participants after close'],
  ];
  for (const [k, v] of details) {
    ensure(16);
    const y = doc.y;
    font(false, 9.5, C.muted).text(winAnsi(k), L, y, { width: 140 });
    font(false, 9.5).text(winAnsi(v), L + 150, y, { width: W - 150 });
    doc.moveDown(0.2);
  }
  doc.moveDown(0.6);
  para(`Method: ${ex.method}`, { size: 8.5, color: C.muted });
  return P.finish();

  function rankingChart(rows) {
    const col = { rank: L, title: L + 26, score: L + 196 };
    const scoreW = 60;
    const stripX = L + 262;
    const stripW = (W - (stripX - L)) / 4;
    const rowH = 22;
    const max = Math.max(...rows.map((r) => r.score ?? 0), 0.0001);
    const scales = Object.fromEntries(FACTORS.map((f) => [f, scaleFor(f, rows)]));
    const header = () => {
      ensure(rowH * 3);
      const y = doc.y;
      font(true, 8.5, C.muted);
      doc.text('#', col.rank, y, { width: 22, align: 'right', lineBreak: false });
      doc.text('Feature', col.title, y, { lineBreak: false });
      doc.text('Score', col.score, y, { width: scoreW, lineBreak: false });
      FACTORS.forEach((f, i) => doc.text(NAME[f], stripX + i * stripW, y, { width: stripW - 6, align: 'center', lineBreak: false }));
      doc.y = y + 14;
    };
    header();
    for (const r of rows) {
      if (doc.y + rowH > bottom()) {
        doc.addPage();
        header();
      }
      const y = doc.y;
      const mid = y + rowH / 2;
      doc.save().moveTo(L, y + rowH).lineTo(L + W, y + rowH).lineWidth(0.4).strokeColor(C.border).stroke().restore();
      font(true, 9.5).text(rk(r), col.rank, mid - 5, { width: 22, align: 'right', lineBreak: false });
      const tag = r.flags.needs_estimates ? ' (needs estimates)' : r.flags.thin ? ' (thin)' : '';
      font(false, 9.5).text(fit(r.title, col.score - col.title - 8 - (tag ? doc.widthOfString(tag) : 0)) + tag, col.title, mid - 5, { lineBreak: false });
      if (r.score !== null) {
        const bw = Math.max(2, ((scoreW - 4) * r.score) / max);
        doc.save().roundedRect(col.score, mid - 7, bw, 5, 2).fill(C.accent).restore();
        font(false, 8.5).text(fmt(r.score), col.score, mid, { width: scoreW, lineBreak: false });
      } else font(false, 9, C.muted).text('-', col.score, mid - 5, { lineBreak: false });
      FACTORS.forEach((f, i) => strip(r.factors[f], scales[f], stripX + i * stripW + 4, stripW - 14, mid, f));
      doc.y = y + rowH;
    }
    doc.x = L;
  }

  function strip(x, scale, x0, w, mid, f) {
    doc.save().moveTo(x0, mid).lineTo(x0 + w, mid).lineWidth(0.5).strokeColor(C.border).stroke().restore();
    const X = (v) => x0 + w * Math.max(0, Math.min(1, scale(v)));
    const color = x.contested ? C.warn : C.accent;
    const soft = x.contested ? C.warnSoft : C.accentSoft;
    if (x.source === 'locked') {
      doc.save().rect(X(x.value) - 3, mid - 3, 6, 6).fill(C.text).restore();
    } else if (x.count) {
      doc.save().moveTo(X(x.min), mid).lineTo(X(x.max), mid).lineWidth(1).strokeColor(color).stroke().restore();
      doc.save().rect(X(x.q1), mid - 4, Math.max(1.5, X(x.q3) - X(x.q1)), 8).fillAndStroke(soft, color).restore();
      doc.save().rect(X(x.median) - 1, mid - 6, 2, 12).fill(color).restore();
    } else if (x.source === 'overall') {
      doc.save().circle(X(x.value), mid, 2.5).fill(C.muted).restore();
    } else {
      font(false, 7.5, C.muted).text('none', x0, mid - 4, { width: w, align: 'center', lineBreak: false });
    }
    font(false, 7, C.muted).text(fv(f, x.value), x0 + w + 1, mid - 3.5, { width: 16, lineBreak: false });
  }

  function scatter(rows) {
    heading('Value vs effort');
    para('Value = Reach x Impact x Confidence (y); Effort on a log scale (x). Top left is the best return. Numbers are ranks.', { size: 9, color: C.muted });
    doc.moveDown(0.4);
    const H = 220;
    ensure(H + 40);
    const x0 = L + 34;
    const y0 = doc.y + 6;
    const w = W - 50;
    const effs = rows.map((r) => r.effort);
    const vals = rows.map((r) => r.value);
    const eLo = Math.log(Math.min(...effs) / 1.3);
    const eHi = Math.log(Math.max(...effs) * 1.3);
    const vHi = Math.max(...vals) * 1.1 || 1;
    const X = (e) => x0 + (w * (Math.log(e) - eLo)) / (eHi - eLo || 1);
    const Y = (v) => y0 + H - (H * v) / vHi;
    doc.save().rect(x0, y0, w, H).lineWidth(0.6).strokeColor(C.border).stroke().restore();
    for (let i = 0; i <= 4; i++) {
      const v = (vHi * i) / 4;
      doc.save().moveTo(x0, Y(v)).lineTo(x0 + w, Y(v)).lineWidth(0.3).strokeColor(C.border).stroke().restore();
      font(false, 7.5, C.muted).text(fmt(v), L, Y(v) - 4, { width: 30, align: 'right', lineBreak: false });
    }
    const ticks = [0.25, 0.5, 1, 2, 3, 5, 10, 20, 50, 100].filter((t) => Math.log(t) >= eLo && Math.log(t) <= eHi);
    for (const t of ticks) {
      doc.save().moveTo(X(t), y0).lineTo(X(t), y0 + H).lineWidth(0.3).strokeColor(C.border).stroke().restore();
      font(false, 7.5, C.muted).text(fmt(t), X(t) - 15, y0 + H + 3, { width: 30, align: 'center', lineBreak: false });
    }
    font(false, 8, C.muted).text(`Effort (${ex.effort_unit})`, x0, y0 + H + 14, { width: w, align: 'center', lineBreak: false });
    for (const r of rows) {
      const contested = r.flags.contested.length > 0;
      doc.save().circle(X(r.effort), Y(r.value), 7).fillAndStroke(contested ? C.warnSoft : C.accentSoft, contested ? C.warn : C.accent).restore();
      font(true, 7, C.text).text(String(r.rank), X(r.effort) - 7, Y(r.value) - 3, { width: 14, align: 'center', lineBreak: false });
    }
    doc.x = L;
    doc.y = y0 + H + 30;
    font(false, 8.5, C.muted);
    const legend = rows.map((r) => `${r.rank}. ${r.title}`).join('   ');
    para(legend, { size: 8.5, color: C.muted });
  }

  function groupTable(groups) {
    heading('By group');
    para('Each group\'s score uses its own medians for the factors it estimated and the overall value for the rest. Cells show rank and score.', { size: 9, color: C.muted });
    doc.moveDown(0.5);
    const rows = Object.fromEntries(groups.map((g) => [g, new Map(ex.by_group[g].map((r) => [r.item_id, r]))]));
    const titleW = 180;
    const cellW = Math.min(80, (W - 26 - titleW) / groups.length);
    const x0 = L + 26 + titleW;
    const rowH = 18;
    const n = ex.ranking.length;
    const header = () => {
      ensure(rowH * 3);
      const y = doc.y;
      font(true, 8.5, C.muted);
      doc.text('#', L, y, { width: 22, align: 'right', lineBreak: false });
      doc.text('Feature', L + 26, y, { lineBreak: false });
      groups.forEach((g, i) => doc.text(fit(g, cellW - 4), x0 + i * cellW, y, { width: cellW, align: 'center', lineBreak: false }));
      doc.y = y + 14;
    };
    header();
    for (const r of ex.ranking) {
      if (doc.y + rowH > bottom()) {
        doc.addPage();
        header();
      }
      const y = doc.y;
      font(false, 9).text(rk(r), L, y + 5, { width: 22, align: 'right', lineBreak: false });
      doc.text(fit(r.title, titleW - 8), L + 26, y + 5, { lineBreak: false });
      groups.forEach((g, i) => {
        const gr = rows[g].get(r.item_id);
        const x = x0 + i * cellW;
        if (!gr || gr.rank === null) {
          font(false, 9, C.muted).text('-', x, y + 5, { width: cellW, align: 'center', lineBreak: false });
          return;
        }
        const t = n > 1 ? (gr.rank - 1) / (n - 1) : 0;
        doc.save().rect(x + 1, y + 1, cellW - 2, rowH - 2).fill(t < 0.34 ? C.accent : t < 0.67 ? '#9fb3ea' : C.accentSoft).restore();
        font(true, 8.5, t < 0.34 ? '#ffffff' : C.text).text(`${rk(gr)} · ${fmt(gr.score)}`, x, y + 5, { width: cellW, align: 'center', lineBreak: false });
      });
      doc.y = y + rowH;
    }
    doc.x = L;
  }
}

/** @returns {Promise<Buffer>} */
export function buildContestedPdf(ctx, results) {
  const P = makeDoc(`Contested estimates: ${ctx.session.title}`);
  const { doc, L, W, ensure, font, heading, para } = P;
  const ex = results.exercise;
  font(true, 20).text(winAnsi(`Contested estimates: ${ctx.session.title}`), L, doc.y, { width: W });
  doc.moveDown(0.3);
  para('Cards where estimates disagree: Effort quartiles more than 2.5x apart; Reach or Impact quartiles 2+ steps apart; Confidence both 50% and 100% (at least 3 estimates). High = at or above the upper quartile; low = at or below the lower quartile. Notes are quoted as written.', { size: 9, color: C.muted });
  if (!ex.contested.length) {
    doc.moveDown(1);
    para('No card is contested.');
    return P.finish();
  }
  for (const c of ex.contested) {
    const f = c.factor;
    heading(`${c.title}: ${NAME[f]}${f === 'effort' ? ` (${ex.effort_unit})` : ''}`);
    para(`Median ${fv(f, c.overall.median)}, middle half ${fv(f, c.overall.q1)} to ${fv(f, c.overall.q3)}, range ${fv(f, c.overall.min)} to ${fv(f, c.overall.max)}, ${c.overall.count} estimates.`, { size: 9.5 });
    doc.moveDown(0.3);
    for (const [g, s] of Object.entries(c.by_group)) {
      ensure(14);
      const y = doc.y;
      font(false, 9.5).text(winAnsi(g), L + 10, y, { width: 140, lineBreak: false });
      font(false, 9.5, C.muted).text(winAnsi(`median ${fv(f, s.median)} · ${fv(f, s.min)} to ${fv(f, s.max)} · ${plural(s.count, 'estimate')}`), L + 160, y, { lineBreak: false });
      doc.y = y + 14;
    }
    doc.x = L;
    doc.moveDown(0.5);
    // Two columns: high on the left, low on the right.
    const colW = (W - 20) / 2;
    const block = (e) => `${fv(f, e.value)} · ${[e.participant, e.group].filter(Boolean).join(', ')}\n${e.note ? `"${e.note}"` : '(no note)'}`;
    const hHigh = c.high.reduce((h, e) => h + doc.font('Helvetica').fontSize(9.5).heightOfString(winAnsi(block(e)), { width: colW }) + 6, 16);
    const hLow = c.low.reduce((h, e) => h + doc.font('Helvetica').fontSize(9.5).heightOfString(winAnsi(block(e)), { width: colW }) + 6, 16);
    ensure(Math.min(Math.max(hHigh, hLow), 400));
    const top = doc.y;
    const column = (title, list, x) => {
      let y = top;
      font(true, 10, title.startsWith('High') ? C.warn : C.accent).text(winAnsi(title), x, y, { width: colW });
      y += 16;
      if (!list.length) font(false, 9.5, C.muted).text('(nobody)', x, y, { width: colW });
      for (const e of list) {
        if (y + 30 > doc.page.height - doc.page.margins.bottom) break;
        font(false, 9.5).text(winAnsi(block(e)), x, y, { width: colW });
        y = doc.y + 6;
      }
      return y;
    };
    const y1 = column(`High (${c.high.length})`, c.high, L);
    const y2 = column(`Low (${c.low.length})`, c.low, L + colW + 20);
    doc.x = L;
    doc.y = Math.max(y1, y2) + 4;
  }
  return P.finish();
}
