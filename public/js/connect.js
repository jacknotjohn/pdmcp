import { snippet } from './api.js';

const PROMPT = `Use the prioritization tools to set up a collaborative pairwise prioritization session for my team.
1. Turn the features below into cards (use get_card_template; don't invent features).
2. Show me the cards and any warnings, and ask me what you need: duplicates, missing descriptions, who should vote, which groups to compare (e.g. Engineering, Sales, Design), and any deadline.
3. Only publish once I confirm. Then give me the open link and personal links for the people I name.
4. When I say we're done: close it, summarize the ranking, group differences and people's reasons, and save the export for my records.

Features:
`;

async function main() {
  let site = { mcp_url: `${location.origin}/mcp` };
  try {
    site = await (await fetch('/api/v1/site')).json();
  } catch {
    /* fall back to origin */
  }
  const url = site.mcp_url;
  document.getElementById('mcp-url').replaceChildren(snippet(url));
  document.getElementById('claude-code').replaceChildren(snippet(`claude mcp add --transport http prioritization ${url}`));
  document
    .getElementById('json-config')
    .replaceChildren(snippet(JSON.stringify({ mcpServers: { prioritization: { type: 'http', url } } }, null, 2)));
  document.getElementById('prompt').replaceChildren(snippet(PROMPT));
  if (site.openapi_url) document.getElementById('openapi').href = site.openapi_url;
}
main();
