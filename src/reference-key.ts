import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export class ReferenceKey {
  readonly #path: string;
  #key?: Promise<Buffer>;

  constructor(folder: string) {
    this.#path = join(folder, 'reference-key');
  }

  get(): Promise<Buffer> {
    if (!this.#key) {
      this.#key = this.#readOrCreate().catch((error: unknown) => {
        this.#key = undefined;
        throw error;
      });
    }
    return this.#key;
  }

  async #readOrCreate(): Promise<Buffer> {
    try {
      const key = await readFile(this.#path);
      if (key.length !== 32) throw new Error('Invalid capability signing key');
      return key;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    // The contract gives one instance exclusive use of its Folder. One promise
    // serializes initialization, and rename makes creation crash-safe.
    const key = randomBytes(32);
    const temporary = this.#path + '.' + randomUUID();
    try {
      await writeFile(temporary, key, { mode: 0o600, flag: 'wx' });
      await rename(temporary, this.#path);
      return key;
    } finally {
      await rm(temporary, { force: true });
    }
  }
}
