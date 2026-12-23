// Feature 002 acceptance proof (SC-205): a scripted agent sets up a RICE session over MCP ("Split by
// expertise", one locked Reach), three stakeholders score in real browsers (one on a phone), two
// more engineers answer over the REST API, and the agent gets the expected scores and flags back.
import { test, expect, devices } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const CARDS = [
  { title: 'Single sign-on', description: 'Enterprise customers sign in with Okta or Azure AD.' },
  { title: 'Usage alerts', description: 'Warn customers before they hit plan limits.' },
  { title: 'Audit log', description: 'See who changed what and when, for compliance reviews.' },
  { title: 'Dark mode', description: 'A dark color scheme for late-night work.' },
];

// Per card: Sales estimates Reach, Impact, Confidence; Eng estimates Effort (null = don't know).
const SALES = {
  'Single sign-on': { impact: 3, confidence: 100 }, // Reach is locked at 3
  'Usage alerts': { reach: 2, impact: 2, confidence: 80 },
  'Audit log': { reach: 1, impact: 1, confidence: 80 },
  'Dark mode': { reach: 3, impact: 0.5, confidence: 100 },
};
const EFFORT = {
  Ana: { 'Single sign-on': [2], 'Usage alerts': [1], 'Audit log': [1, 'Reuse the event stream we already have'], 'Dark mode': [null] },
  Lee: { 'Single sign-on': [2], 'Usage alerts': [1], 'Audit log': [1, 'Small if we skip retention'], 'Dark mode': [null] },
  Ola: { 'Single sign-on': [2], 'Usage alerts': [1], 'Audit log': [8, 'Needs a new storage tier and immutability'], 'Dark mode': [null] },
};

async function tool(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) throw new Error(`${name} failed: ${r.content[0].text}`);
  return JSON.parse(r.content[0].text);
}

async function scoreInBrowser(page, answerFor) {
  for (let k = 0; k < 10; k++) {
    const done = page.getByRole('heading', { name: 'Thanks, you have scored every card!' });
    const title = page.locator('.rice-card .card-title');
    await expect(done.or(title)).toBeVisible();
    if (await done.isVisible()) return;
    const card = await title.textContent();
    const { estimates, note } = answerFor(card);
    for (const [factor, value] of Object.entries(estimates)) {
      const fs = page.locator(`fieldset[data-factor=${factor}]`);
      if (factor === 'effort') {
        if (value === null) await fs.getByLabel("Don't know").check();
        else await fs.locator('input[type=number]').fill(String(value));
      } else await fs.locator(`input[value="${value === null ? 'unknown' : value}"]`).check();
    }
    if (note) await page.locator('#note').fill(note);
    const before = await page.locator('.vote-head [aria-live]').textContent();
    await page.getByRole('button', { name: /Save and next|Save changes/ }).click();
    await expect(page.locator('.vote-head [aria-live]').or(done)).not.toHaveText(before);
  }
}

