# agent-gateway

A TypeScript MCP application implementing progressive server-side discovery, under the [cf-infra-app](https://github.com/gunesis-game/cf-infra-app) contract. See [AGENTS.md](AGENTS.md) for development rules.

## Public interface

The gateway is the only MCP server. It speaks stateless MCP `2026-07-28` over the contract's `agent-gateway` hub channel, and nowhere else. Other apps send to it with a `StateProducer<'agent-gateway'>`, and programs a user has signed in to through the root. Each message is one JSON-RPC request as UTF-8 JSON, at most 256 KiB, and the answer is its JSON-RPC response. The sender's `identity`, verified by the root, is the user; `senderApp` is never trusted.

The app's own address, `/`, serves people read-only pages:

- The overview page shows the overview recorded on each server, in the order of the hierarchy, and, closed until opened, the metadata and tools that agents discover. `HierarchyPage` in `src/hierarchy-page.ts` renders it from the same tree, so an added server appears without further work. The overviews come from the same cache as the `overview` tool; one that cannot be read shows why in its place, without hiding the others.
- Each section links to a page of its own, `/?server=<reference>&section=<heading>`, with its summary and all its detail, a list of its headings, and links to the server's other sections. `SectionPage` in `src/section-page.ts` renders it. The section is read from UserFiles each time, as `read_section` does, and the list of other sections comes from the overview cache.

`MarkdownHtml` in `src/markdown-html.ts` renders the detail: headings, paragraphs, lists, tables, quotes, code blocks and rules. `HtmlText` in `src/html-text.ts` renders the Markdown within a line: code, bold, italics and `http` or `https` links. Anything else, HTML and images included, is shown as text. `HtmlDocument` in `src/html-document.ts` holds the style and the headers, which allow no scripts. Every other address answers 404.

Its `tools/list` always returns two tools:

- `discover(parent?)` lists the child MCP servers of `parent`, or of the gateway when `parent` is omitted. Each entry carries the server's MCP `serverInfo` (`name`, `title`, `version`, `description`) and optional `instructions`, so an agent can choose a server from the conversation.
- `discover(parent?, child)` lists the tools of `child`, which must be a child server of `parent`, as a standard MCP `ListToolsResult`. Its `guidance` says that the standard tools are the same on every server, so an agent lists them once; it is here rather than in the gateway's `instructions` because clients may keep an old copy of those. A wrong or missing `parent` is refused with the one to pass.
- `invoke(reference, arguments)` invokes a discovered tool.

Results are in the outer `CallToolResult.structuredContent`, also serialized in text content for clients that do not render structured content. The only application-specific metadata is `_meta["gunesis-game/agent-gateway/reference"]` on each listed server and tool. Embedded tool definitions are data, not new registered client tools. The gateway's `server/discover` result carries its own `instructions` explaining this flow.

A reference names a place in the tree by its path: a server, such as `gunesis-project-steering`, or a tool on it, such as `gunesis-project-steering/overview`. It is an identifier, not a credential: every authenticated user can use every tool, so it is not signed and does not expire. One that is not in the tree is refused.

## MCP servers

To the consumer the levels look like separate MCP servers. They all run inside this app:

- Each server is a folder in `src/mcp-servers/` holding `server.ts`. It exports one class extending `McpServerContract` from `src/mcp-server-contract.ts`, whose constructor receives the server's `StandardTools` and, for a child server, its parent server. `App` in `src/app.ts` is the composition root: it creates every server's tools over its files and constructs each server with its parent. Its `metadata` holds the MCP `Implementation` fields, with a required `description` of what the server is for, written for an agent choosing between servers, and the optional `instructions`, which follow MCP: guidance for using its tools that does not repeat their descriptions.
- Every discoverable server exposes five standard tools, whose names are reserved. The gateway root itself retains only `discover` and `invoke`.
  - `overview` takes no arguments and returns `{ markdown }`: each `##` heading with its short summary, and no detail.
  - `read_section` takes `heading` and returns `{ heading, summary, markdown, version, subheadings }`: that section alone, with its detail, the `version` of the section and the `version` of each `###` subheading in it.
  - `curate_overview` takes `heading` and `summary`, one paragraph of at most 300 characters. It adds the heading or replaces its summary, creating the overview when there is none, and returns `{ heading, created, headings }`.
  - `curate_section` takes `heading`, `subheading` and `markdown`, and adds or replaces the text of that one subheading. The heading must be in the overview. Replacing needs the `version` from `read_section`, and is refused when the text has changed since. It returns `{ heading, subheading, created, version }`.
  - `remove_section` takes `heading`, `version` and optionally `subheading`. It permanently removes that subheading or, without one, the section's heading, summary and detail, and is refused when what it removes has changed since that `version`. It returns `{ heading, subheading?, removed: true }`.
- Every authenticated gateway user can call these tools, and edits are shared by gateway callers. Headings are given without `#` characters, and match exactly. Fenced code blocks must be closed. An overview must fit in 40 KiB, and so must each section.
- A server has at most two files in the hosting user's `GatewayMarkdown` UserFiles: its overview and its detail. They are `overview.md` and `detail.md` in a folder named after the server's folder in `src/mcp-servers/`, such as `project-steering/overview.md`, which is also the name in the log. `App` in `src/app.ts` gives each server its folder name, which must not change: under another one, the server starts empty. Nothing is bundled: a file is created by the first edit, and removed when nothing is left in it. Every edit starts from the latest UserFiles text and waits for the whole file to upload before confirming success. Across instances and locations the last complete UserFiles write wins.
- `overview` reads a local disk cache, filled by the first valid gateway request or page view after startup, ignoring leftovers from previous runs. An edit on the same instance invalidates it; other instances can serve cached content until they restart. The other tools always read UserFiles. Planned shutdown waits for active requests and clears the cache. Operations on one file run in sequence per instance. When UserFiles is not allowed, full or unavailable, the tools return an error saying which and what to do; any other storage failure returns a general error. The gateway logs the reason and the failing step for each.
- Declare additional tools in the optional `additionalTools` property only when they provide a distinct capability beyond the standard ones. They implement `LocalTool` from `src/mcp-types.ts`, and the server's `instructions` mention them, because agents list the tools of only one server unless told of others.
- A child server's constructor receives its parent server, and the tree is built from these parents alone; a server without one sits directly below the gateway, which is the root. Metadata text refers to the parent through `{parent.name}`, `{parent.title}`, `{parent.version}`, `{parent.description}` and `{parent.instructions}` placeholders, which the contract fills from the parent's published metadata, so a parent's changed metadata reaches its children. For example, Analysis's instructions begin "Read overview in the context of the parent server, {parent.title}: {parent.description}". Adding a server means adding its folder and constructing it, with its parent and its tools over that folder name, in `src/app.ts`. Server names must be unique among siblings, and tool names within a server. A server whose parent is not wired into the app stops the gateway from starting.
- `McpNode` appends downstream impact guidance to the discovery instructions of any node with children. The guidance asks agents to discover child servers and assess potential impact if their context changes; it does not expose child identities or alter tool contracts. The gateway repeats it as `guidance` in the successful result of any tool on such a node that declares `readOnlyHint: false`, such as `curate_section`. Leaf nodes keep their own instructions and results unchanged.
- A server's optional `enrich` adds context that its descendants' tools receive. The context is passed in-process and never returned to the caller.

The gateway has the following server hierarchy:

- `gunesis-project-steering` (Gunesis Project Steering), in `src/mcp-servers/project-steering/`, below the gateway: the project's documentation, human-readable and steering for AI agents, and the management of its activities. It records what Gunesis is and its current direction.
  - `gunesis-project-steering-research` (Gunesis Project Steering Research), in `src/mcp-servers/project-steering-research/`: establishes facts about the games' tech stack, the latest Godot and C++. It records research findings.
    - `gunesis-project-steering-analysis` (Gunesis Project Steering Analysis), in `src/mcp-servers/project-steering-analysis/`: interprets findings and assesses requirements, constraints, feasibility, alternatives, trade-offs and risks in the context of research. It records analysis findings.
      - `gunesis-project-steering-design` (Gunesis Project Steering Design), in `src/mcp-servers/project-steering-design/`: turns assessed requirements, constraints and trade-offs into design decisions in the context of analysis. It records design decisions.

## Development

Run `pnpm install`, which also installs the Node.js version the contract requires, and then `pnpm test`. The tests use Node's native test runner and native TypeScript stripping. To try the gateway in a browser before it is published, run `pnpm test-root`, or `pnpm test-root:watch` to restart it after every change.

The [Deliver](.github/workflows/deliver.yml) workflow installs with the contract check, tests and packs the package on every push to `main`. Run it by hand with `publish` ticked to publish that tested package to GitHub Packages; the version in `package.json` must be new.
