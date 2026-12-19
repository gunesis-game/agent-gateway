import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Route } from './mcp-types.ts';

export class CapabilityReference {
  readonly #key: () => Promise<Buffer>;
  readonly #now: () => number;

  constructor(key: () => Promise<Buffer>, now: () => number = Date.now) {
    this.#key = key;
    this.#now = now;
  }

  async issue(user: string, route: Route): Promise<string> {
    const payload = Buffer.from(JSON.stringify({
      ...route,
      expires: this.#now() + 15 * 60_000,
    })).toString('base64url');
    const reference = payload + '.' + (await this.#sign(user, payload)).toString('base64url');
    if (reference.length > 16_384) throw new Error('Capability hierarchy is too deep');
    return reference;
  }

  async resolve(user: string, reference: unknown): Promise<Route | undefined> {
    if (typeof reference !== 'string' || reference.length > 16_384 ||
        !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(reference)) return undefined;
    const [payload, signature] = reference.split('.');
    const expected = await this.#sign(user, payload);
    const supplied = Buffer.from(signature, 'base64url');
    if (supplied.length !== expected.length ||
        supplied.toString('base64url') !== signature ||
        !timingSafeEqual(supplied, expected)) return undefined;
    try {
      const route = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (typeof route.tool !== 'string' ||
          (route.childReference !== undefined && typeof route.childReference !== 'string') ||
          !Number.isSafeInteger(route.expires) || route.expires <= this.#now()) return undefined;
      return { tool: route.tool, childReference: route.childReference };
    } catch {
      return undefined;
    }
  }

  async #sign(user: string, payload: string): Promise<Buffer> {
    return createHmac('sha256', await this.#key())
      .update(JSON.stringify([user, payload])).digest();
  }
}
