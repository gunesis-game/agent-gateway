import type { Context } from '../config/context.ts';
import type { HtmlDocument } from './html-document.ts';
import type { HtmlText } from './html-text.ts';
import type { MarkdownHeading, MarkdownHtml } from './markdown-html.ts';
import { MarkdownSections } from './markdown-sections.ts';
import type { McpNode } from './mcp-node.ts';
import { ToolError } from './tool-error.ts';

/** The page for people to read one section of a server: its summary and all its detail, beside the other sections. */
export class SectionPage {
  readonly #root: McpNode;
  readonly #text: HtmlText;
  readonly #markdown: MarkdownHtml;
  readonly #document: HtmlDocument;

  constructor(root: McpNode, text: HtmlText, markdown: MarkdownHtml, document: HtmlDocument) {
    this.#root = root;
    this.#text = text;
    this.#markdown = markdown;
    this.#document = document;
  }

  /** `path` is the server's path in the tree, and `heading` that of the section in its overview. */
  async response(path: string, heading: string, request: Context): Promise<Response> {
    const node = path.split('/').reduce<McpNode | undefined>((above, name) => above?.child(name), this.#root);
    if (!node) {
      return this.#document.response('Not found', `<div class="layout"><main>
<a class="back" href="/">Back to the overview</a>
<p>There is no such server.</p>
</main></div>`, 404);
    }
    const [titles, section] = await Promise.all([this.#titles(node, request), this.#section(node, heading, request)]);
    const server = this.#text.escape(node.server.info.title ?? node.server.info.name);
    const back = this.#text.escape(`/#${path}`);
    return this.#document.response(heading, `<div class="layout reading">
<header class="side">
<a class="back" href="/">All servers</a>
<h2>${server}</h2>
<nav class="sections" aria-label="Sections">${this.#sections(path, heading, titles)}</nav>
</header>
${this.#contents(section.headings)}<main>
<article>
<p class="context"><a href="${back}">${server}</a></p>
<h1>${this.#text.markdown(heading)}</h1>
${section.html}
</article>
${this.#turn(path, heading, titles)}
</main>
</div>`);
  }

  /** The sections to go to. Without them, the section itself can still be read. */
  async #titles(node: McpNode, request: Context): Promise<string[]> {
    try {
      return new MarkdownSections(await node.server.overview?.read(request) ?? '', 2).titles;
    } catch {
      // MarkdownStorage logs its failures.
      return [];
    }
  }

  async #section(node: McpNode, heading: string, request: Context): Promise<{ html: string; headings: MarkdownHeading[] }> {
    try {
      const section = await node.server.section?.read(heading, request);
      if (!section) throw new ToolError('This server has no sections.');
      const { html, headings } = this.#markdown.render(section.markdown);
      const lede = `<p class="lede">${this.#text.markdown(section.summary)}</p>`;
      return { html: `${lede}\n${html ? `<div class="detail">${html}</div>` : '<p class="note">No detail has been recorded yet.</p>'}`, headings };
    } catch (error) {
      // As on the overview page, only a ToolError is written for people to read.
      const message = error instanceof ToolError ? error.message : 'This section could not be read.';
      return { html: `<p class="note failed">${this.#text.escape(message)}</p>`, headings: [] };
    }
  }

  #sections(path: string, current: string, titles: readonly string[]): string {
    const items = titles.map(title =>
      `<li><a href="${this.#address(path, title)}"${title === current ? ' aria-current="page"' : ''}>${this.#text.label(title)}</a></li>`);
    return items.length ? `<ul>${items.join('')}</ul>` : '';
  }

  /** The headings of a section that has enough of them to need a list. */
  #contents(headings: readonly MarkdownHeading[]): string {
    const listed = headings.filter(({ level }) => level <= 4);
    if (listed.length < 2) return '';
    const items = listed.map(({ id, level, text }) =>
      `<li${level === 4 ? ' class="deeper"' : ''}><a href="#${this.#text.escape(id)}">${this.#text.label(text)}</a></li>`);
    return `<nav class="contents" aria-label="On this page"><h2>On this page</h2><ul>${items.join('')}</ul></nav>\n`;
  }

  /** Links to the sections before and after this one. */
  #turn(path: string, current: string, titles: readonly string[]): string {
    const index = titles.indexOf(current);
    if (index < 0) return '';
    const link = (title: string | undefined, name: string, label: string): string => title === undefined ? ''
      : `<a class="${name}" href="${this.#address(path, title)}"><span>${label}</span>${this.#text.label(title)}</a>`;
    return `<nav class="turn" aria-label="Other sections">${link(titles[index - 1], 'previous', 'Previous')}${link(titles[index + 1], 'next', 'Next')}</nav>`;
  }

  #address(path: string, heading: string): string {
    return this.#text.escape(`?${new URLSearchParams({ server: path, section: heading })}`);
  }
}
