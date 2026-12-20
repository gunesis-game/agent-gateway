import type { Context } from '../config/context.ts';
import type { GatewayMarkdown } from './gateway-markdown.ts';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolInputError } from './tool-input-error.ts';
import { readFile, rm, writeFile } from 'node:fs/promises';
import type { JsonObject, LocalTool, Tool } from './mcp-types.ts';

type Storage = {
  files: GatewayMarkdown;
  name: string;
  legacy: string;
  stage: string;
  pending: Promise<void>;
};

export abstract class MarkdownTool implements LocalTool {
  abstract readonly tool: Tool;
  readonly #source: URL;
  readonly #storage?: Storage;

  static storage(source: URL, folder: string, files: GatewayMarkdown): Storage {
    const server = basename(fileURLToPath(new URL('.', source)));
    const name = server + '.md';
    if (name.length > 32 || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(name)) {
      throw new Error('Invalid UserFiles overview name: ' + name);
    }
    return {
      files, name, pending: Promise.resolve(),
      legacy: join(folder, 'overview-' + Buffer.from(server).toString('hex') + '.md'),
      stage: join(folder, name + '.stage'),
    };
  }

  constructor(source: URL, storage?: Storage) {
    this.#source = source;
    this.#storage = storage;
  }

  protected static readOnly(metadata: { name: string; title: string; description: string }): Tool {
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
    return this.#storage ? this.#access(this.#storage, request) : readFile(this.#source, 'utf8');
  }

  protected async update(request: Context, transform: (source: string) => string): Promise<void> {
    if (!this.#storage) throw new Error('Read-only Markdown file');
    await this.#access(this.#storage, request, transform);
  }

  // Both tools share one staging path and queue. Never trust a stage left by a previous operation.
  #access(storage: Storage, request: Context, transform?: (source: string) => string): Promise<string> {
    const { files, name, legacy, stage } = storage;
    const operation = storage.pending.then(async () => {
      const remote = await files.read(request, name);
      const text = remote ?? await readFile(legacy, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return readFile(this.#source, 'utf8');
      });
      await writeFile(stage, text, { mode: 0o600 });
      const current = await readFile(stage, 'utf8');
      if (remote === undefined) {
        await files.write(request, name, current);
        await rm(legacy, { force: true });
      }
      if (!transform) return current;
      const result = transform(current);
      if (!result.isWellFormed() || Buffer.byteLength(result) > 40 * 1024) {
        throw new ToolInputError('Overview must be valid Unicode and fit in 40 KiB');
      }
      await writeFile(stage, result);
      const staged = await readFile(stage, 'utf8');
      await files.write(request, name, staged);
      return staged;
    }).finally(async () => {
      try {
        await rm(stage, { force: true });
      } catch {
        request.logger.warn.enqueue(new Error('Could not clear staging file for ' + name));
      }
    });
    storage.pending = operation.then(() => {}, () => {});
    return operation;
  }
}
