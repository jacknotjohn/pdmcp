// The acceptance proof (constitution VII): a scripted agent drives the MCP server through the
// setup loop, three stakeholders vote in real browsers, and the agent gets the right ranking back.
import { test, expect } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const TRUE_ORDER = ['Single sign-on', 'Usage alerts', 'Bulk edit', 'Audit log', 'Dark mode', 'CSV export', 'Mobile app', 'Custom themes'];
const rank = (title) => TRUE_ORDER.indexOf(title);

// What a PM might paste: a duplicate, missing descriptions, mixed formatting.
const MESSY = `# Feature ideas for Q3
- **Single sign-on**: enterprise customers sign in with Okta or Azure AD
- Usage alerts - warn customers before they hit plan limits
- Bulk edit
- Audit log
- Dark mode
- Dark-mode support
- CSV export: download any table
- Mobile app
- Custom themes`;

// The PM's answers to the agent's questions.
const PM_DESCRIPTIONS = {
  'Bulk edit': 'Change owners and due dates on many records at once.',
  'Audit log': 'See who changed what and when, for compliance reviews.',
  'Dark mode': 'A dark color scheme for late-night work.',
  'Mobile app': 'Approve requests from a phone.',
  'Custom themes': 'Brand colors and logos for customer workspaces.',
};

async function tool(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) throw new Error(`${name} failed: ${r.content[0].text}`);
  return JSON.parse(r.content[0].text);
}

async function voteInBrowser(page, { keepGoingTo = null, comment = null, reason = null } = {}) {
  let answered = 0;
  for (;;) {
    const done = page.getByRole('heading', { name: /Thanks, you are done!|compared every pair/ });
    const pair = page.locator('.card-wrap[data-side=a] .card-title');
    await expect(done.or(pair)).toBeVisible();
    if (await done.isVisible()) {
      const keep = page.getByRole('button', { name: 'Keep going' });
      if (keepGoingTo && answered < keepGoingTo && (await keep.isVisible())) {
        await keep.click();
        continue;
      }
      return answered;
    }
    if (keepGoingTo && answered >= keepGoingTo) return answered;
    const a = await page.locator('.card-wrap[data-side=a] .card-title').textContent();
    const b = await page.locator('.card-wrap[data-side=b] .card-title').textContent();
    if (comment && answered === 0) {
      await page.locator('.card-wrap[data-side=a]').getByRole('button', { name: 'Comment' }).click();
      await page.locator('.card-wrap[data-side=a] textarea').fill(comment);
      await page.getByRole('button', { name: 'Save comment' }).click();
      await expect(page.getByText('Comment saved')).toBeVisible();
    }
    const side = rank(a) < rank(b) ? 'a' : 'b';
    const before = await page.locator('.vote-head [aria-live]').textContent();
    if (reason && answered === 1) {
      // With focus in the reason box, arrow keys edit text; a person clicks the card instead.
      await page.locator('#why').fill(reason);
      await page.locator(`.card-wrap[data-side=${side}] .card-choice`).click();
    } else {
      await page.keyboard.press(side === 'a' ? 'ArrowLeft' : 'ArrowRight');
    }
    answered++;
    await expect(page.locator('.vote-head [aria-live]').or(done)).not.toHaveText(before);
  }
}

