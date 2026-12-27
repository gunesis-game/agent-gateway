import type { Context } from '../config/context.ts';
import { ToolError } from './tool-error.ts';
import type { CapabilityReference } from './capability-reference.ts';
import type { McpNode } from './mcp-node.ts';
import type { JsonObject, McpRequest, RequestId, RpcResponse, Tool } from './mcp-types.ts';

const PROTOCOL = 'io.modelcontextprotocol/protocolVersion';
const CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities';
const SERVER_INFO = 'io.modelcontextprotocol/serverInfo';
const REFERENCE = 'gunesis-game/agent-gateway/reference';
const PROTOCOL_VERSION = '2026-07-28';

type Parsed = { request: McpRequest } | { response: RpcResponse };

export class McpGateway {
  readonly #root: McpNode;
  readonly #references: CapabilityReference;
  /** The tools of the gateway itself. */
  readonly tools: readonly Tool[];

  constructor(root: McpNode, references: CapabilityReference) {
    this.#root = root;
    this.#references = references;
    this.tools = this.#gatewayTools(references.maxLength);
  }

  /** The gateway's own tools, with reference arguments bounded by what references accept. */
  #gatewayTools(maxLength: number): Tool[] {
    const reference = { type: 'string', maxLength };
    return [{
      name: 'discover',
      description: 'Without child: lists the child MCP servers of parent, each with its MCP serverInfo (name, title, description) and instructions; omit parent for the servers below the gateway. With child: lists that child server\'s tools as a standard MCP ListToolsResult. References are the _meta["gunesis-game/agent-gateway/reference"] of earlier results.',
      inputSchema: {
        type: 'object',
        properties: { parent: reference, child: reference },
        additionalProperties: false,
      },
    }, {
      name: 'invoke',
      description: 'Invoke a discovered tool using its _meta["gunesis-game/agent-gateway/reference"] and arguments matching its inputSchema.',
      inputSchema: {
        type: 'object',
        properties: { reference, arguments: { type: 'object' } },
        required: ['reference', 'arguments'], additionalProperties: false,
      },
    }];
  }

  /** Validates the JSON-RPC envelope and MCP request metadata. */
  parse(input: unknown): Parsed {
    const request = this.#object(input);
    const id = request?.id;
    const validId = typeof id === 'string' || Number.isSafeInteger(id);
    // Null is used only for an invalid request whose id cannot be determined.
    const fail = (code: number, message: string, data?: JsonObject): Parsed =>
      ({ response: this.error(validId ? id as RequestId : null, code, message, data) });
    if (!request || request.jsonrpc !== '2.0' || !validId || typeof request.method !== 'string') {
      return fail(-32600, 'Invalid Request');
    }
    const params = this.#object(request.params);
    const meta = this.#object(params?._meta);
    if (!params || !meta || typeof meta[PROTOCOL] !== 'string' || !this.#object(meta[CAPABILITIES])) {
      return fail(-32602, 'Missing MCP request metadata');
    }
    if (meta[PROTOCOL] !== PROTOCOL_VERSION) {
      return fail(-32022, 'Unsupported protocol version', {
        supported: [PROTOCOL_VERSION], requested: meta[PROTOCOL],
      });
    }
    return { request: { id: id as RequestId, method: request.method, params } };
  }

  error(id: RequestId | null, code: number, message: string, data?: JsonObject): RpcResponse {
    return { jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } };
  }

  async handle(request: McpRequest, context: Context): Promise<RpcResponse> {
    const { id, params } = request;
    const { user } = context.identity;
    const { info } = this.#root.server;
    const { instructions } = this.#root;
    // The spec asks servers to identify themselves on every response.
    const result = (data: JsonObject): RpcResponse =>
      ({ jsonrpc: '2.0', id, result: { ...data, _meta: { ...this.#object(data._meta), [SERVER_INFO]: info } } });
    switch (request.method) {
      case 'server/discover':
        return result({
          resultType: 'complete',
          supportedVersions: [PROTOCOL_VERSION],
          capabilities: { tools: {} },
          ...(instructions !== undefined ? { instructions } : {}),
          ttlMs: 0, cacheScope: 'private',
        });
      case 'tools/list':
        if (params.cursor !== undefined) return this.error(id, -32602, 'Unknown cursor');
        return result(this.#list(this.tools));
      case 'tools/call': {
        const args = this.#object(params.arguments ?? {});
        if (typeof params.name !== 'string') return this.error(id, -32602, 'Tool name required');
        if (!args) return this.error(id, -32602, 'Tool arguments must be an object');
        if (params.name !== 'discover' && params.name !== 'invoke') return this.error(id, -32602, 'Unknown tool');
        try {
          return result(params.name === 'discover' ? await this.#discover(user, args) : await this.#invoke(context, args));
        } catch (error) {
          if (error instanceof ToolError) return result(this.#failure(error.message));
          return result(this.#failure('Capability unavailable or request could not be completed'));
        }
      }
      default:
        return this.error(id, -32601, 'Method not found');
    }
  }

  async #discover(user: string, args: JsonObject): Promise<JsonObject> {
    if (Object.keys(args).some(key => key !== 'parent' && key !== 'child')) return this.#failure('Invalid discovery arguments');
    const parent = args.parent === undefined ? [] : await this.#serverPath(user, args.parent);
    if (typeof parent === 'string') return this.#failure(parent);
    if (args.child === undefined) {
      const node = this.#walk(parent)?.node;
      if (!node) return this.#failure('Server no longer exists; discover again');
      const servers: JsonObject[] = [];
      for (const child of node.children) {
        const { info } = child.server;
        const { instructions } = child;
        servers.push({
          serverInfo: info,
          ...(instructions !== undefined ? { instructions } : {}),
          _meta: { [REFERENCE]: await this.#references.issue(user, { path: [...parent, info.name] }) },
        });
      }
      return this.#success({ servers });
    }
    const child = await this.#serverPath(user, args.child);
    if (typeof child === 'string') return this.#failure(child);
    if (child.length !== parent.length + 1 || parent.some((name, index) => child[index] !== name)) {
      return this.#failure('child is not a child server of parent');
    }
    const node = this.#walk(child)?.node;
    if (!node) return this.#failure('Server no longer exists; discover again');
    const tools: Tool[] = [];
    for (const local of node.server.tools) {
      const reference = await this.#references.issue(user, { path: child, tool: local.tool.name });
      tools.push({ ...local.tool, _meta: { ...local.tool._meta, [REFERENCE]: reference } });
    }
    return this.#success(this.#list(tools));
  }

  /** The path of a server reference, or why the reference is refused. */
  async #serverPath(user: string, reference: unknown): Promise<string[] | string> {
    const route = await this.#references.resolve(user, reference);
    if (!route) return 'Invalid or expired reference; discover again';
    if (route.tool !== undefined) return 'This reference is for a tool; pass it to invoke';
    return route.path;
  }

  async #invoke(context: Context, args: JsonObject): Promise<JsonObject> {
    if (Object.keys(args).some(key => key !== 'reference' && key !== 'arguments')) {
      return this.#failure('Invalid invocation arguments');
    }
    const toolArgs = this.#object(args.arguments);
    if (!toolArgs) return this.#failure('Tool arguments must be an object');
    const route = await this.#references.resolve(context.identity.user, args.reference);
    if (!route) return this.#failure('Invalid or expired reference; discover again');
    if (route.tool === undefined) return this.#failure('This reference is for a server; pass it to discover');
    const target = this.#walk(route.path);
    const local = target?.node.tool(route.tool);
    if (!target || !local) return this.#failure('Tool no longer exists; discover again');
    const value = await local.execute(toolArgs, target.context, context);
    return this.#success(target.node.result(local.tool, value));
  }

  /** Finds the node at a path, with the context its ancestors added on the way. */
  #walk(path: readonly string[]): { node: McpNode; context: JsonObject } | undefined {
    let node: McpNode | undefined = this.#root;
    let context: JsonObject = {};
    for (const name of path) {
      context = node.enrich(context);
      node = node.child(name);
      if (!node) return undefined;
    }
    return { node, context };
  }

  #object(value: unknown): JsonObject | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined;
  }

  #list(tools: readonly Tool[]): JsonObject {
    return { resultType: 'complete', tools, ttlMs: 0, cacheScope: 'private' };
  }

  #success(value: JsonObject): JsonObject {
    return { resultType: 'complete', content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value, isError: false };
  }

  #failure(message: string): JsonObject {
    return { resultType: 'complete', content: [{ type: 'text', text: message }], isError: true };
  }
}
