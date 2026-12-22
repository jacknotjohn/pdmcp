// PDF report for a pairwise session: the charts from the admin page plus the full text record.
// Built with pdfkit's standard Helvetica (no font files), so text is limited to the WinAnsi
// character set; anything outside it is transliterated or replaced (see winAnsi).
import PDFDocument from 'pdfkit';

const C = {
  text: '#1d1d1b',
  muted: '#6a6a64',
  border: '#deddd5',
  track: '#f0efe9',
  accent: '#2f5bd3',
  accentSoft: '#e6ecfb',
  ok: '#1f7a4d',
};
const PAGE = { size: 'LETTER', margin: 50 };

// Characters Helvetica's WinAnsi encoding has beyond Latin-1.
const WINANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const REPLACE = { '→': '->', '←': '<-', '↔': '<->', '≥': '>=', '≤': '<=', '≈': '~', '✓': 'v', '✔': 'v', '×': 'x', '\u2009': ' ', '\u202f': ' ', '\u00a0': ' ' };

/** Make text safe for the standard PDF fonts. */
export function winAnsi(input) {
  let out = '';
  for (const ch of String(input ?? '').normalize('NFC')) {
    const code = ch.codePointAt(0);
    if (REPLACE[ch] !== undefined) out += REPLACE[ch];
    else if (ch === '\n' || ch === '\t') out += ch;
    else if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WINANSI_EXTRA.has(ch)) out += ch;
    else {
      const base = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      out += /^[\x20-\x7e]+$/.test(base) ? base : '?';
    }
  }
  return out;
}

