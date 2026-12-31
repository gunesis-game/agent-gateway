import type { Context } from '../config/context.ts';
import type { HtmlText } from './html-text.ts';
import { MarkdownSections } from './markdown-sections.ts';
import type { McpNode } from './mcp-node.ts';
import type { McpServer, Tool } from './mcp-types.ts';
import { ToolError } from './tool-error.ts';

const STYLE = `
:root {
  color-scheme: light dark;
  --page: light-dark(#eef1f0, #131817); --card: light-dark(#fff, #1c2321); --text: light-dark(#17211e, #e4ebe8);
  --quiet: light-dark(#56645f, #9aaaa4); --line: light-dark(#d5ddda, #313d39); --inset: light-dark(#f4f7f6, #161c1a);
  --accent: light-dark(#17685a, #6fcab6); --edit: light-dark(#8a4b00, #f0b45e);
}
* { box-sizing: border-box; }
html { scroll-padding-top: 1.5rem; }
body { margin: 0; background: var(--page); color: var(--text); font: 1rem/1.6 system-ui, sans-serif; overflow-wrap: break-word; }
h1, h2, h3, h4, p { margin: 0; }
h1, h2, h3 { line-height: 1.25; text-wrap: balance; }
a { color: var(--accent); text-underline-offset: .2em; }
a:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: .25rem; }
code, pre { font: .875em/1.5 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; }
.layout { display: grid; grid-template-columns: 17rem minmax(0, 1fr); gap: 3rem; max-width: 80rem; margin: 0 auto; padding: 0 2rem; }
.side { position: sticky; top: 0; align-self: start; max-height: 100vh; overflow-y: auto; padding: 2.5rem 0; }
.side h1 { font-size: 1.375rem; }
.side p { margin: .5rem 0 1.5rem; color: var(--quiet); font-size: .9375rem; }
nav { scroll-target-group: auto; }
nav ul { list-style: none; margin: 0; padding: 0; }
nav ul ul { margin-left: .75rem; border-left: 1px solid var(--line); padding-left: .5rem; }
nav a { display: flex; justify-content: space-between; gap: .75rem; padding: .375rem .625rem; border-radius: .375rem; color: inherit; font-size: .9375rem; line-height: 1.35; text-decoration: none; }
nav a:hover { background: var(--card); }
nav a:target-current { background: var(--card); color: var(--accent); font-weight: 600; }
.count { color: var(--quiet); font-weight: 400; font-variant-numeric: tabular-nums; }
main { padding: 2.5rem 0 6rem; }
article { container-type: inline-size; margin-bottom: 2rem; padding: 2rem 2.25rem; background: var(--card); border: 1px solid var(--line); border-radius: .75rem; }
article h2 { font-size: 1.625rem; letter-spacing: -.01em; }
.context { margin-bottom: .375rem; color: var(--quiet); font-size: .875rem; }
.lede { margin: .625rem 0 1.75rem; max-width: 68ch; color: var(--quiet); font-size: 1.0625rem; }
section { padding: 1.125rem 0; border-top: 1px solid var(--line); }
section h3 { font-size: 1.0625rem; }
section p { max-width: 68ch; margin-top: .375rem; }
section code { padding: .1em .35em; background: var(--inset); border-radius: .25rem; }
section:target h3 { color: var(--accent); }
.anchor { margin-left: .25rem; color: var(--quiet); font-weight: 400; text-decoration: none; opacity: 0; }
section:hover .anchor, .anchor:focus-visible { opacity: 1; }
.note { padding: 1.125rem 0; border-top: 1px solid var(--line); color: var(--quiet); }
.failed { color: var(--edit); }
@container (min-width: 42rem) {
  section { display: grid; grid-template-columns: 13rem minmax(0, 1fr); gap: 2rem; }
  section h3 { line-height: 1.5; }
  section p { margin: 0; }
}
summary { cursor: pointer; }
.agents { border-top: 1px solid var(--line); padding-top: 1rem; font-size: .9375rem; }
.agents > summary { color: var(--quiet); }
.agents h3 { margin: 1.5rem 0 .5rem; font-size: 1rem; }
.tool { margin-top: .5rem; background: var(--inset); border: 1px solid var(--line); border-radius: .5rem; }
.tool summary { padding: .5rem .875rem; }
.tool h4 { display: inline; font-size: .9375rem; }
.tool code { margin: 0 .5rem; color: var(--quiet); }
.tool dl { margin: 0; padding: .875rem; border-top: 1px solid var(--line); }
.edit { color: var(--edit); font-size: .8125rem; }
dl { display: grid; grid-template-columns: 7rem minmax(0, 1fr); gap: .5rem 1rem; margin: 1rem 0 0; }
dt { color: var(--quiet); }
dd { margin: 0; max-width: 75ch; white-space: pre-wrap; overflow-wrap: anywhere; }
pre { margin: 0; white-space: pre-wrap; }
@media (max-width: 56rem) {
  .layout { display: block; padding: 0 1rem; }
  .side { position: static; max-height: none; padding: 1.5rem 0 0; }
  main { padding: 1.5rem 0 3rem; }
  article { padding: 1.25rem; }
  dl { grid-template-columns: minmax(0, 1fr); gap: 0; }
  dd { margin-bottom: .5rem; }
}
`;

/** A server with its recorded overview: its sections, or why they cannot be shown. */
type Entry = {
  node: McpNode;
  parent?: Entry;
  /** The path of the server in the tree, which is its address on the page. */
  id: string;
  sections: { heading: string; summary: string }[];
  failure?: string;
  children: Entry[];
};

