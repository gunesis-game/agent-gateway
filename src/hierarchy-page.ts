import type { McpNode } from './mcp-node.ts';
import type { Tool } from './mcp-types.ts';

const STYLE = `
:root {
  color-scheme: light dark;
  --page: light-dark(#eef1f0, #131817); --card: light-dark(#fff, #1c2321); --text: light-dark(#17211e, #e4ebe8);
  --quiet: light-dark(#56645f, #9aaaa4); --line: light-dark(#b9c6c1, #3c4a46); --inset: light-dark(#f4f7f6, #161c1a);
  --accent: light-dark(#17685a, #6fcab6); --edit: light-dark(#8a4b00, #f0b45e);
}
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 68rem; padding: 2rem 1rem 4rem; background: var(--page); color: var(--text); font: 1rem/1.5 system-ui, sans-serif; }
h1 { margin: 0; font-size: 1.6rem; }
h2, h3 { display: inline; margin: 0; font-size: 1.1rem; }
h3 { font-size: 1rem; }
h4 { margin: 1.25rem 0 .5rem; font-size: 1rem; }
header p { margin: .25rem 0 1.5rem; color: var(--quiet); }
code, pre { font: .875rem/1.5 ui-monospace, Consolas, monospace; }
ul { list-style: none; margin: 0; padding: 0; }
.tree ul { margin-left: 1.25rem; }
.tree ul > li { position: relative; padding: 1rem 0 0 1.75rem; }
.tree ul > li::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; border-left: 2px solid var(--line); }
.tree ul > li:last-child::before { bottom: auto; height: 2.75rem; }
.tree ul > li::after { content: ""; position: absolute; left: 0; top: 2.75rem; width: 1.75rem; border-top: 2px solid var(--line); }
details { background: var(--card); border: 1px solid var(--line); border-radius: .5rem; }
summary { padding: .75rem 1rem; cursor: pointer; }
summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: .5rem; }
summary code { margin-left: .5rem; color: var(--quiet); overflow-wrap: anywhere; }
.about { display: block; margin: .25rem 0 .5rem; max-width: 70ch; }
.chip { display: inline-block; margin-right: .375rem; padding: 0 .5rem; border: 1px solid; border-radius: 1rem; color: var(--accent); font-size: .875rem; }
.edit { color: var(--edit); }
.body { padding: 0 1rem 1rem; border-top: 1px solid var(--line); }
.body details { margin-top: .5rem; background: var(--inset); }
dl { display: grid; grid-template-columns: 8rem minmax(0, 1fr); gap: .5rem 1rem; margin: 1rem 0 0; }
dt { color: var(--quiet); }
dd { margin: 0; max-width: 75ch; white-space: pre-wrap; overflow-wrap: anywhere; }
pre { margin: 0; white-space: pre-wrap; }
@media (max-width: 40rem) {
  .tree ul { margin-left: .25rem; }
  .tree ul > li { padding-left: .75rem; }
  .tree ul > li::after { width: .75rem; }
  dl { grid-template-columns: minmax(0, 1fr); gap: 0; }
  dd { margin-bottom: .5rem; }
}
`;

/** The page for people: the tree of MCP servers with the metadata and tools that agents discover. */
export class HierarchyPage {
  readonly #html: string;

  /** The gateway's own tools are not on its node, because agents call them without discovering them. */
  constructor(root: McpNode, gatewayTools: readonly Tool[]) {
    const title = this.#escape(root.server.info.title ?? root.server.info.name);
    this.#html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>MCP server hierarchy</h1>
<p>What AI agents see through this gateway. Select a server or tool to open its metadata.</p>
</header>
<main class="tree">${this.#server(root, gatewayTools)}</main>
</body>
</html>
`;
  }

  response(): Response {
    return new Response(this.#html, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      },
    });
  }

  #server(node: McpNode, tools: readonly Tool[]): string {
    const { info } = node.server;
    const children = node.children.map(child => `<li>${this.#server(child, child.server.tools.map(local => local.tool))}</li>`);
    return `<details>
<summary><h2>${this.#escape(info.title ?? info.name)}</h2> <code>${this.#escape(info.name)}</code>
<span class="about">${this.#escape(info.description)}</span>
${tools.map(tool => this.#chip(tool)).join('')}</summary>
<div class="body">${this.#fields({ ...info, instructions: node.instructions })}
<h4>Tools</h4>
${tools.map(tool => this.#tool(tool)).join('')}</div>
</details>${children.length > 0 ? `<ul>${children.join('')}</ul>` : ''}`;
  }

  #chip(tool: Tool): string {
    const { readOnlyHint } = (tool.annotations ?? {}) as { readOnlyHint?: boolean };
    const edits = readOnlyHint === false;
    return `<span class="chip${edits ? ' edit' : ''}">${this.#escape(tool.name)}${edits ? ' (makes changes)' : ''}</span>`;
  }

  #tool(tool: Tool): string {
    return `<details><summary><h3>${this.#escape(tool.title ?? tool.name)}</h3> <code>${this.#escape(tool.name)}</code></summary>
<div class="body">${this.#fields(tool)}</div></details>`;
  }

  /** Every published field: text as it is, and anything else as JSON. */
  #fields(fields: object): string {
    const rows = Object.entries(fields).filter(([, value]) => value !== undefined).map(([name, value]) => {
      const text = typeof value === 'string' ? this.#escape(value) : `<pre>${this.#escape(JSON.stringify(value, null, 2))}</pre>`;
      return `<dt>${this.#escape(name)}</dt><dd>${text}</dd>`;
    });
    return `<dl>${rows.join('')}</dl>`;
  }

  #escape(text: string): string {
    return text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);
  }
}