test('RICE: agent sets up via MCP, stakeholders score in browsers, scores and flags are right', async ({ browser, baseURL, request }) => {
  const client = new Client({ name: 'scripted-agent', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`)));
  expect(client.getInstructions()).toMatch(/Never invent values/);

  // 1. Create: three setup questions come back, with defaults marked.
  const created = await tool(client, 'create_session', { title: 'H2 RICE', exercise_type: 'rice', items: CARDS, groups: ['Eng', 'Sales'] });
  const admin = created.admin_token;
  expect(created.setup_questions.map((q) => q.id)).toEqual(['assignment', 'effort_unit', 'known_values']);
  expect(created.suggested_questions.length).toBeLessThanOrEqual(5);

  // 2. The PM answers: split by expertise, person-weeks, and Reach for SSO is known (3, from analytics).
  const updated = await tool(client, 'update_session', { admin_token: admin, rice: { assignment: 'split', effort_unit: 'person-weeks' } });
  expect(updated.setup_questions.map((q) => q.id)).toEqual(['known_values']);
  const sso = created.session.items.find((i) => i.title === 'Single sign-on');
  await tool(client, 'update_item', { admin_token: admin, item_id: sso.id, known: { reach: 3 } });
  const check = await tool(client, 'validate_session', { admin_token: admin });
  expect(check.ready).toBe(true);
  expect(check.setup_questions).toEqual([]);
  expect(check.current_setup.join('\n')).toMatch(/Split by expertise.*Effort: Eng/);
  expect(check.current_setup.join('\n')).toMatch(/"Single sign-on" Reach 3 locked/);

  await tool(client, 'publish_session', { admin_token: admin });
  const people = await tool(client, 'add_participants', {
    admin_token: admin,
    participants: [{ name: 'Ana', group: 'Eng' }, { name: 'Raj', group: 'Sales' }, { name: 'Sam', group: 'Sales' }, { name: 'Lee', group: 'Eng' }, { name: 'Ola', group: 'Eng' }],
  });
  const link = Object.fromEntries(people.participants.map((p) => [p.name, p.link]));

  // 3. Three people score in browsers; Sam on a phone.
  const ctxs = [await browser.newContext(), await browser.newContext(), await browser.newContext({ ...devices['iPhone 13'] })];
  const [ana, raj, sam] = await Promise.all(ctxs.map((c) => c.newPage()));
  await ana.goto(link.Ana);
  await expect(ana.locator('fieldset[data-factor=effort]')).toBeVisible();
  await expect(ana.locator('fieldset[data-factor=reach]')).toHaveCount(0); // Eng only estimates Effort
  await expect(ana.getByText('person-weeks').first()).toBeVisible();
  await raj.goto(link.Raj);
  await expect(raj.locator('.rice-card .card-title')).toHaveText('Single sign-on');
  await expect(raj.locator('fieldset[data-factor=reach]')).toHaveCount(0); // locked
  await expect(raj.getByText('Already known: Reach 3')).toBeVisible();
  await sam.goto(link.Sam);

  const eng = (who) => (card) => ({ estimates: { effort: EFFORT[who][card][0] }, note: EFFORT[who][card][1] });
  await Promise.all([
    // Ana first saves a wrong Effort for Usage alerts, then revises it below.
    scoreInBrowser(ana, (card) => (card === 'Usage alerts' ? { estimates: { effort: 9 } } : eng('Ana')(card))),
    scoreInBrowser(raj, (card) => ({ estimates: SALES[card], note: card === 'Dark mode' ? 'Users ask about it weekly' : undefined })),
    scoreInBrowser(sam, (card) => ({ estimates: SALES[card] })),
  ]);
  // Revise: open card 2 from the done screen's list and change the estimate.
  await ana.getByRole('listitem').filter({ hasText: 'Usage alerts' }).getByRole('button', { name: 'Edit' }).click();
  await expect(ana.locator('fieldset[data-factor=effort] input[type=number]')).toHaveValue('9');
  await ana.locator('fieldset[data-factor=effort] input[type=number]').fill('1');
  await ana.getByRole('button', { name: 'Save changes' }).click();
  await expect(ana.getByRole('heading', { name: 'Thanks, you have scored every card!' })).toBeVisible();

  // 4. Two more engineers answer over the REST API.
  for (const who of ['Lee', 'Ola']) {
    const auth = { authorization: `Bearer ${link[who].split('#')[1]}` };
    for (;;) {
      const next = await (await request.get('/api/v1/me/next', { headers: auth })).json();
      if (!next.task) break;
      const [effort, note] = EFFORT[who][next.task.item.title];
      const r = await request.post('/api/v1/me/responses', { headers: auth, data: { key: next.task.key, estimates: { effort }, note } });
      expect(r.status()).toBe(201);
    }
  }

  // 5. The agent closes and reads the results.
  const closed = await tool(client, 'close_session', { admin_token: admin });
  const ex = closed.results.exercise;
  expect(ex.ranking.map((r) => [r.title, r.rank, r.score])).toEqual([
    ['Single sign-on', 1, 4.5], // 3 (locked) x 3 x 100% / 2
    ['Usage alerts', 2, 3.2], // 2 x 2 x 80% / 1
    ['Audit log', 3, 0.8], // 1 x 1 x 80% / 1 (median of 1, 1, 8)
    ['Dark mode', null, null], // nobody estimated Effort
  ]);
  const row = (t) => ex.ranking.find((r) => r.title === t);
  expect(row('Dark mode').flags.needs_estimates).toBe(true);
  expect(row('Audit log').flags.contested).toEqual(['effort']);
  expect(row('Usage alerts').flags.thin).toBe(true); // only two Sales estimates
  const contested = ex.contested.find((c) => c.title === 'Audit log');
  expect(contested.high.map((e) => [e.participant, e.note])).toEqual([['Ola', 'Needs a new storage tier and immutability']]);
  expect(contested.low.map((e) => e.participant).sort()).toEqual(['Ana', 'Lee']);
  expect(closed.results.suggested_questions.join('\n')).toMatch(/Dark mode/);
  expect(closed.results.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['RICE_NEEDS_ESTIMATES', 'RICE_CONTESTED']));
  expect(ex.by_group.Sales.find((r) => r.title === 'Single sign-on').factors.effort.source).toBe('overall');

  // 6. Exports through download links: json, pdf and the contested report.
  for (const format of ['json', 'pdf', 'contested_pdf', 'contested_markdown']) {
    const l = await tool(client, 'export_session', { admin_token: admin, format });
    const res = await request.get(l.download_url);
    expect(res.status()).toBe(200);
    const body = await res.body();
    if (format.endsWith('pdf')) expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    else if (format === 'json') expect(JSON.parse(body.toString()).results.exercise.ranking).toHaveLength(4);
    else expect(body.toString()).toMatch(/Estimated high[\s\S]*Needs a new storage tier[\s\S]*Estimated low[\s\S]*Reuse the event stream/);
  }

  // 7. The admin page shows the RICE table with flags and the contested report button.
  const adminPage = await (await browser.newContext()).newPage();
  await adminPage.goto(`${baseURL}/admin#${admin}`);
  await expect(adminPage.getByRole('heading', { name: 'Final results' })).toBeVisible();
  await expect(adminPage.getByText('contested: Effort')).toBeVisible();
  await expect(adminPage.getByText('needs estimates', { exact: true })).toBeVisible();
  await expect(adminPage.getByRole('button', { name: 'Contested report (1)' })).toBeVisible();

  await client.close();
  await Promise.all(ctxs.map((c) => c.close()));
});

test('RICE by hand: the creator asks three questions and keeps the rest under More options', async ({ page }) => {
  await page.goto('/create');
  await page.locator('#content').fill('- Dark mode: night work\n- SSO: enterprise sign-in\n- Bulk edit: many records at once');
  await page.getByRole('button', { name: 'Preview cards' }).click();
  await page.locator('#title').fill('By hand RICE');
  await page.getByText('RICE scoring', { exact: true }).click();
  await expect(page.getByText('1. Who should estimate what?')).toBeVisible();
  await expect(page.locator('#target-field')).toBeHidden();
  await page.locator('#groups').fill('Eng, Sales');
  await page.getByText('Split by expertise', { exact: true }).click();
  await page.getByText('Person-weeks', { exact: true }).click();
  await page.getByText('Yes, I know some', { exact: true }).click();
  await page.locator('.known-editor').first().locator('select').first().selectOption('2');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/admin#/);
  await expect(page.getByText('Known: Reach 2')).toBeVisible();
  const token = page.url().split('#')[1];
  const s = await (await page.request.get('/api/v1/admin/session', { headers: { authorization: `Bearer ${token}` } })).json();
  expect(s.session.exercise_type).toBe('rice');
  expect(s.session.settings.rice.assignment).toBe('split');
  expect(s.session.settings.rice.effort_unit).toBe('person-weeks');
  expect(s.setup_questions).toEqual([]);

  // Start a pairwise session from the same cards.
  await page.getByText('Start a new session from these cards').click();
  await page.locator('#copy-type').selectOption('pairwise');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page.getByRole('heading', { name: 'By hand RICE (pairwise)' })).toBeVisible();
  await expect(page.getByText('Cards (3)')).toBeVisible();
});