const mix = (a, b, t) => {
  const p = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fmtDate = (iso) => (iso ? new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');

/**
 * @returns {Promise<Buffer>}
 */
export function buildPdfReport(ctx, results) {
  const doc = new PDFDocument({ ...PAGE, bufferPages: true, info: { Title: winAnsi(ctx.session.title), Creator: 'productprioritization' } });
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
  const para = (text, { size = 10, color = C.text, bold = false, indent = 0 } = {}) => {
    font(bold, size, color);
    ensure(doc.heightOfString(winAnsi(text), { width: W - indent }) + 2);
    doc.text(winAnsi(text), L + indent, doc.y, { width: W - indent });
  };

  const ex = results.exercise;
  const sess = results.session;
  const st = sess.settings;
  const rk = (r) => `${r.rank}${r.tied ? '=' : ''}`;

  // Title block
  font(true, 22).text(winAnsi(ctx.session.title), L, doc.y, { width: W });
  doc.moveDown(0.2);
  const status = sess.status === 'closed' ? `Final results, closed ${fmtDate(sess.closed_at)}` : `Results so far (voting is ${sess.status})`;
  para(`Pairwise prioritization · ${status}`, { color: C.muted });
  para(
    `${results.totals.active_participants} of ${results.totals.participants} people voted · ${plural(ex.comparisons, 'comparison')} · ${plural(ex.skips, 'skip')} · ${plural(results.totals.items, 'card')}`,
    { color: C.muted },
  );

  // Overall ranking chart
  heading('Overall ranking');
  para('Each bar is the 95% confidence band; the tick is the rating. 1500 is average; +100 means about a 64% chance of being picked over an average card. "=" marks an exact tie.', { size: 9, color: C.muted });
  doc.moveDown(0.5);
  if (!ex.ranking.length) para('No comparisons yet.', { color: C.muted });
  else rankingChart(ex.ranking);

  // Groups
  const groups = Object.keys(ex.by_group).filter((g) => ex.by_group[g].length);
  if (groups.length >= 2) groupChart(groups);
  else if (Object.keys(ex.by_group).length) {
    heading('Groups');
    para('Fewer than two groups have votes, so there is nothing to compare yet.', { color: C.muted });
  }

  // Participation
  heading('Participation');
  if (!results.participation.length) para('Nobody has joined.', { color: C.muted });
  else participationChart(results.participation);

  // Reasons and comments
  if (ex.reasons.length) {
    heading(`Reasons given (${ex.reasons.length})`);
    for (const r of ex.reasons) {
      const who = [r.participant, r.group].filter(Boolean).join(', ');
      const pick = r.winner ? `chose ${r.winner} over ${r.winner === r.a ? r.b : r.a}` : `skipped ${r.a} vs ${r.b}`;
      para(`${who}: ${pick}`, { bold: true, size: 9.5 });
      para(`"${r.reason}"`, { size: 9.5, indent: 10 });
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

  // Cards
  heading('Cards');
  const rankOf = new Map(ex.ranking.map((r) => [r.item_id, rk(r)]));
  // Ranked cards first, in ranking order; then unranked and removed cards in their original order.
  const order = new Map(ex.ranking.map((r, i) => [r.item_id, i]));
  const cards = [...ctx.allItems].sort((a, b) => (order.get(a.id) ?? 1e6 + (a.removed_at ? 1e6 : 0)) - (order.get(b.id) ?? 1e6 + (b.removed_at ? 1e6 : 0)));
  for (const it of cards) {
    const prefix = it.removed_at ? '(removed) ' : rankOf.has(it.id) ? `#${rankOf.get(it.id)} ` : '';
    ensure(40);
    para(`${prefix}${it.title}`, { bold: true });
    para(it.description || 'No description.', { size: 9.5, color: it.description ? C.text : C.muted });
    if (it.link) para(it.link, { size: 9, color: C.accent });
    doc.moveDown(0.5);
  }

  // Session details and method
  heading('Session details');
  const details = [
    ['Created', fmtDate(sess.created_at)],
    ['Voting opened', fmtDate(sess.published_at) || 'not yet'],
    ['Voting closed', sess.closed_at ? `${fmtDate(sess.closed_at)} (${sess.close_reason || 'closed'})` : 'still open'],
    ['Deadline', st.deadline ? fmtDate(st.deadline) : 'none'],
    ['Comparisons per person', `${st.target} (suggested minimum)`],
    ['Groups', st.groups.length ? st.groups.join(', ') : 'none'],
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
  para(`Method: ${ex.method}.`, { size: 8.5, color: C.muted });

  // Footer on every page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    font(false, 8, C.muted).text(fit(`${ctx.session.title} · page ${i + 1} of ${range.count}`, W), L, doc.page.height - 32, { width: W, align: 'center', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
  doc.end();
  return done;

  function axisFor(rows) {
    const lo = Math.floor(Math.min(1500, ...rows.map((r) => r.ci_low)) / 100) * 100;
    const hi = Math.ceil(Math.max(1500, ...rows.map((r) => r.ci_high)) / 100) * 100;
    const step = hi - lo > 1200 ? 400 : hi - lo > 600 ? 200 : 100;
    return { lo, hi: Math.max(hi, lo + 100), step };
  }

  function rankingChart(rows) {
    const col = { rank: L, title: L + 26, band: L + 212, rating: L + 384, wl: L + 426 };
    const bandW = 162;
    const { lo, hi, step } = axisFor(rows);
    const xOf = (v) => col.band + (bandW * (v - lo)) / (hi - lo);
    const rowH = 20;

    const header = () => {
      ensure(rowH * 3);
      const y = doc.y;
      font(true, 8.5, C.muted);
      doc.text('#', col.rank, y, { width: 22, align: 'right', lineBreak: false });
      doc.text('Feature', col.title, y, { lineBreak: false });
      doc.text('Rating', col.rating, y, { width: 36, align: 'right', lineBreak: false });
      doc.text('W-L', col.wl, y, { width: W - (col.wl - L), align: 'right', lineBreak: false });
      for (let v = lo; v <= hi; v += step) doc.text(String(v), xOf(v) - 15, y, { width: 30, align: 'center', lineBreak: false });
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
      // grid
      for (let v = lo; v <= hi; v += step) {
        doc.save().moveTo(xOf(v), y).lineTo(xOf(v), y + rowH).lineWidth(v === 1500 ? 0.8 : 0.4).strokeColor(v === 1500 ? C.muted : C.border);
        if (v === 1500) doc.dash(2, { space: 2 });
        doc.stroke().restore();
      }
      font(true, 9.5).text(rk(r), col.rank, mid - 5, { width: 22, align: 'right', lineBreak: false });
      font(false, 9.5).text(fit(r.title, col.band - col.title - 10), col.title, mid - 5, { lineBreak: false });
      const x1 = xOf(Math.max(lo, r.ci_low));
      const x2 = xOf(Math.min(hi, r.ci_high));
      doc.save().roundedRect(x1, mid - 4, Math.max(2, x2 - x1), 8, 4).fillAndStroke(C.accentSoft, C.accent).restore();
      doc.save().rect(xOf(r.rating) - 1.2, mid - 7, 2.4, 14).fill(C.accent).restore();
      font(false, 9.5).text(String(r.rating), col.rating, mid - 5, { width: 36, align: 'right', lineBreak: false });
      font(false, 9.5, C.muted).text(`${r.wins}-${r.losses}${r.skips ? ` · ${r.skips} skip${r.skips === 1 ? '' : 's'}` : ''}`, col.wl, mid - 5, { width: W - (col.wl - L), align: 'right', lineBreak: false });
      doc.y = y + rowH;
    }
    doc.x = L;
  }

  function groupChart(groups) {
    heading('Where groups differ');
    para('Rank of each card within each group (darker = higher). Spread is the gap between the highest and lowest group rank.', { size: 9, color: C.muted });
    doc.moveDown(0.5);
    const ranks = Object.fromEntries(groups.map((g) => [g, new Map(ex.by_group[g].map((r) => [r.item_id, r]))]));
    const n = ex.ranking.length;
    const titleW = 190;
    const spreadW = 44;
    const cellW = Math.min(64, (W - 26 - titleW - spreadW) / groups.length);
    const x0 = L + 26 + titleW;
    const rowH = 18;
    const header = () => {
      ensure(rowH * 3);
      const y = doc.y;
      font(true, 8.5, C.muted);
      doc.text('#', L, y, { width: 22, align: 'right', lineBreak: false });
      doc.text('Feature', L + 26, y, { lineBreak: false });
      groups.forEach((g, i) => doc.text(fit(g, cellW - 4), x0 + i * cellW, y, { width: cellW, align: 'center', lineBreak: false }));
      doc.text('Spread', x0 + groups.length * cellW, y, { width: spreadW, align: 'right', lineBreak: false });
      doc.y = y + 14;
    };
    header();
    const spreads = [];
    for (const r of ex.ranking) {
      if (doc.y + rowH > bottom()) {
        doc.addPage();
        header();
      }
      const y = doc.y;
      font(false, 9).text(rk(r), L, y + 5, { width: 22, align: 'right', lineBreak: false });
      doc.text(fit(r.title, titleW - 8), L + 26, y + 5, { lineBreak: false });
      const got = [];
      groups.forEach((g, i) => {
        const gr = ranks[g].get(r.item_id);
        const x = x0 + i * cellW;
        if (!gr) {
          font(false, 9, C.muted).text('-', x, y + 5, { width: cellW, align: 'center', lineBreak: false });
          return;
        }
        got.push(gr.rank);
        const t = n > 1 ? (gr.rank - 1) / (n - 1) : 0;
        doc.save().rect(x + 1, y + 1, cellW - 2, rowH - 2).fill(mix(C.accent, C.accentSoft, t)).restore();
        font(true, 9, t < 0.5 ? '#ffffff' : C.text).text(`${gr.rank}${gr.tied ? '=' : ''}`, x, y + 5, { width: cellW, align: 'center', lineBreak: false });
      });
      const spread = got.length >= 2 ? Math.max(...got) - Math.min(...got) : 0;
      spreads.push({ r, spread, got });
      font(spread >= Math.max(2, Math.ceil(n / 4)), 9, spread >= Math.max(2, Math.ceil(n / 4)) ? C.text : C.muted).text(String(spread), x0 + groups.length * cellW, y + 5, { width: spreadW, align: 'right', lineBreak: false });
      doc.y = y + rowH;
    }
    doc.x = L;
    const big = spreads.filter((s) => s.spread >= 2).sort((a, b) => b.spread - a.spread).slice(0, 3);
    if (big.length) {
      doc.moveDown(0.6);
      para('Biggest disagreements', { bold: true, size: 10 });
      for (const s of big) {
        const parts = groups.filter((g) => ranks[g].get(s.r.item_id)).map((g) => `${g} #${ranks[g].get(s.r.item_id).rank}`);
        para(`${s.r.title}: ${parts.join(', ')}`, { size: 9.5, indent: 10 });
      }
    }
  }

  function participationChart(people) {
    const nameW = 170;
    const groupW = 100;
    const barX = L + nameW + groupW;
    const barW = 160;
    const rowH = 16;
    const maxShown = Math.max(...people.map((p) => Math.max(p.answered, p.target)), 1);
    for (const p of people) {
      ensure(rowH);
      const y = doc.y;
      font(false, 9.5).text(fit(p.name, nameW - 8), L, y + 3, { lineBreak: false });
      font(false, 9, C.muted).text(fit(p.group || '-', groupW - 8), L + nameW, y + 3, { lineBreak: false });
      doc.save().roundedRect(barX, y + 4, barW, 8, 4).fill(C.track).restore();
      const filled = (barW * Math.min(p.answered, maxShown)) / maxShown;
      if (filled > 0) doc.save().roundedRect(barX, y + 4, Math.max(4, filled), 8, 4).fill(p.answered >= p.target ? C.ok : C.accent).restore();
      const tx = barX + (barW * p.target) / maxShown;
      doc.save().moveTo(tx, y + 1).lineTo(tx, y + 15).lineWidth(1).strokeColor(C.text).stroke().restore();
      font(false, 9, C.muted).text(`${p.answered} / ${p.target}`, barX + barW + 8, y + 3, { lineBreak: false });
      doc.y = y + rowH;
    }
    doc.x = L;
    doc.moveDown(0.3);
    para('The line marks each person\'s target (a suggested minimum); green bars reached it.', { size: 8.5, color: C.muted });
  }
}
