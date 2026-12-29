# @backstage/mcp-server

Stdio MCP server that forwards tool calls to the Backstage bridge on this computer. It is for MCP clients that
only speak stdio. A client that speaks HTTP MCP does not need it: point it at `http://127.0.0.1:37842/mcp` with
the token, as shown in Backstage under Settings, MCP bridge.

## What the bridge asks for

- Backstage must be running with the bridge switched on in Settings, MCP bridge. It is off by default.
- Every request needs `Authorization: Bearer <token>`. This proxy reads the token from `BACKSTAGE_MCP_TOKEN`
  (or `BACKSTAGE_API_TOKEN`). Copy it from Settings, MCP bridge, and keep it private: anyone who has it can
  drive Backstage. If you replace the token there, update it here too.
- The bridge only accepts the hosts `127.0.0.1:<port>` and `localhost:<port>`.

The proxy refuses to start without a well-formed token or with a bridge URL that is not a local HTTP origin, so
it never sends the token anywhere else.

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

Backstage must be running for tool calls to succeed. The server will start but requests will fail until the app is
open.

Example with another port:

```json
{
  "mcpServers": {
    "backstage": {
      "command": "node",
      "args": ["/path/to/dist/index.js"],
      "env": {
        "BACKSTAGE_API_URL": "http://127.0.0.1:9000",
        "BACKSTAGE_MCP_TOKEN": "<token from Backstage settings>"
      }
    }
  }
}
```

## Environment variables

- `BACKSTAGE_MCP_TOKEN` (required): the access token of the bridge. `BACKSTAGE_API_TOKEN` is accepted under the
  old name. The token persists across app restarts in encrypted storage, until you replace it in Settings.
- `BACKSTAGE_API_URL` (optional): bridge address, default `http://127.0.0.1:37842`. Only local HTTP origins are
  accepted. Change it when Backstage uses another port, for example `http://127.0.0.1:9000`.
