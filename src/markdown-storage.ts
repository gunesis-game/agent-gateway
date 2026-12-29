import type { Context } from '../config/context.ts';
import type { GatewayMarkdown } from './gateway-markdown.ts';
import { join } from 'node:path';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { ToolError } from './tool-error.ts';

// What the caller is told for each reason of a `UserFilesError`.
const REASONS = new Map<unknown, string>([
  ['not-allowed', 'The gateway is not allowed to use the file storage of the user who hosts it. '
    + 'That user must allow file storage where they signed in to the host, then try again.'],
  ['full', 'The file storage of the user who hosts the gateway is full. Free some space there, then try again.'],
  ['unavailable', 'The file storage of the user who hosts the gateway is unavailable. Try again later.'],
]);

/** One Markdown file of a server in UserFiles, empty until it is first written. `read` caches it on local disk. */
export class MarkdownStorage {
  readonly #files: GatewayMarkdown;
  readonly #name: string;
  readonly #oldName: string;
  readonly #maxBytes: number;
  readonly #cache: string;
  #valid = false;
  #pending: Promise<void> = Promise.resolve();

  constructor(uuid: string, folder: string, files: GatewayMarkdown, maxBytes: number) {
    if (!/^[0-9a-f]{32}$/.test(uuid)) throw new Error('A file is identified by a UUID without hyphens: ' + uuid);
    this.#files = files;
    // A name has at most 32 characters, the extension included.
    this.#name = uuid.slice(0, 29) + '.md';
    this.#oldName = uuid;
    this.#maxBytes = maxBytes;
    this.#cache = join(folder, this.#name);
  }

  read(request: Context): Promise<string> {
    return this.#queue(request, async enter => {
      if (this.#valid) {
        enter('local cache read');
        try {
          return await readFile(this.#cache, 'utf8');
        } catch (error) {
          this.#valid = false;
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
      const text = await this.#remote(request, enter);
      enter('local cache write');
      await writeFile(this.#cache, text, { mode: 0o600 });
      this.#valid = true;
      return text;
    });
  }

  /** Reads UserFiles without the cache, which another instance's edit does not invalidate. */
  latest(request: Context): Promise<string> {
    return this.#queue(request, enter => this.#remote(request, enter));
  }

  /** Edits always start from UserFiles. A file left without text is removed. */
  update(request: Context, transform: (source: string) => string): Promise<void> {
    return this.#queue(request, async enter => {
      const source = await this.#remote(request, enter);
      enter('edit');
      const result = transform(source);
      if (!result.isWellFormed()) throw new ToolError('The text must be valid Unicode.');
      const size = Buffer.byteLength(result);
      if (size > this.#maxBytes) throw new ToolError(`The text would be ${size} bytes; the most is ${this.#maxBytes}.`);
      enter('local cache invalidation');
      await this.clearCache();
      if (result === source) return;
      enter(result ? 'UserFiles.write' : 'UserFiles.remove');
      await (result ? this.#files.write(request, this.#name, result) : this.#files.remove(request, this.#name));
    });
  }

  async clearCache(): Promise<void> {
    this.#valid = false;
    await rm(this.#cache, { force: true });
  }

  async #remote(request: Context, enter: (step: string) => void): Promise<string> {
    enter('UserFiles.read');
    const text = await this.#files.read(request, this.#name);
    if (text !== undefined) return text;
    // Until every file has its .md name: a file still under the name without an extension moves to the new one.
    const old = await this.#files.read(request, this.#oldName);
    if (old === undefined) return '';
    enter('UserFiles.write');
    await this.#files.write(request, this.#name, old);
    enter('UserFiles.remove');
    await this.#files.remove(request, this.#oldName);
    return old;
  }

  /** Runs one operation at a time, and reports the step that failed. */
  #queue<T>(request: Context, run: (enter: (step: string) => void) => Promise<T>): Promise<T> {
    let step = '';
    const operation = this.#pending.then(() => run(name => { step = name; })).catch((error: unknown) => {
      if (error instanceof ToolError) throw error;
      this.#warn(request, step, error);
      const message = REASONS.get((error as { reason?: unknown } | undefined)?.reason);
      throw message ? new ToolError(message, { cause: error }) : error;
    });
    this.#pending = operation.then(() => {}, () => {});
    return operation;
  }

  #warn(request: Context, step: string, error: unknown): void {
    // Exception messages can contain paths or user content. Log only contract reasons and system codes.
    const { reason, code } = (error ?? {}) as { reason?: unknown; code?: unknown };
    let detail = 'unknown error';
    if (REASONS.has(reason)) detail = String(reason);
    else if (typeof code === 'string' && /^E[A-Z_]{1,30}$/.test(code)) detail = code;
    request.logger.warn.enqueue(new Error(`${this.#name} failed during ${step} (${detail})`));
  }
}