/** The page for people: the overview recorded on each MCP server, in the tree of servers, with what agents discover. */
export class HierarchyPage {
  readonly #root: McpNode;
  readonly #gatewayTools: readonly Tool[];
  readonly #text: HtmlText;

  /** The gateway's own tools are not on its node, because agents call them without discovering them. */
  constructor(root: McpNode, gatewayTools: readonly Tool[], text: HtmlText) {
    this.#root = root;
    this.#gatewayTools = gatewayTools;
    this.#text = text;
  }

  async response(request: Context): Promise<Response> {
    const { info } = this.#root.server;
    const title = this.#text.escape(this.#title(this.#root));
    const entries = await Promise.all(this.#root.children.map(child => this.#entry(child, request)));
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<div class="layout">
<header class="side">
<h1>${title}</h1>
<p>${this.#text.escape(info.description)}</p>
<nav aria-label="Servers">${this.#links(entries)}</nav>
</header>
<main>
${entries.map(entry => this.#articles(entry)).join('')}${this.#agents(this.#root, this.#gatewayTools, 'How AI agents use the gateway')}
</main>
</div>
</body>
</html>
`;
    return new Response(html, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      },
    });
  }

  async #entry(node: McpNode, request: Context, parent?: Entry): Promise<Entry> {
    const { name } = node.server.info;
    const entry: Entry = { node, parent, id: parent ? `${parent.id}/${name}` : name, sections: [], children: [] };
    const [overview, children] = await Promise.all([
      this.#overview(node.server, request),
      Promise.all(node.children.map(child => this.#entry(child, request, entry))),
    ]);
    return Object.assign(entry, overview, { children });
  }

  /** One server's overview that cannot be read must not hide the others. */
  async #overview(server: McpServer, request: Context): Promise<Pick<Entry, 'sections' | 'failure'>> {
    try {
      const overview = new MarkdownSections(await server.overview?.read(request) ?? '', 2);
      return { sections: overview.titles.map(heading => ({ heading, summary: overview.read(heading)! })) };
    } catch (error) {
      // MarkdownStorage logs its failures. Only a ToolError is written for people to read.
      return { sections: [], failure: error instanceof ToolError ? error.message : 'This overview could not be read.' };
    }
  }

  #title(node: McpNode): string {
    return node.server.info.title ?? node.server.info.name;
  }

  #links(entries: readonly Entry[]): string {
    if (entries.length === 0) return '';
    const items = entries.map(({ node, id, sections, children }) => {
      const count = sections.length ? `<span class="count" title="Sections">${sections.length}</span>` : '';
      return `<li><a href="#${id}"><span>${this.#text.escape(this.#title(node))}</span>${count}</a>${this.#links(children)}</li>`;
    });
    return `<ul>${items.join('')}</ul>`;
  }

  /** The server and, after it, those below it. */
  #articles(entry: Entry): string {
    const { node, parent, id, children } = entry;
    const context = parent
      ? `<p class="context">In the context of <a href="#${parent.id}">${this.#text.escape(this.#title(parent.node))}</a></p>\n` : '';
    return `<article id="${id}">
${context}<h2>${this.#text.escape(this.#title(node))}</h2>
<p class="lede">${this.#text.escape(node.server.info.description)}</p>
${this.#sections(entry)}
${this.#agents(node, node.server.tools.map(local => local.tool), 'What AI agents see')}
</article>
${children.map(child => this.#articles(child)).join('')}`;
  }

  #sections({ id, sections, failure }: Entry): string {
    if (failure) return `<p class="note failed">${this.#text.escape(failure)}</p>`;
    if (sections.length === 0) return '<p class="note">Nothing has been recorded yet.</p>';
    return sections.map(({ heading, summary }) => {
      const anchor = this.#text.escape(`${id}/${encodeURIComponent(heading)}`);
      const paragraphs = summary.split(/\n\s*\n/).map(paragraph => `<p>${this.#text.markdown(paragraph)}</p>`);
      return `<section id="${anchor}">
<h3>${this.#text.markdown(heading)}<a class="anchor" href="#${anchor}" aria-label="Link to this section">#</a></h3>
<div>${paragraphs.join('')}</div>
</section>`;
    }).join('\n');
  }

  /** The published metadata and tools, closed until someone wants them. */
  #agents(node: McpNode, tools: readonly Tool[], label: string): string {
    return `<details class="agents"><summary>${label}</summary>
${this.#fields({ ...node.server.info, instructions: node.instructions })}
<h3>Tools</h3>
${tools.map(tool => this.#tool(tool)).join('')}</details>`;
  }

  #tool(tool: Tool): string {
    const { readOnlyHint } = (tool.annotations ?? {}) as { readOnlyHint?: boolean };
    const edit = readOnlyHint === false ? '<span class="edit">makes changes</span>' : '';
    return `<details class="tool"><summary><h4>${this.#text.escape(tool.title ?? tool.name)}</h4><code>${this.#text.escape(tool.name)}</code>${edit}</summary>
${this.#fields(tool)}</details>`;
  }

  /** Every published field: text as it is, and anything else as JSON. */
  #fields(fields: object): string {
    const rows = Object.entries(fields).filter(([, value]) => value !== undefined).map(([name, value]) => {
      const text = typeof value === 'string' ? this.#text.escape(value) : `<pre>${this.#text.escape(JSON.stringify(value, null, 2))}</pre>`;
      return `<dt>${this.#text.escape(name)}</dt><dd>${text}</dd>`;
    });
    return `<dl>${rows.join('')}</dl>`;
  }
}