test('agent sets up via MCP, stakeholders vote in browsers, ranking is recovered', async ({ browser, baseURL }) => {
  const client = new Client({ name: 'scripted-agent', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`)));
  expect(client.getInstructions()).toMatch(/confirm/i);

  // 1. Template and import: the service flags what the agent should ask its PM about.
  const template = await tool(client, 'get_card_template');
  expect(template.schema.properties.title.maxLength).toBe(80);
  const preview = await tool(client, 'import_features', { content: MESSY });
  expect(preview.count).toBe(9);
  const codes = preview.warnings.map((w) => w.code);
  expect(codes).toContain('DUPLICATE_LIKELY');
  expect(codes).toContain('MISSING_DESCRIPTION');
  const dup = preview.warnings.find((w) => w.code === 'DUPLICATE_LIKELY');
  expect(dup.items.map((i) => preview.items[i].title)).toEqual(['Dark mode', 'Dark-mode support']);
  expect(preview.suggested_questions.join(' ')).toMatch(/same feature/);
  console.log('Agent would ask the PM:\n - ' + preview.suggested_questions.join('\n - '));

  // 2. Draft as imported, then revise with the PM's answers: drop the duplicate, add descriptions.
  const created = await tool(client, 'create_session', { title: 'Q3 roadmap', items: preview.items, groups: ['Eng', 'Sales'] });
  expect(created.session.status).toBe('draft');
  const admin = created.admin_token;
  let check = await tool(client, 'validate_session', { admin_token: admin });
  expect(check.ready).toBe(true);
  expect(check.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['DUPLICATE_LIKELY', 'MISSING_DESCRIPTION']));
  const dupItem = created.session.items.find((i) => i.title === 'Dark-mode support');
  await tool(client, 'remove_item', { admin_token: admin, item_id: dupItem.id });
  for (const it of created.session.items.filter((i) => PM_DESCRIPTIONS[i.title])) {
    await tool(client, 'update_item', { admin_token: admin, item_id: it.id, description: PM_DESCRIPTIONS[it.title] });
  }
  check = await tool(client, 'validate_session', { admin_token: admin });
  expect(check.warnings.map((w) => w.code)).not.toContain('DUPLICATE_LIKELY');
  expect(check.warnings.map((w) => w.code)).not.toContain('MISSING_DESCRIPTION');

  // 3. Publish (after "PM confirmation") and hand out links.
  const published = await tool(client, 'publish_session', { admin_token: admin });
  expect(published.session.status).toBe('open');
  expect(published.session.items).toHaveLength(8);
  const people = await tool(client, 'add_participants', {
    admin_token: admin,
    participants: [
      { name: 'Ana', group: 'Eng' },
      { name: 'Raj', group: 'Sales' },
    ],
  });

  // 4. Three stakeholders vote in separate browsers: two personal links, one open link.
  const [ana, raj, kim] = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext({ viewport: { width: 390, height: 844 } })]);
  const anaPage = await ana.newPage();
  const rajPage = await raj.newPage();
  const kimPage = await kim.newPage();
  await anaPage.goto(people.participants[0].link);
  await rajPage.goto(people.participants[1].link);
  await kimPage.goto(published.links.open);
  await kimPage.getByLabel(/Your name/).fill('Kim');
  await kimPage.getByLabel('Sales').check();
  await kimPage.getByRole('button', { name: 'Start comparing' }).click();

  const target = published.session.settings.target; // 12 for 8 cards
  const [nAna, nRaj, nKim] = await Promise.all([
    voteInBrowser(anaPage, { comment: 'Is this the same as the Okta work?' }),
    voteInBrowser(rajPage, { reason: 'Customers ask about this every week' }),
    voteInBrowser(kimPage, { keepGoingTo: 28 }),
  ]);
  expect(nAna).toBe(target);
  expect(nRaj).toBe(target);
  expect(nKim).toBe(28);

  // 5. Agent checks status, closes, reads results.
  const status = await tool(client, 'get_status', { admin_token: admin });
  expect(status.participants.map((p) => p.answered).sort((x, y) => x - y)).toEqual([target, target, 28]);
  const closed = await tool(client, 'close_session', { admin_token: admin });
  expect(closed.status).toBe('closed');
  const results = await tool(client, 'get_results', { admin_token: admin });
  const ranked = results.exercise.ranking.map((r) => r.title);
  console.log('Recovered ranking:', ranked.join(' > '));
  expect(ranked).toEqual(TRUE_ORDER);
  expect(results.exercise.by_group.Sales.map((r) => r.title).slice(0, 3)).toEqual(TRUE_ORDER.slice(0, 3));
  expect(results.comments[0].text).toBe('Is this the same as the Okta work?');
  expect(results.exercise.reasons.map((r) => r.reason)).toContain('Customers ask about this every week');

  // 6. Export everything by saving from download links (no copying contents), then confirm and
  //    delete the hosted copy.
  const jsonLink = await tool(client, 'export_session', { admin_token: admin, format: 'json' });
  expect(jsonLink.download_url).toMatch(/\/api\/v1\/downloads\//);
  const bundle = await (await fetch(jsonLink.download_url)).json();
  expect(bundle.items).toHaveLength(8); // the duplicate was removed while still a draft, so it is gone
  expect(bundle.items.map((i) => i.title)).not.toContain('Dark-mode support');
  expect(bundle.participants).toHaveLength(3);
  expect(bundle.responses).toHaveLength(target * 2 + 28);
  expect(bundle.markdown_report).toContain('## Overall ranking');
  const pdfLink = await tool(client, 'export_session', { admin_token: admin, format: 'pdf' });
  const pdf = await fetch(pdfLink.download_url);
  expect(pdf.headers.get('content-type')).toBe('application/pdf');
  expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
  await tool(client, 'confirm_export_and_delete', { admin_token: admin });
  const gone = await client.callTool({ name: 'get_session', arguments: { admin_token: admin } });
  expect(gone.isError).toBe(true);
  await anaPage.reload();
  await expect(anaPage.getByText(/not valid/)).toBeVisible();

  await client.close();
  await Promise.all([ana.close(), raj.close(), kim.close()]);
});

test('landing page offers three equal options with their tradeoffs', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('.choice');
  await expect(cards).toHaveCount(3);
  for (const label of ['Setup', 'Your effort', 'Your data', 'You need', 'Best for']) {
    await expect(page.locator('dt', { hasText: label })).toHaveCount(3);
  }
  await expect(page.getByRole('link', { name: 'Connect your agent' })).toHaveAttribute('href', '/connect');
  await expect(page.getByRole('link', { name: 'Create a session' })).toHaveAttribute('href', '/create');
  await expect(page.getByRole('link', { name: 'Go to GitHub' })).toHaveAttribute('href', /github\.com/);
  await page.getByRole('link', { name: 'Connect your agent' }).click();
  await expect(page.getByText(/claude mcp add --transport http prioritization http:\/\/127\.0\.0\.1:\d+\/mcp/)).toBeVisible();
  await page.goto('/');
  await page.getByRole('link', { name: 'Create a session' }).click();
  await expect(page.getByRole('heading', { name: 'Create a session by hand' })).toBeVisible();
});

test('a PM can run a session by hand in the browser', async ({ page, browser }) => {
  await page.goto('/create');
  await page.getByLabel('Features').fill('- Search\n- Search!\n- Export to CSV: download tables\n- Notifications');
  await page.getByRole('button', { name: 'Preview cards' }).click();
  await expect(page.getByText(/look like the same feature/)).toBeVisible();
  await page.getByRole('button', { name: 'Remove Search!' }).click();
  await page.getByLabel('Session title').fill('Hand-made session');
  await page.getByLabel(/Groups/).fill('Eng, Design');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/admin#/);
  await expect(page.getByRole('heading', { name: 'Hand-made session' })).toBeVisible();
  await expect(page.locator('.badge')).toHaveText('draft');
  await page.getByRole('button', { name: 'Publish and open voting' }).click();
  await expect(page.locator('.badge')).toHaveText('open');
  await page.getByLabel('Participant name').fill('Dee');
  await page.getByRole('combobox', { name: 'Group' }).selectOption('Design');
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  const adminUrl = page.url();
  const token = adminUrl.split('#')[1];
  const participants = await (await page.request.get('/api/v1/admin/participants', { headers: { authorization: `Bearer ${token}` } })).json();
  const voter = await browser.newPage();
  await voter.goto(participants.participants[0].link);
  for (let i = 0; i < 3; i++) {
    await expect(voter.locator('.card-wrap[data-side=a]')).toBeVisible();
    const before = await voter.locator('.vote-head [aria-live]').textContent();
    await voter.locator('.card-wrap[data-side=a] .card-choice').click();
    await expect(voter.locator('.vote-head [aria-live]').or(voter.getByRole('heading', { name: /done|every pair/ }))).not.toHaveText(before);
  }
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Results so far' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Dee' })).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Close voting' }).click();
  await expect(page.locator('.badge')).toHaveText('closed');
  await expect(page.getByRole('heading', { name: 'Final results' })).toBeVisible();
});
