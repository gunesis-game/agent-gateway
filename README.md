# agent-gateway

A TypeScript MCP application implementing progressive server-side discovery, under the [cf-infra-app](https://github.com/gunesis-game/cf-infra-app) contract. See [AGENTS.md](AGENTS.md) for development rules.

## Public interface

The gateway implements a minimal stateless MCP `2026-07-28` HTTP endpoint at its contract mount. Its `tools/list` always returns two tools:

- `discover()` queries its immediate child for a standard MCP tool list. A discovered `discover` descriptor reveals the next level when invoked with its reference.
- `invoke(reference, arguments)` invokes a previously discovered business tool.

Each discovery result is a standard `ListToolsResult` in the outer `CallToolResult.structuredContent`, also serialized in text content for clients that do not render structured content. The only application-specific descriptor metadata is `_meta["gunesis-game/agent-gateway/reference"]`. Pass that value as the `reference` argument of the gateway's static `discover` or `invoke`. Embedded tool definitions are data, not new registered client tools.

A reference is signed by the issuing node, bound to the authenticated user and expires after 15 minutes. It is an invocation identifier, not a secret credential. It contains neither an endpoint nor private context. The gateway keeps its signing key in the contract-provided Folder; a replacement instance can validate previously issued references. A node never needs to know a grandchild endpoint.

## Delegation

The root sends standard MCP JSON-RPC messages to the immediate child on the contract channel `agent-gateway-mcp-01`. A child is not installed or deployed by this package. It can use the reusable `McpNode` class to implement its own discovery, local tools and delegation. Parent-side context enrichment is carried only in the downstream request metadata, not returned to the caller. A child integration must authenticate its upstream caller and validate its private context; `senderApp` alone is not an authorization claim.

The initial tests exercise Gateway → MCP 01 → MCP 02 using in-process test nodes and a contract channel stand-in. They prove delegation and enrichment, reference validation and recovery, and an offline node leaving the gateway catalogue unchanged. If no child is subscribed, root discovery returns a standard tool execution error. No downstream connection is attempted by a catalogue request.

This is an initial tool-focused implementation, not a claim of full MCP conformance or a deployed multi-server system. See [issue #1](https://github.com/gunesis-game/agent-gateway/issues/1) for the deployed child integration.

## Development

Run `pnpm install` and `pnpm test` using the contract-required toolchain. The tests use Node's native test runner and native TypeScript stripping.
