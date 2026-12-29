import type { Context } from '../config/context.ts';
import type { UserFiles } from '../config/user-files.ts';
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
  readonly #files: UserFiles;
  readonly #name: string;
  readonly #label: string;
  readonly #maxBytes: number;
  readonly #cache: string;
  #valid = false;
  #pending: Promise<void> = Promise.resolve();

  /** `kind` tells apart a server's files, which have the same name in different UserFiles. */
  constructor(server: string, kind: string, folder: string, files: UserFiles, maxBytes: number) {
    const name = server + '.md';
    if (name.length > 32 || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(name)) {
      throw new Error('Invalid UserFiles name: ' + name);
    }
    this.#files = files;
    this.#name = name;
    this.#label = `${server} ${kind}`;
    this.#maxBytes = maxBytes;
    this.#cache = join(folder, `${server}.${kind}.md`);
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

  /** Edits always start from UserFiles. */
  update(request: Context, transform: (source: string) => string): Promise<void> {
    return this.#queue(request, async enter => {
      const source = await this.#remote(request, enter);
      enter('edit');
      const result = transform(source);
      if (!result.isWellFormed()) throw new ToolError('The text must be valid Unicode.');
      const size = Buffer.byteLength(result);
      if (size > this.#maxBytes) throw new ToolError(`The ${this.#label} would be ${size} bytes; the most is ${this.#maxBytes}.`);
      enter('local cache invalidation');
      await this.clearCache();
      enter('UserFiles.write');
      await this.#files.write(request, this.#name, result);
    });
  }

  async clearCache(): Promise<void> {
    this.#valid = false;
    await rm(this.#cache, { force: true });
  }

  async #remote(request: Context, enter: (step: string) => void): Promise<string> {
    enter('UserFiles.read');
    return await this.#files.read(request, this.#name) ?? '';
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
    request.logger.warn.enqueue(new Error(`${this.#label} failed during ${step} (${detail})`));
  }
}
