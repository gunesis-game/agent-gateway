import type { Bootstrap } from '../config/bootstrap.ts';
import type { Context } from '../config/context.ts';
import type { ChildMcp } from './child-mcp.ts';
import type { GatewayData } from './gateway-data.ts';
import type { RpcResponse } from './mcp-types.ts';
import { CapabilityReference } from './capability-reference.ts';
import { McpNode } from './mcp-node.ts';
import { ReferenceKey } from './reference-key.ts';
import { JsonBody } from './json-body.ts';

export class App implements Bootstrap {
  readonly #child: ChildMcp;
  readonly #node: McpNode;

  constructor(child: ChildMcp, data: GatewayData) {
    this.#child = child;
    const key = new ReferenceKey(data.path);
    this.#node = new McpNode('agent-gateway', new CapabilityReference(() => key.get()));
  }

  async handle(context: Context): Promise<Response> {
    const request = context.request;
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const bad = (code: number, message: string, id: unknown = null) =>
      Response.json({ jsonrpc: '2.0', id, error: { code, message } }, { status: 400 });
    const origin = request.headers.get('origin');
    if (origin !== null && origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return new Response(null, { status: 415 });
    }
    const body = await JsonBody.read(request.body);
    if (body.status === 'too_large') return new Response(null, { status: 413 });
    if (body.status !== 'ok') return bad(-32700, 'Parse error');
    const payload = body.value;
    const rpc = payload as { method?: string; id?: unknown; params?: { name?: unknown; _meta?: Record<string, unknown> } } | null;
    if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc)) return bad(-32600, 'Invalid Request');
    const id = typeof rpc.id === 'string' || Number.isSafeInteger(rpc.id) ? rpc.id : null;
    const method = request.headers.get('Mcp-Method');
    const version = request.headers.get('MCP-Protocol-Version');
    const bodyVersion = rpc.params?._meta?.['io.modelcontextprotocol/protocolVersion'];
    if (method !== rpc.method || !version || version !== bodyVersion ||
        (method === 'tools/call' && request.headers.get('Mcp-Name') !== rpc.params?.name)) {
      return bad(-32020, 'MCP header mismatch', id);
    }
    const result = await this.#node.handle(payload, context.identity.user, async downstream => {
      // The root delivers this only to the immediate child channel. No consumer
      // chooses an endpoint or supplies the private context passed to it.
      const response = await this.#child.produce(context, JSON.stringify(downstream));
      if (!response?.ok) return undefined;
      const result = await JsonBody.read(response.body);
      return result.status === 'ok' ? result.value as RpcResponse : undefined;
    });
    const status = result.error ? (result.error.code === -32601 ? 404 : 400) : 200;
    return Response.json(result, { status, headers: { 'MCP-Protocol-Version': McpNode.protocolVersion } });
  }
}
