// A tiny MCP server for tests (DECISIONS.md D115): stdio, JSON-RPC, one tool "fk_ping" that answers
// "pong from Craeftware". Lets the connectors be tested without installing anything.
import readline from 'node:readline';

const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (m.method === 'initialize')
    send({
      id: m.id,
      result: {
        protocolVersion: m.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'craeftware-test', version: '1.0.0' },
      },
    });
  else if (m.method === 'tools/list')
    send({
      id: m.id,
      result: {
        tools: [
          {
            name: 'fk_ping',
            description: 'Answers pong, to check the connector works.',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          },
        ],
      },
    });
  else if (m.method === 'tools/call')
    send({ id: m.id, result: { content: [{ type: 'text', text: 'pong from Craeftware' }] } });
  else if (m.id !== undefined) send({ id: m.id, result: {} });
});
