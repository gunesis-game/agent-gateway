import { readFile } from 'node:fs/promises';
import type { JsonObject, LocalTool, Tool } from './mcp-types.ts';

/** Contract for a read-only tool returning a server-owned Markdown document. */
export class MarkdownTool implements LocalTool {
  readonly tool: Tool;
  readonly #read: () => Promise<string>;

  constructor(metadata: { name: string; title: string; description: string }, file: URL | (() => Promise<string>)) {
    this.tool = {
      ...metadata,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    };
    this.#read = typeof file === 'function' ? file : () => readFile(file, 'utf8');
  }

  async execute(arguments_: JsonObject): Promise<JsonObject> {
    if (Object.keys(arguments_).length !== 0) throw new Error('Markdown tools take no arguments');
    return { markdown: await this.#read() };
  }
}
