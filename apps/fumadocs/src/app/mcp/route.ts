import { createMcpHandler } from "@modelcontextprotocol/server";
import { createDocsServer } from "@/lib/docs-mcp";

/**
 * The docs MCP server at `/mcp`: stateless MCP over HTTP. The tools only read
 * the docs, so each request builds its own server and keeps no session;
 * older clients are served through the SDK's stateless compatibility path.
 */
const handler = createMcpHandler(() => createDocsServer(), {
  legacy: "stateless",
});

export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handler.fetch(request);
}

export function GET(request: Request): Promise<Response> {
  return handler.fetch(request);
}

export function DELETE(request: Request): Promise<Response> {
  return handler.fetch(request);
}
