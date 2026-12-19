import type { Bootstrap } from '../config/bootstrap.ts';
import type { Context } from '../config/context.ts';
import type { GatewayData } from './gateway-data.ts';
import type { RpcResponse } from './mcp-types.ts';
import { CapabilityReference } from './capability-reference.ts';
import { JsonBody } from './json-body.ts';
import { McpGateway } from './mcp-gateway.ts';
import { McpNode } from './mcp-node.ts';
import { ReferenceKey } from './reference-key.ts';

export class App implements Bootstrap {
  readonly #gateway: McpGateway;

  constructor(data: GatewayData) {
    const key = new ReferenceKey(data.path);
    // Each MCP server lives in src/mcp-servers/<name>/ and is placed in the tree here.
    const tree = new McpNode({ name: 'agent-gateway', description: 'Hierarchical MCP gateway', tools: [] }, []);
    this.#gateway = new McpGateway(tree, new CapabilityReference(() => key.get()));
  }

  async handle(context: Context): Promise<Response> {
    const http = context.request;
    if (http.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const origin = http.headers.get('origin');
    if (origin !== null && origin !== new URL(http.url).origin) return new Response(null, { status: 403 });
    if (http.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return new Response(null, { status: 415 });
    }
    const body = await JsonBody.read(http.body);
    if (body.status === 'too_large') return new Response(null, { status: 413 });
    if (body.status !== 'ok') return this.#respond(McpGateway.error(null, -32700, 'Parse error'));
    const parsed = McpGateway.parse(body.value);
    if ('response' in parsed) return this.#respond(parsed.response);
    const rpc = parsed.request;
    if (http.headers.get('Mcp-Method') !== rpc.method ||
        http.headers.get('MCP-Protocol-Version') !== McpGateway.protocolVersion ||
        (rpc.method === 'tools/call' && http.headers.get('Mcp-Name') !== rpc.params.name)) {
      return this.#respond(McpGateway.error(rpc.id, -32020, 'MCP header mismatch'));
    }
    return this.#respond(await this.#gateway.handle(rpc, context.identity.user));
  }

  #respond(response: RpcResponse): Response {
    const status = response.error ? (response.error.code === -32601 ? 404 : 400) : 200;
    return Response.json(response, { status, headers: { 'MCP-Protocol-Version': McpGateway.protocolVersion } });
  }
}
