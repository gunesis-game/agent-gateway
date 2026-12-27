# agent-gateway

A TypeScript MCP application implementing progressive server-side discovery, under the [cf-infra-app](https://github.com/gunesis-game/cf-infra-app) contract. See [AGENTS.md](AGENTS.md) for development rules.

## Public interface

The gateway is the only MCP server. It speaks stateless MCP `2026-07-28` over the contract's `agent-gateway` hub channel, and nowhere else. Other apps send to it with a `StateProducer<'agent-gateway'>`, and programs a user has signed in to through the root. Each message is one JSON-RPC request as UTF-8 JSON, at most 256 KiB, and the answer is its JSON-RPC response. The sender's `identity`, verified by the root, is the user; `senderApp` is never trusted.

The app's own address, `/`, serves people a read-only page of the server hierarchy, with the metadata and tools that agents discover. `HierarchyPage` in `src/hierarchy-page.ts` renders it from the same tree, so an added server appears without further work. It does not show the content of overviews. Every other address answers 404.

Its `tools/list` always returns two tools:

- `discover(parent?)` lists the child MCP servers of `parent`, or of the gateway when `parent` is omitted. Each entry carries the server's MCP `serverInfo` (`name`, `title`, `version`, `description`) and optional `instructions`, so an agent can choose a server from the conversation.
- `discover(parent?, child)` lists the tools of `child`, which must be a child server of `parent`, as a standard MCP `ListToolsResult`.
- `invoke(reference, arguments)` invokes a discovered tool.

Results are in the outer `CallToolResult.structuredContent`, also serialized in text content for clients that do not render structured content. The only application-specific metadata is `_meta["gunesis-game/agent-gateway/reference"]` on each listed server and tool. Embedded tool definitions are data, not new registered client tools. The gateway's `server/discover` result carries its own `instructions` explaining this flow.

A reference names a place in the tree: a server, or a tool on it. It is signed by the gateway, bound to the authenticated user and expires after 15 minutes. It is an invocation identifier, not a secret credential. The signing key is kept in the contract-provided Folder, so a replacement instance accepts references issued earlier.

## MCP servers

To the consumer the levels look like separate MCP servers. They all run inside this app:

- Each server is a folder in `src/mcp-servers/` holding `server.ts` and a non-empty `overview.md`. It exports one class extending `McpServerContract` from `src/mcp-server-contract.ts`, whose constructor receives the server's `overview` and `curator` tools and, for a child server, its parent server. `App` in `src/app.ts` is the composition root: it creates every server's tools over the folder's `overview.md` and constructs each server with its parent. Its `metadata` holds the MCP `Implementation` fields, with a required `description` of what the server is for, written for an agent choosing between servers, and the optional `instructions`, which follow MCP: guidance for using its tools that does not repeat their descriptions.
- Every discoverable server exposes the read-only `overview` tool it receives. It takes no arguments and returns `{ markdown: string }` from the local disk cache, containing the recorded knowledge within the server's context. Its purpose and usage guidance belong in the MCP server metadata. The gateway root itself retains only `discover` and `invoke`.
- Every authenticated gateway user can call `curator` with `{ "heading": "Current direction", "markdown": "New text" }` to replace one uniquely named `##` section body on the selected server. Use the exact heading without the prefix. The body must be non-empty and may include deeper headings and balanced fenced code blocks. The resulting overview must fit in 40 KiB. Success returns `{ heading, updated: true }`, plus `guidance` when the server has children. Edits are shared by gateway callers and saved in the hosting user's GatewayMarkdown UserFiles. Each server folder name plus `.md` must be a valid UserFiles name of at most 32 characters.
- On the first valid gateway request after startup, the app fills each local Markdown cache file from UserFiles, ignoring leftovers from previous runs. Missing remote files are seeded from bundled Markdown. Overview reads use disk until a cache miss, invalidation or restart. Curator reads the latest UserFiles text, invalidates that node’s cache and waits for the whole file to upload before confirming success. The next read refills the cache. Planned shutdown waits for active requests and clears the cache. Operations on one node run in sequence per instance. Other instances can serve cached content until invalidation or restart. Across locations the last complete UserFiles write wins. When UserFiles is not allowed, full or unavailable, `overview` and `curator` return an error saying which and what to do; any other storage failure returns a general error. The gateway logs the reason and the failing step for each.
- Declare additional tools in the optional `additionalTools` property only when they provide a distinct capability beyond the server overview. They implement `LocalTool` from `src/mcp-types.ts`. Both standard tools extend the abstract `MarkdownTool` in `src/markdown-tool.ts`. Read-only subclasses supply metadata with the inherited `readOnly` helper and take a fixed file URL. The curator overrides `execute` and uses the inherited `update` method for serialized, atomic edits. The names `overview` and `curator` are reserved.
- A child server's constructor receives its parent server, and the tree is built from these parents alone; a server without one sits directly below the gateway, which is the root. Metadata text refers to the parent through `{parent.name}`, `{parent.title}`, `{parent.version}`, `{parent.description}` and `{parent.instructions}` placeholders, which the contract fills from the parent's published metadata, so a parent's changed metadata reaches its children. For example, Analysis's instructions begin "Read overview in the context of the parent server, {parent.title}: {parent.description}". Adding a server means adding its folder and constructing it with its parent in `src/app.ts`. Server names must be unique among siblings, and tool names within a server. A server whose parent is not wired into the app stops the gateway from starting.
- `McpNode` appends downstream impact guidance to the discovery instructions of any node with children. The guidance asks agents to discover child servers and assess potential impact if their context changes; it does not expose child identities or alter tool contracts. The gateway repeats it as `guidance` in the successful result of any tool on such a node that declares `readOnlyHint: false`, such as `curator`. Leaf nodes keep their own instructions and results unchanged.
- A server's optional `enrich` adds context that its descendants' tools receive. The context is passed in-process and never returned to the caller.

The gateway has the following server hierarchy:

- `gunesis-project-steering` (Gunesis Project Steering), in `src/mcp-servers/project-steering/`, below the gateway: the project's documentation, human-readable and steering for AI agents, and the management of its activities. Its [overview.md](src/mcp-servers/project-steering/overview.md) records what Gunesis is and its current direction.
  - `gunesis-project-steering-research` (Gunesis Project Steering Research), in `src/mcp-servers/project-steering-research/`: establishes facts about the games' tech stack, the latest Godot and C++. Its [overview.md](src/mcp-servers/project-steering-research/overview.md) records research findings.
    - `gunesis-project-steering-analysis` (Gunesis Project Steering Analysis), in `src/mcp-servers/project-steering-analysis/`: interprets findings and assesses requirements, constraints, feasibility, alternatives, trade-offs and risks in the context of research. Its [overview.md](src/mcp-servers/project-steering-analysis/overview.md) records analysis findings.
      - `gunesis-project-steering-design` (Gunesis Project Steering Design), in `src/mcp-servers/project-steering-design/`: turns assessed requirements, constraints and trade-offs into design decisions in the context of analysis. Its [overview.md](src/mcp-servers/project-steering-design/overview.md) records design decisions.

## Development

Run `pnpm install` and `pnpm test` using the contract-required toolchain. The tests use Node's native test runner and native TypeScript stripping.

The [Deliver](.github/workflows/deliver.yml) workflow installs with the contract check, tests and packs the package on every push to `main`. Run it by hand with `publish` ticked to publish that tested package to GitHub Packages; the version in `package.json` must be new.
