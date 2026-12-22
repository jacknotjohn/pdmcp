// Every API route is documented in the OpenAPI document, and every MCP tool exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES } from '../../src/api/routes.js';
import { openApiDocument } from '../../src/api/openapi.js';
import { startServer } from '../helpers.js';
import { MCP_TOOL_NAMES } from '../../src/mcp/server.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

test('every route in ROUTES is documented, and nothing extra', () => {
  const doc = openApiDocument('http://x');
  const documented = new Set();
  for (const [p, ops] of Object.entries(doc.paths)) for (const m of Object.keys(ops)) documented.add(`${m} ${p.replace('/api/v1', '')}`);
  const routes = new Set(ROUTES.map(([m, p]) => `${m} ${p}`));
  assert.deepEqual([...routes].filter((r) => !documented.has(r)), []);
  assert.deepEqual([...documented].filter((r) => !routes.has(r)), []);
  assert.equal(doc.openapi, '3.1.0');
});

test('the express router registers exactly the routes in ROUTES', async () => {
  const srv = await startServer();
  try {
    for (const [method, p] of ROUTES) {
      const url = `/api/v1${p.replace('{itemId}', 'x')}`;
      const res = await srv.call(method.toUpperCase(), url, { body: method === 'get' || method === 'delete' ? undefined : {} });
      // Anything but the catch-all "No such API endpoint" 404 proves the route is registered.
      assert.ok(!(res.status === 404 && /No such API endpoint/.test(res.text)), `${method} ${p} not registered`);
    }
    const unknown = await srv.get('/api/v1/nope');
    assert.equal(unknown.status, 404);
    const doc = await srv.get('/openapi.json');
    assert.equal(doc.status, 200);
  } finally {
    await srv.close();
  }
});

test('MCP server lists exactly the documented tools, with instructions', async () => {
  const srv = await startServer();
  const client = new Client({ name: 'contract-test', version: '1.0.0' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${srv.base}/mcp`)));
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [...MCP_TOOL_NAMES].sort());
    assert.match(client.getInstructions(), /confirm/i);
    for (const name of ['create_session', 'publish_session']) {
      assert.match(tools.find((t) => t.name === name).description, /PM/);
    }
  } finally {
    await client.close();
    await srv.close();
  }
});
