import type { Bootstrap } from '../config/bootstrap.ts';
import type { Context } from '../config/context.ts';

export class App implements Bootstrap {
  async handle(_context: Context): Promise<Response> {
    return new Response('Gateway not implemented', { status: 501 });
  }
}
