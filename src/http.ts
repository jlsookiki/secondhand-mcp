#!/usr/bin/env node

/**
 * Secondhand MCP over Streamable HTTP, for clients that cannot launch a local
 * process. Serves POST /mcp on HOST:PORT (default 127.0.0.1:3000), statelessly:
 * each request gets its own server. No authentication; keep it on localhost or
 * behind a proxy that authenticates.
 */

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

import { initializeMarketplaces } from './marketplaces/index.js';
import { INSTRUCTIONS, callTool, toolDefinitions } from './tools/index.js';

initializeMarketplaces();

const { version: VERSION } = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
) as { version: string };

function mcpServer(): Server {
  const server = new Server(
    { name: 'secondhand-mcp', version: VERSION },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS }
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolDefinitions() }));
  server.setRequestHandler(CallToolRequestSchema, async (request) =>
    callTool(request.params.name, request.params.arguments)
  );
  return server;
}

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';

createServer(async (req, res) => {
  if (req.method !== 'POST' || new URL(req.url ?? '/', 'http://localhost').pathname !== '/mcp') {
    res.writeHead(404).end();
    return;
  }
  const server = mcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (error) {
    console.error('Request failed:', error);
    if (!res.headersSent) res.writeHead(500).end();
  }
}).listen(port, host, () => console.error(`Secondhand MCP listening on http://${host}:${port}/mcp`));
