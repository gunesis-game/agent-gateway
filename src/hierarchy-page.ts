import type { Context } from '../config/context.ts';
import type { HtmlDocument } from './html-document.ts';
import type { HtmlText } from './html-text.ts';
import { MarkdownSections } from './markdown-sections.ts';
import type { McpNode } from './mcp-node.ts';
import type { McpServer, Tool } from './mcp-types.ts';
import { ToolError } from './tool-error.ts';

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
  readonly #document: HtmlDocument;

  /** The gateway's own tools are not on its node, because agents call them without discovering them. */
  constructor(root: McpNode, gatewayTools: readonly Tool[], text: HtmlText, document: HtmlDocument) {
    this.#root = root;
    this.#gatewayTools = gatewayTools;
    this.#text = text;
    this.#document = document;
  }

  async response(request: Context): Promise<Response> {
    const { info } = this.#root.server;
    const title = this.#title(this.#root);
    const entries = await Promise.all(this.#root.children.map(child => this.#entry(child, request)));
    return this.#document.response(title, `<div class="layout">
<header class="side">
<h1>${this.#text.escape(title)}</h1>
<p>${this.#text.escape(info.description)}</p>
<nav aria-label="Servers">${this.#links(entries)}</nav>
</header>
<main>
${entries.map(entry => this.#articles(entry)).join('')}${this.#agents(this.#root, this.#gatewayTools, 'How AI agents use the gateway')}
</main>
</div>`);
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
      const detail = this.#text.escape(`?${new URLSearchParams({ server: id, section: heading })}`);
      const paragraphs = summary.split(/\n\s*\n/).map(paragraph => `<p>${this.#text.markdown(paragraph)}</p>`);
      return `<section id="${anchor}">
<h3><a href="${detail}">${this.#text.label(heading)}</a><a class="anchor" href="#${anchor}" aria-label="Link to this section">#</a></h3>
<div>${paragraphs.join('')}<p class="more"><a href="${detail}" aria-label="Read more: ${this.#text.escape(heading)}">Read more</a></p></div>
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
