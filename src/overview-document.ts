import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export class OverviewDocument {
  readonly #source: URL;
  readonly #saved: string;
  #pending = Promise.resolve();

  constructor(serverFile: URL, folder: string) {
    this.#source = new URL('./overview.md', serverFile);
    const name = basename(fileURLToPath(new URL('.', serverFile)));
    this.#saved = join(folder, 'overview-' + Buffer.from(name).toString('hex') + '.md');
  }

  async read(): Promise<string> {
    try {
      return await readFile(this.#saved, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return readFile(this.#source, 'utf8');
    }
  }

  replace(heading: string, markdown: string): Promise<void> {
    const edit = this.#pending.then(() => this.#edit(heading, markdown));
    this.#pending = edit.catch(() => {});
    return edit;
  }

  async #edit(heading: string, markdown: string): Promise<void> {
    const source = await this.read();
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lines = source.split(/\r?\n/);
    const body = markdown.replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd().split(/\r\n?|\n/);
    if (OverviewDocument.#headings(body).length) throw new Error('Unexpected top-level heading');
    const headings = OverviewDocument.#headings(lines);
    const matches = headings.filter(item => item.title === heading);
    if (matches.length !== 1) throw new Error('Expected one matching section');
    const start = matches[0].index + 1;
    const end = headings.find(item => item.index >= start)?.index ?? lines.length;
    const result = [...lines.slice(0, start), '', ...body, '', ...lines.slice(end)].join(newline);
    if (Buffer.byteLength(result) > 40 * 1024) throw new Error('Overview exceeds 40 KiB');

    // One writer per document. Reuse the staging path after interrupted writes.
    const temporary = this.#saved + '.tmp';
    try {
      await writeFile(temporary, result, { mode: 0o600 });
      await rename(temporary, this.#saved);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  static #headings(lines: string[]): { index: number; title?: string }[] {
    const headings = [];
    let fence = '';
    for (const [index, line] of lines.entries()) {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/s.exec(line);
      if (fence) {
        if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
      } else if (marker) {
        fence = marker[1];
      } else {
        const heading = /^ {0,3}(#{1,2})(?:[ \t]+(.*))?$/s.exec(line);
        if (heading) headings.push({ index, title: heading[1] === '##' ? heading[2]?.trim() : undefined });
      }
    }
    if (fence) throw new Error('Unclosed code fence');
    return headings;
  }
}
