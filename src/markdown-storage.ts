import type { Context } from '../config/context.ts';
import type { GatewayMarkdown } from './gateway-markdown.ts';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { ToolError } from './tool-error.ts';

// What the caller is told for each reason of a `UserFilesError`.
const REASONS = new Map<unknown, string>([
  ['not-allowed', 'The gateway is not allowed to use the file storage of the user who hosts it. '
    + 'That user must allow file storage where they signed in to the host, then try again.'],
  ['full', 'The file storage of the user who hosts the gateway is full. Free some space there, then try again.'],
  ['unavailable', 'The file storage of the user who hosts the gateway is unavailable. Try again later.'],
]);

/** One server's overview in UserFiles, seeded from its bundled Markdown and cached on local disk. */
export class MarkdownStorage {
  readonly #source: URL;
  readonly #files: GatewayMarkdown;
  readonly #name: string;
  readonly #cache: string;
  #valid = false;
  #pending: Promise<void> = Promise.resolve();

  constructor(source: URL, folder: string, files: GatewayMarkdown) {
    const name = basename(fileURLToPath(new URL('.', source))) + '.md';
    if (name.length > 32 || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(name)) {
      throw new Error('Invalid UserFiles overview name: ' + name);
    }
    this.#source = source;
    this.#files = files;
    this.#name = name;
    this.#cache = join(folder, name);
  }

  read(request: Context): Promise<string> {
    return this.#access(request);
  }

  async update(request: Context, transform: (source: string) => string): Promise<void> {
    await this.#access(request, transform);
  }

  async clearCache(): Promise<void> {
    this.#valid = false;
    await rm(this.#cache, { force: true });
  }

  // Only trust files populated by this instance. Edits always start from UserFiles.
  #access(request: Context, transform?: (source: string) => string): Promise<string> {
    const name = this.#name;
    let step = 'UserFiles.read';
    const operation = this.#pending.then(async () => {
      if (!transform && this.#valid) {
        step = 'local cache read';
        try {
          return await readFile(this.#cache, 'utf8');
        } catch (error) {
          this.#valid = false;
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
      step = 'UserFiles.read';
      const remote = await this.#files.read(request, name);
      step = 'bundled Markdown read';
      const text = remote ?? await readFile(this.#source, 'utf8');
      if (remote === undefined) {
        step = 'UserFiles.write (initial overview)';
        await this.#files.write(request, name, text);
      }
      if (!transform) {
        step = 'local cache write';
        await writeFile(this.#cache, text, { mode: 0o600 });
        this.#valid = true;
        return text;
      }
      step = 'curator edit';
      const result = transform(text);
      if (!result.isWellFormed() || Buffer.byteLength(result) > 40 * 1024) {
        throw new ToolError('Overview must be valid Unicode and fit in 40 KiB');
      }
      step = 'local cache invalidation';
      await this.clearCache();
      step = 'UserFiles.write (curator update)';
      await this.#files.write(request, name, result);
      return result;
    }).catch((error: unknown) => {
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
