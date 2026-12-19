# agent-gateway

A TypeScript MCP application implementing progressive server-side discovery, under the [cf-infra-app](https://github.com/gunesis-game/cf-infra-app) contract. See [AGENTS.md](AGENTS.md) for development rules.

## Public interface

The gateway is the only MCP server. It implements a minimal stateless MCP `2026-07-28` HTTP endpoint at its contract mount. Its `tools/list` always returns two tools:

- `discover(reference?)` lists one level of the tree. Without a reference it lists the top level. A level contains the tools of that server and one descriptor for each of its child servers; pass a server descriptor's reference to `discover` to open it.
- `invoke(reference, arguments)` invokes a discovered tool.

Each discovery result is a standard `ListToolsResult` in the outer `CallToolResult.structuredContent`, also serialized in text content for clients that do not render structured content. The only application-specific descriptor metadata is `_meta["gunesis-game/agent-gateway/reference"]`. Embedded tool definitions are data, not new registered client tools.

A reference names a place in the tree: a server, or a tool on it. It is signed by the gateway, bound to the authenticated user and expires after 15 minutes. It is an invocation identifier, not a secret credential. The signing key is kept in the contract-provided Folder, so a replacement instance accepts references issued earlier.

## MCP servers

To the consumer the levels look like separate MCP servers. They all run inside this app:

- Each server lives in `src/mcp-servers/<name>/`: a class that implements `McpServer` from `src/mcp-types.ts`, with its name, description and tools.
- `src/app.ts` builds the tree explicitly from `McpNode`s, for example `new McpNode(new MyMcp01(), [new McpNode(new MyMcp02())])`. Names must be unique within a level.
- A server's optional `enrich` adds context that its descendants' tools receive. The context is passed in-process and never returned to the caller.

The tree is currently empty.

## Development

Run `pnpm install` and `pnpm test` using the contract-required toolchain. The tests use Node's native test runner and native TypeScript stripping.
