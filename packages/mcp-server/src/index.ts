#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type ListToolsResult,
} from "@modelcontextprotocol/sdk/types.js";

/**
 * Stdio MCP server that forwards `tools/list` and `tools/call` to the
 * Backstage bridge (`POST /mcp` on loopback). The bridge asks for a bearer
 * token on every request; this proxy reads it from `BACKSTAGE_MCP_TOKEN`.
 */

const TRAILING_SLASHES = /\/+$/;
const DEFAULT_URL = "http://127.0.0.1:37842";
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;

const BACKSTAGE_URL = (process.env.BACKSTAGE_API_URL ?? DEFAULT_URL).replace(
  TRAILING_SLASHES,
  ""
);
const TOKEN = process.env.BACKSTAGE_MCP_TOKEN ?? "";

interface RpcReply<T> {
  error?: { code: number; message: string };
  result?: T;
}

let nextRequestId = 1;

const callBridge = async <T>(
  method: string,
  params: Record<string, unknown>
): Promise<T> => {
  if (!TOKEN) {
    throw new Error(
      "BACKSTAGE_MCP_TOKEN is not set. Copy the access token from Backstage, Settings, AI, Agent bridge."
    );
  }
  const requestId = nextRequestId;
  nextRequestId += 1;
  const res = await fetch(`${BACKSTAGE_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
  });
  if (res.status === HTTP_UNAUTHORIZED) {
    throw new Error(
      "Backstage refused the token (HTTP 401). It may have been replaced in Settings."
    );
  }
  if (res.status === HTTP_FORBIDDEN) {
    throw new Error(
      "Backstage refused the request (HTTP 403). BACKSTAGE_API_URL must be http://127.0.0.1:<port> or http://localhost:<port>."
    );
  }
  if (!res.ok) {
    throw new Error(`Backstage bridge answered HTTP ${res.status}`);
  }
  const reply = (await res.json()) as RpcReply<T>;
  if (reply.error) {
    throw new Error(reply.error.message);
  }
  if (reply.result === undefined) {
    throw new Error("Backstage bridge sent no result");
  }
  return reply.result;
};

const server = new Server(
  { name: "backstage", version: "0.0.2" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(
  ListToolsRequestSchema,
  (): Promise<ListToolsResult> => callBridge<ListToolsResult>("tools/list", {})
);

server.setRequestHandler(
  CallToolRequestSchema,
  (req): Promise<CallToolResult> =>
    callBridge<CallToolResult>("tools/call", {
      name: req.params.name,
      arguments: req.params.arguments ?? {},
    })
);

const transport = new StdioServerTransport();
await server.connect(transport);
