# @backstage/mcp-server

Stdio MCP server that forwards tool calls to the Backstage bridge on this computer. It is for MCP clients that
only speak stdio. A client that speaks HTTP MCP does not need it: point it at `http://127.0.0.1:37842/mcp` with
the token, as shown in Backstage under Settings, AI, Agent bridge.

## What the bridge asks for

- Backstage must be running with experimental features on. The bridge is off otherwise.
- Every request needs `Authorization: Bearer <token>`. This proxy reads the token from `BACKSTAGE_MCP_TOKEN`.
  Copy it from Settings, AI, Agent bridge. If you replace the token there, update it here too.
- The bridge only accepts the hosts `127.0.0.1:<port>` and `localhost:<port>`.

## Build

```bash
cd packages/mcp-server
bun install
bun run build
```

This compiles `src/index.ts` to `dist/index.js`.

## Client configuration (stdio)

```json
{
  "mcpServers": {
    "backstage": {
      "command": "node",
      "args": ["/absolute/path/to/packages/mcp-server/dist/index.js"],
      "env": {
        "BACKSTAGE_MCP_TOKEN": "<token from Backstage settings>"
      }
    }
  }
}
```

## Environment variables

- `BACKSTAGE_MCP_TOKEN` (required): the access token of the bridge.
- `BACKSTAGE_API_URL` (optional): bridge address, default `http://127.0.0.1:37842`. Change it when Backstage
  uses another port, for example `http://127.0.0.1:9000`.
