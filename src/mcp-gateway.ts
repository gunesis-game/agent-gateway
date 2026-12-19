import { CapabilityReference } from './capability-reference.ts';
import type { McpNode } from './mcp-node.ts';
import type { JsonObject, McpRequest, RequestId, RpcResponse, Tool } from './mcp-types.ts';

const PROTOCOL = 'io.modelcontextprotocol/protocolVersion';
const CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities';
const REFERENCE = 'gunesis-game/agent-gateway/reference';
const REFERENCE_SCHEMA = { type: 'string', maxLength: CapabilityReference.maxLength };
const STATIC_TOOLS: Tool[] = [{
  name: 'discover',
  description: 'Discover MCP tools and servers. Without a reference, lists the top level. To open a discovered server, pass its _meta["gunesis-game/agent-gateway/reference"] as reference. Results contain a standard MCP ListToolsResult.',
  inputSchema: { type: 'object', properties: { reference: REFERENCE_SCHEMA }, additionalProperties: false },
}, {
  name: 'invoke',
  description: 'Invoke a discovered tool using its _meta["gunesis-game/agent-gateway/reference"] and arguments matching its inputSchema.',
  inputSchema: {
    type: 'object',
    properties: { reference: REFERENCE_SCHEMA, arguments: { type: 'object' } },
    required: ['reference', 'arguments'], additionalProperties: false,
  },
}];

type Parsed = { request: McpRequest } | { response: RpcResponse };

export class McpGateway {
  static readonly protocolVersion = '2026-07-28';
  readonly #root: McpNode;
  readonly #references: CapabilityReference;

  constructor(root: McpNode, references: CapabilityReference) {
    this.#root = root;
    this.#references = references;
  }

  /** Validates the JSON-RPC envelope and MCP request metadata. */
  static parse(input: unknown): Parsed {
    const request = McpGateway.#object(input);
    const id = request?.id;
    const validId = typeof id === 'string' || Number.isSafeInteger(id);
    // Null is used only for an invalid request whose id cannot be determined.
    const fail = (code: number, message: string, data?: JsonObject): Parsed =>
      ({ response: McpGateway.error(validId ? id as RequestId : null, code, message, data) });
    if (!request || request.jsonrpc !== '2.0' || !validId || typeof request.method !== 'string') {
      return fail(-32600, 'Invalid Request');
    }
    const params = McpGateway.#object(request.params);
    const meta = McpGateway.#object(params?._meta);
    if (!params || !meta || typeof meta[PROTOCOL] !== 'string' || !McpGateway.#object(meta[CAPABILITIES])) {
      return fail(-32602, 'Missing MCP request metadata');
    }
    if (meta[PROTOCOL] !== McpGateway.protocolVersion) {
      return fail(-32022, 'Unsupported protocol version', {
        supported: [McpGateway.protocolVersion], requested: meta[PROTOCOL],
      });
    }
    return { request: { id: id as RequestId, method: request.method, params } };
  }

  static error(id: RequestId | null, code: number, message: string, data?: JsonObject): RpcResponse {
    return { jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } };
  }

  async handle(request: McpRequest, user: string): Promise<RpcResponse> {
    const { id, params } = request;
    const result = (data: JsonObject): RpcResponse => ({ jsonrpc: '2.0', id, result: data });
    switch (request.method) {
      case 'server/discover':
        return result({
          resultType: 'complete',
          supportedVersions: [McpGateway.protocolVersion],
          capabilities: { tools: {} },
          _meta: { 'io.modelcontextprotocol/serverInfo': { name: this.#root.server.name, version: '0.1.0' } },
          ttlMs: 0, cacheScope: 'private',
        });
      case 'tools/list':
        if (params.cursor !== undefined) return McpGateway.error(id, -32602, 'Unknown cursor');
        return result(this.#list(STATIC_TOOLS));
      case 'tools/call': {
        const args = McpGateway.#object(params.arguments ?? {});
        if (typeof params.name !== 'string') return McpGateway.error(id, -32602, 'Tool name required');
        if (!args) return McpGateway.error(id, -32602, 'Tool arguments must be an object');
        if (params.name !== 'discover' && params.name !== 'invoke') return McpGateway.error(id, -32602, 'Unknown tool');
        try {
          return result(params.name === 'discover' ? await this.#discover(user, args) : await this.#invoke(user, args));
        } catch {
          return result(this.#failure('Capability unavailable or request could not be completed'));
        }
      }
      default:
        return McpGateway.error(id, -32601, 'Method not found');
    }
  }

  async #discover(user: string, args: JsonObject): Promise<JsonObject> {
    if (Object.keys(args).some(key => key !== 'reference')) return this.#failure('Invalid discovery arguments');
    let path: string[] = [];
    if (args.reference !== undefined) {
      const route = await this.#references.resolve(user, args.reference);
      if (!route) return this.#failure('Invalid or expired reference; discover again');
      if (route.tool !== undefined) return this.#failure('This reference is for a tool; pass it to invoke');
      path = route.path;
    }
    const node = this.#walk(path)?.node;
    if (!node) return this.#failure('Server no longer exists; discover again');
    const descriptors: Tool[] = [];
    for (const local of node.server.tools) {
      const reference = await this.#references.issue(user, { path, tool: local.tool.name });
      descriptors.push({ ...local.tool, _meta: { ...local.tool._meta, [REFERENCE]: reference } });
    }
    for (const child of node.children) {
      const { name, title, description } = child.server;
      const reference = await this.#references.issue(user, { path: [...path, name] });
      descriptors.push({
        name,
        ...(title !== undefined ? { title } : {}),
        description: `MCP server; pass this reference to discover to list its tools. ${description}`,
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        _meta: { [REFERENCE]: reference },
      });
    }
    return this.#success(this.#list(descriptors));
  }

  async #invoke(user: string, args: JsonObject): Promise<JsonObject> {
    if (Object.keys(args).some(key => key !== 'reference' && key !== 'arguments')) {
      return this.#failure('Invalid invocation arguments');
    }
    const toolArgs = McpGateway.#object(args.arguments);
    if (!toolArgs) return this.#failure('Tool arguments must be an object');
    const route = await this.#references.resolve(user, args.reference);
    if (!route) return this.#failure('Invalid or expired reference; discover again');
    if (route.tool === undefined) return this.#failure('This reference is for a server; pass it to discover');
    const target = this.#walk(route.path);
    const local = target?.node.tool(route.tool);
    if (!target || !local) return this.#failure('Tool no longer exists; discover again');
    return this.#success(await local.execute(toolArgs, target.context));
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

  static #object(value: unknown): JsonObject | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined;
  }

  #list(tools: Tool[]): JsonObject {
    return { resultType: 'complete', tools, ttlMs: 0, cacheScope: 'private' };
  }

  #success(value: JsonObject): JsonObject {
    return { resultType: 'complete', content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value, isError: false };
  }

  #failure(message: string): JsonObject {
    return { resultType: 'complete', content: [{ type: 'text', text: message }], isError: true };
  }
}
