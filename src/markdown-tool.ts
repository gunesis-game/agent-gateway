import type { Context } from '../config/context.ts';
import { readFile } from 'node:fs/promises';
import { ToolInputError } from './tool-input-error.ts';
import type { MarkdownStorage } from './markdown-storage.ts';
import type { JsonObject, LocalTool, Tool } from './mcp-types.ts';

/** A tool that returns one Markdown document: from its storage when it has one, else the bundled file. */
export abstract class MarkdownTool implements LocalTool {
  abstract readonly tool: Tool;
  readonly #source: URL;
  readonly #storage?: MarkdownStorage;

  constructor(source: URL, storage?: MarkdownStorage) {
    this.#source = source;
    this.#storage = storage;
  }

  protected readOnly(metadata: { name: string; title: string; description: string }): Tool {
    return {
      ...metadata,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    };
  }

  async execute(args: JsonObject, _context: JsonObject, request: Context): Promise<JsonObject> {
    if (Object.keys(args).length !== 0) throw new ToolInputError('Markdown tools take no arguments');
    return { markdown: await this.read(request) };
  }

  read(request: Context): Promise<string> {
    return this.#storage ? this.#storage.read(request) : readFile(this.#source, 'utf8');
  }

  protected async update(request: Context, transform: (source: string) => string): Promise<void> {
    if (!this.#storage) throw new Error('Read-only Markdown file');
    await this.#storage.update(request, transform);
  }

  async clearCache(): Promise<void> {
    await this.#storage?.clearCache();
  }
}
