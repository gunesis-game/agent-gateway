import type { HtmlText } from './html-text.ts';

const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/s;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/s;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^ {0,3}([-*+]|(\d{1,9})[.)])(?:[ \t]+|$)/;
const DELIMITERS = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
// Deeper quotes and lists are shown as text, so that no text can exhaust the stack.
const MAX_DEPTH = 12;

/** A heading in rendered Markdown, with the id that links to it. */
export type MarkdownHeading = { id: string; level: number; text: string };
/** The headings so far, by id. */
type Headings = Map<string, MarkdownHeading>;

/** Turns the Markdown below a page's title into safe HTML: headings, paragraphs, lists, tables, quotes, code and rules. */
export class MarkdownHtml {
  readonly #text: HtmlText;

  constructor(text: HtmlText) {
    this.#text = text;
  }

  render(markdown: string): { html: string; headings: MarkdownHeading[] } {
    const headings: Headings = new Map();
    const html = this.#blocks(markdown.split(/\r\n?|\n/), headings, 0);
    return { html, headings: [...headings.values()] };
  }

  #blocks(lines: readonly string[], headings: Headings, depth: number): string {
    const html: string[] = [];
    let index = 0;
    /** Takes the lines that belong to a block, from the current one. */
    const take = (belongs: (line: string, at: number) => boolean): string[] => {
      const from = index;
      while (index < lines.length && belongs(lines[index], index)) index += 1;
      return lines.slice(from, index);
    };
    while (index < lines.length) {
      const start = index;
      const line = lines[start];
      const fence = FENCE.exec(line);
      const heading = HEADING.exec(line);
      if (!line.trim()) {
        index += 1;
      } else if (fence) {
        index += 1;
        const code = take(next => !this.#closes(next, fence[2]));
        index += 1;
        const indent = new RegExp(`^ {0,${fence[1].length}}`);
        html.push(`<pre tabindex="0"><code>${this.#text.escape(code.map(next => next.replace(indent, '')).join('\n'))}</code></pre>`);
      } else if (heading) {
        index += 1;
        html.push(this.#heading(heading[1].length, heading[2] ?? '', headings));
      } else if (RULE.test(line)) {
        index += 1;
        html.push('<hr>');
      } else if (this.#isTable(lines, index)) {
        html.push(this.#table(take((next, at) => at <= start + 1 || next.includes('|'))));
      } else if (depth < MAX_DEPTH && QUOTE.test(line)) {
        const quoted = take(next => QUOTE.test(next)).map(next => next.replace(QUOTE, ''));
        html.push(`<blockquote>${this.#blocks(quoted, headings, depth + 1)}</blockquote>`);
      } else if (depth < MAX_DEPTH && ITEM.test(line)) {
        const marker = this.#marker(line);
        html.push(this.#list(take((next, at) => this.#inList(lines, next, at, marker)), headings, depth));
      } else {
        html.push(`<p>${this.#paragraph(take((next, at) => at === start || (next.trim() !== '' && !this.#starts(lines, at))))}</p>`);
      }
    }
    return html.join('\n');
  }

  #closes(line: string, opening: string): boolean {
    const fence = FENCE.exec(line);
    return fence !== null && fence[2].startsWith(opening) && !fence[3].trim();
  }

  /** Whether a line starts a block of its own, also right below a paragraph. */
  #starts(lines: readonly string[], index: number): boolean {
    const line = lines[index];
    const number = ITEM.exec(line)?.[2];
    return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || this.#isTable(lines, index)
      // A wrapped line can begin with a number, so only a list that starts at 1 interrupts.
      || (ITEM.test(line) && (number === undefined || Number(number) === 1));
  }

  #heading(level: number, title: string, headings: Headings): string {
    const base = encodeURIComponent(title.trim()) || 'section';
    let id = base;
    for (let copy = headings.size + 1; headings.has(id); copy += 1) id = `${base}-${copy}`;
    headings.set(id, { id, level, text: title });
    // The page's title is the h1, and the detail below it starts at ###.
    const tag = `h${Math.max(2, level - 1)}`;
    const anchor = this.#text.escape(id);
    return `<${tag} id="${anchor}">${this.#text.markdown(title)}<a class="anchor" href="#${anchor}" aria-label="Link to this heading">#</a></${tag}>`;
  }

