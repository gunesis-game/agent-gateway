import { ToolInputError } from './tool-input-error.ts';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import type { JsonObject, LocalTool, Tool } from './mcp-types.ts';

export abstract class MarkdownTool implements LocalTool {
  abstract readonly tool: Tool;
  readonly #source: URL;
  readonly #saved?: string;
  #pending = Promise.resolve();

  constructor(source: URL, saved?: string) {
    this.#source = source;
    this.#saved = saved;
  }

  protected static readOnly(metadata: { name: string; title: string; description: string }): Tool {
    return {
      ...metadata,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    };
  }

  async execute(args: JsonObject): Promise<JsonObject> {
    if (Object.keys(args).length !== 0) throw new ToolInputError('Markdown tools take no arguments');
    return { markdown: await this.#read() };
  }

  async #read(): Promise<string> {
    if (this.#saved) {
      try {
        return await readFile(this.#saved, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return readFile(this.#source, 'utf8');
  }

  // The server has one curator. Serialize the entire read-modify-write operation.
  protected update(transform: (source: string) => string): Promise<void> {
    const edit = this.#pending.then(async () => {
      if (!this.#saved) throw new Error('Read-only Markdown file');
      const result = transform(await this.#read());
      if (Buffer.byteLength(result) > 40 * 1024) throw new ToolInputError('Overview exceeds 40 KiB');
      const temporary = this.#saved + '.tmp';
      try {
        await writeFile(temporary, result, { mode: 0o600 });
        await rename(temporary, this.#saved);
      } finally {
        await rm(temporary, { force: true });
      }
    });
    this.#pending = edit.catch(() => {});
    return edit;
  }
}
