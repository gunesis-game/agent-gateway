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
  cache: string;
  valid: boolean;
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
      cache: join(folder, name), valid: false,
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

  static #warn(request: Context, name: string, step: string, error: unknown): void {
    // Exception messages can contain paths or user content. Log only contract reasons and system codes.
    const { reason, code } = (error ?? {}) as { reason?: unknown; code?: unknown };
    let detail = 'unknown error';
    if (reason === 'not-allowed' || reason === 'full' || reason === 'unavailable') detail = reason;
    else if (typeof code === 'string' && /^E[A-Z_]{1,30}$/.test(code)) detail = code;
    request.logger.warn.enqueue(new Error(`${name} failed during ${step} (${detail})`));
  }

  async clearCache(): Promise<void> {
    if (!this.#storage) return;
    this.#storage.valid = false;
    await rm(this.#storage.cache, { force: true });
  }

  // Only trust files populated by this instance. Edits always start from UserFiles.
  #access(storage: Storage, request: Context, transform?: (source: string) => string): Promise<string> {
    const { files, name, cache } = storage;
    let step = 'UserFiles.read';
    const operation = storage.pending.then(async () => {
      if (!transform && storage.valid) {
        step = 'local cache read';
        try {
          return await readFile(cache, 'utf8');
        } catch (error) {
          storage.valid = false;
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
      step = 'UserFiles.read';
      const remote = await files.read(request, name);
      step = 'bundled Markdown read';
      const text = remote ?? await readFile(this.#source, 'utf8');
      if (remote === undefined) {
        step = 'UserFiles.write (initial overview)';
        await files.write(request, name, text);
      }
      if (!transform) {
        step = 'local cache write';
        await writeFile(cache, text, { mode: 0o600 });
        storage.valid = true;
        return text;
      }
      step = 'curator edit';
      const result = transform(text);
      if (!result.isWellFormed() || Buffer.byteLength(result) > 40 * 1024) {
        throw new ToolInputError('Overview must be valid Unicode and fit in 40 KiB');
      }
      step = 'local cache invalidation';
      await this.clearCache();
      step = 'UserFiles.write (curator update)';
      await files.write(request, name, result);
      return result;
    }).catch((error: unknown) => {
      if (!(error instanceof ToolInputError)) MarkdownTool.#warn(request, name, step, error);
      throw error;
    });
    storage.pending = operation.then(() => {}, () => {});
    return operation;
  }
}