  #paragraph(lines: readonly string[]): string {
    // Two spaces or a backslash at the end of a line break it.
    return lines.map(line => line.trimStart()).join('\n').trimEnd().split(/(?: {2,}|\\)\n/)
      .map(part => this.#text.markdown(part)).join('<br>\n');
  }

  /** The kind of list an item belongs to: its bullet, or the character after its number. */
  #marker(line: string): string | undefined {
    return ITEM.exec(line)?.[1].at(-1);
  }

  #inList(lines: readonly string[], line: string, index: number, marker: string | undefined): boolean {
    if (/^(?: {2,}|\t)/.test(line)) return true;
    if (!line.trim()) {
      const next = lines.slice(index).find(text => text.trim());
      return next !== undefined && (/^(?: {2,}|\t)/.test(next) || (this.#marker(next) === marker && !RULE.test(next)));
    }
    if (ITEM.test(line)) return this.#marker(line) === marker && !RULE.test(line);
    // Text that wraps without an indent still belongs to the item above it.
    return Boolean(lines[index - 1]?.trim()) && !this.#starts(lines, index);
  }

  #list(lines: readonly string[], headings: Headings, depth: number): string {
    const base = /^ */.exec(lines[0])![0].length;
    const items: string[][] = [];
    for (const line of lines) {
      const item = ITEM.exec(line);
      if (item && /^ */.exec(line)![0].length < base + 2) items.push([line.slice(item[0].length)]);
      else items.at(-1)!.push(line.replaceAll('\t', '    '));
    }
    // A list with blank lines between its items or their paragraphs is spaced like paragraphs.
    const loose = items.some((item, index) => item.some((line, at) => !line.trim() && at > 0 && (index < items.length - 1 || at < item.length - 1)));
    const html = items.map(([first, ...rest]) => {
      const indent = Math.min(...rest.filter(line => line.trim()).map(line => /^ */.exec(line)![0].length));
      const body = this.#blocks([first, ...rest.map(line => line.slice(Math.min(indent, line.length)))], headings, depth + 1);
      return `<li>${loose ? body : body.replace(/^<p>([^]*?)<\/p>/, '$1')}</li>`;
    }).join('\n');
    const number = ITEM.exec(lines[0])![2];
    if (number === undefined) return `<ul>\n${html}\n</ul>`;
    return `<ol${Number(number) === 1 ? '' : ` start="${Number(number)}"`}>\n${html}\n</ol>`;
  }

  #isTable(lines: readonly string[], index: number): boolean {
    const next = lines[index + 1];
    return next !== undefined && lines[index].includes('|') && DELIMITERS.test(next)
      && this.#cells(lines[index]).length === this.#cells(next).length;
  }

  #table([head, delimiters, ...rows]: readonly string[]): string {
    const columns = this.#cells(delimiters).map(cell => {
      if (!cell.endsWith(':')) return '';
      return cell.startsWith(':') ? ' class="center"' : ' class="right"';
    });
    const row = (line: string, tag: string): string => {
      const cells = this.#cells(line);
      while (cells.length < columns.length) cells.push('');
      return `<tr>${cells.map((cell, index) => `<${tag}${columns[index] ?? ''}>${this.#text.markdown(cell)}</${tag}>`).join('')}</tr>`;
    };
    return `<div class="table" tabindex="0"><table>
<thead>${row(head, 'th')}</thead>
<tbody>${rows.map(line => row(line, 'td')).join('\n')}</tbody>
</table></div>`;
  }

  /** The cells of a row. A pipe that belongs to a cell is written with a backslash. */
  #cells(line: string): string[] {
    return line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'));
  }
}
