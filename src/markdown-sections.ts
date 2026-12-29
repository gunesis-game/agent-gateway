import { ToolError } from './tool-error.ts';

const BLANK_START = /^(?:[ \t]*\r?\n)+/;

/** Markdown split at the headings of one level. Headings inside code fences are text. */
export class MarkdownSections {
  readonly #lines: string[];
  readonly #level: number;
  readonly #newline: string;
  /** Where each section ends the one before it; a heading above the level has no title. */
  readonly #headings: { index: number; title?: string }[] = [];

  constructor(source: string, level: number) {
    this.#lines = source.split(/\r\n?|\n/);
    this.#level = level;
    this.#newline = source.includes('\r\n') ? '\r\n' : '\n';
    const pattern = new RegExp(`^ {0,3}(#{1,${level}})(?:[ \\t]+(.*))?$`, 's');
    let fence = '';
    for (const [index, line] of this.#lines.entries()) {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/s.exec(line);
      if (fence) {
        if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
      } else if (marker) {
        fence = marker[1];
      } else {
        const heading = pattern.exec(line);
        if (heading) this.#headings.push({ index, title: heading[1].length === level ? heading[2]?.trim() : undefined });
      }
    }
    if (fence) throw new ToolError('Unclosed code fence');
  }

  /** Whether there is any heading at this level or above. */
  get hasHeadings(): boolean {
    return this.#headings.length > 0;
  }

  get titles(): string[] {
    return this.#headings.flatMap(({ title }) => title ? [title] : []);
  }

  /** The text below the heading, or undefined when there is no such heading. */
  read(title: string): string | undefined {
    const range = this.#range(title);
    return range && this.#trim(this.#lines.slice(range.start + 1, range.end));
  }

  /** The whole Markdown with the text below the heading replaced, or with the heading added at the end. */
  write(title: string, body: string): string {
    const { start, end } = this.#range(title) ?? { start: this.#lines.length, end: this.#lines.length };
    return this.#join([
      this.#trim(this.#lines.slice(0, start)),
      `${'#'.repeat(this.#level)} ${title}`,
      this.#trim(body.split(/\r\n?|\n/)),
      this.#trim(this.#lines.slice(end)),
    ]);
  }

  /** The whole Markdown without the heading and the text below it. */
  remove(title: string): string {
    const { start, end } = this.#range(title) ?? { start: this.#lines.length, end: this.#lines.length };
    return this.#join([this.#trim(this.#lines.slice(0, start)), this.#trim(this.#lines.slice(end))]);
  }

  #range(title: string): { start: number; end: number } | undefined {
    const matches = this.#headings.filter(heading => heading.title === title);
    if (matches.length > 1) throw new ToolError(`More than one heading is named "${title}". Its file must be corrected first.`);
    if (!matches.length) return undefined;
    const start = matches[0].index;
    return { start, end: this.#headings.find(heading => heading.index > start)?.index ?? this.#lines.length };
  }

  #join(parts: string[]): string {
    const text = parts.filter(Boolean).join(this.#newline.repeat(2));
    return text && text + this.#newline;
  }

  #trim(lines: string[]): string {
    return lines.join(this.#newline).replace(BLANK_START, '').trimEnd();
  }
}
