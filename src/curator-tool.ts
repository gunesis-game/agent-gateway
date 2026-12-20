import { MarkdownTool } from './markdown-tool.ts';
import type { JsonObject, Tool } from './mcp-types.ts';

export class CuratorTool extends MarkdownTool {
  readonly tool: Tool = {
    name: 'curator',
    title: 'Server curator',
    description: 'Replace the body of one existing ## section in this server’s shared overview. '
      + 'Supply the exact heading text without ## and non-empty Markdown. Use ### or deeper for subsections.',
    inputSchema: {
      type: 'object',
      properties: {
        heading: { type: 'string', minLength: 1 },
        markdown: { type: 'string', minLength: 1 },
      },
      required: ['heading', 'markdown'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  };

  override async execute(args: JsonObject): Promise<JsonObject> {
    const { heading, markdown } = args;
    if (Object.keys(args).length !== 2 || typeof heading !== 'string' || !heading.trim()
      || typeof markdown !== 'string' || !markdown.trim()) throw new Error('Expected heading and markdown');
    await this.update(source => CuratorTool.#replace(source, heading, markdown));
    return { heading, updated: true };
  }

  static #replace(source: string, heading: string, markdown: string): string {
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lines = source.split(/\r?\n/);
    const body = markdown.replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd().split(/\r\n?|\n/);
    if (CuratorTool.#headings(body).length) throw new Error('Unexpected top-level heading');
    const headings = CuratorTool.#headings(lines);
    const matches = headings.filter(item => item.title === heading);
    if (matches.length !== 1) throw new Error('Expected one matching section');
    const start = matches[0].index + 1;
    const end = headings.find(item => item.index >= start)?.index ?? lines.length;
    return [...lines.slice(0, start), '', ...body, '', ...lines.slice(end)].join(newline);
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
