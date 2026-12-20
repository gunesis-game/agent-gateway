import type { JsonObject, LocalTool, Tool } from './mcp-types.ts';
import type { OverviewDocument } from './overview-document.ts';

export class CuratorTool implements LocalTool {
  readonly #document: OverviewDocument;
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

  constructor(document: OverviewDocument) {
    this.#document = document;
  }

  async execute(args: JsonObject): Promise<JsonObject> {
    const { heading, markdown } = args;
    if (Object.keys(args).length !== 2 || typeof heading !== 'string' || !heading.trim()
      || typeof markdown !== 'string' || !markdown.trim()) throw new Error('Expected heading and markdown');
    await this.#document.replace(heading, markdown);
    return { heading, updated: true };
  }
}
