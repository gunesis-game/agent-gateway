import { randomUUID } from 'node:crypto';
import type { CapabilityReference } from './capability-reference.ts';
import type { ChildConnection, JsonObject, LocalTool, Route, RpcResponse, Tool } from './mcp-types.ts';

const PROTOCOL = 'io.modelcontextprotocol/protocolVersion';
const CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities';
const REFERENCE = 'gunesis-game/agent-gateway/reference';
const PRIVATE_CONTEXT = 'gunesis-game/agent-gateway/context';
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;
const REF_SCHEMA = { type: 'string', maxLength: 16384 };

export class McpNode {
  static readonly protocolVersion = '2026-07-28';
  readonly #name: string;
  readonly #references: CapabilityReference;
  readonly #localTools: ReadonlyMap<string, LocalTool>;
  readonly #enrich: (context: JsonObject) => JsonObject;

  constructor(
    name: string,
    references: CapabilityReference,
    localTools: readonly LocalTool[] = [],
    enrich: (context: JsonObject) => JsonObject = () => ({}),
  ) {
    this.#name = name;
    this.#references = references;
    this.#enrich = enrich;
    const tools = new Map<string, LocalTool>();
    for (const local of localTools) {
      if (!TOOL_NAME.test(local.tool.name) ||
          ['discover', 'invoke'].includes(local.tool.name) ||
          tools.has(local.tool.name)) throw new Error('Invalid or duplicate tool name');
      tools.set(local.tool.name, local);
    }
    this.#localTools = tools;
  }

  async handle(
    input: unknown,
    user: string,
    child?: ChildConnection,
    trustedContext: JsonObject = {},
  ): Promise<RpcResponse> {
    const request = this.#object(input);
    const id = request?.id;
    const validId = typeof id === 'string' || (typeof id === 'number' && Number.isSafeInteger(id));
    // Null is used only for an invalid JSON-RPC request whose id cannot be determined.
    const responseId = validId ? id as string | number : null;
    const error = (code: number, message: string, data?: JsonObject): RpcResponse =>
      ({ jsonrpc: '2.0', id: responseId, error: { code, message, ...(data ? { data } : {}) } });
    if (!request || request.jsonrpc !== '2.0' || !validId || typeof request.method !== 'string') {
      return error(-32600, 'Invalid Request');
    }
    const params = this.#object(request.params);
    const meta = this.#object(params?._meta);
    if (!params || !meta || typeof meta[PROTOCOL] !== 'string' ||
        !this.#object(meta[CAPABILITIES])) return error(-32602, 'Missing MCP request metadata');
    if (meta[PROTOCOL] !== McpNode.protocolVersion) {
      return error(-32022, 'Unsupported protocol version', {
        supported: [McpNode.protocolVersion], requested: meta[PROTOCOL],
      });
    }
    const result = (data: JsonObject): RpcResponse =>
      ({ jsonrpc: '2.0', id: responseId, result: data });
    switch (request.method) {
      case 'server/discover':
        return result({
          resultType: 'complete',
          supportedVersions: [McpNode.protocolVersion],
          capabilities: { tools: {} },
          _meta: { 'io.modelcontextprotocol/serverInfo': { name: this.#name, version: '0.1.0' } },
          ttlMs: 0, cacheScope: 'private',
        });
      case 'tools/list':
        if (params.cursor !== undefined) return error(-32602, 'Unknown cursor');
        return result(this.#list(this.#tools()));
      case 'tools/call': {
        if (typeof params.name !== 'string') return error(-32602, 'Tool name required');
        const args = this.#object(params.arguments ?? {});
        if (!args) return error(-32602, 'Tool arguments must be an object');
        if (!['discover', 'invoke'].includes(params.name) && !this.#localTools.has(params.name)) {
          return error(-32602, 'Unknown tool');
        }
        try {
          if (params.name === 'discover') {
            if (Object.keys(args).some(key => key !== 'reference')) return result(this.#failure('Invalid discovery arguments'));
            return result(await this.#discover(user, child, args.reference, trustedContext));
          }
          if (params.name === 'invoke') {
            if (Object.keys(args).some(key => !['reference', 'arguments'].includes(key))) return result(this.#failure('Invalid invocation arguments'));
            const toolArgs = this.#object(args.arguments);
            if (!toolArgs) return result(this.#failure('Tool arguments must be an object'));
            const route = await this.#references.resolve(user, args.reference);
            if (!route || route.tool === 'discover') return result(this.#failure('Invalid or expired tool reference; discover again'));
            return result(await this.#invoke(child, route, toolArgs, trustedContext));
          }
          const local = this.#localTools.get(params.name)!;
          return result(this.#success(await local.execute(args, trustedContext)));
        } catch {
          return result(this.#failure('Capability unavailable or request could not be completed'));
        }
      }
      default:
        return error(-32601, 'Method not found');
    }
  }

  #tools(): Tool[] {
    return [{
      name: 'discover',
      description: 'Discover immediate child MCP tools. For a discovered discover tool, pass its _meta["gunesis-game/agent-gateway/reference"] as reference. Results contain a standard MCP ListToolsResult.',
      inputSchema: {
        type: 'object', properties: { reference: REF_SCHEMA }, additionalProperties: false,
      },
    }, {
      name: 'invoke',
      description: 'Invoke a discovered business tool using its _meta["gunesis-game/agent-gateway/reference"] and arguments matching its inputSchema.',
      inputSchema: {
        type: 'object',
        properties: { reference: REF_SCHEMA, arguments: { type: 'object' } },
        required: ['reference', 'arguments'], additionalProperties: false,
      },
    }, ...[...this.#localTools.values()].map(local => local.tool)];
  }

  async #discover(user: string, child: ChildConnection | undefined, reference: unknown,
    context: JsonObject): Promise<JsonObject> {
    if (reference === undefined && !child) return this.#success(this.#list([]));
    let tools: Tool[];
    if (reference === undefined) {
      tools = await this.#childTools(child, context);
    } else {
      const route = await this.#references.resolve(user, reference);
      if (!route || route.tool !== 'discover') return this.#failure('Invalid or expired discovery reference; discover again');
      const args = route.childReference ? { reference: route.childReference } : {};
      const response = await this.#send(child, 'tools/call', { name: 'discover', arguments: args }, context);
      if (response.isError === true) return this.#failure('Child discovery unavailable; discover again or retry later');
      const list = this.#object(response.structuredContent);
      if (!list || list.nextCursor !== undefined) return this.#failure('Invalid child discovery result');
      tools = this.#parseTools(list.tools);
    }
    const descriptors: Tool[] = [];
    for (const tool of tools) {
      if (tool.name === 'invoke') continue; // routing plumbing remains a static tool
      const childReference = tool._meta?.[REFERENCE];
      if (childReference !== undefined && typeof childReference !== 'string') {
        return this.#failure('Invalid child capability reference');
      }
      const ref = await this.#references.issue(user, { tool: tool.name, childReference });
      descriptors.push({
        name: tool.name,
        ...(typeof tool.title === 'string' ? { title: tool.title } : {}),
        ...(typeof tool.description === 'string' ? { description: tool.description } : {}),
        inputSchema: tool.inputSchema,
        ...(this.#object(tool.outputSchema) ? { outputSchema: tool.outputSchema } : {}),
        ...(this.#object(tool.annotations) ? { annotations: tool.annotations } : {}),
        _meta: { [REFERENCE]: ref },
      });
    }
    return this.#success(this.#list(descriptors));
  }

  async #childTools(child: ChildConnection | undefined, context: JsonObject): Promise<Tool[]> {
    const tools: Tool[] = [];
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const result = await this.#send(child, 'tools/list', cursor === undefined ? {} : { cursor }, context);
      for (const tool of this.#parseTools(result.tools)) {
        if (tools.some(existing => existing.name === tool.name)) throw new Error('Duplicate child tool');
        tools.push(tool);
      }
      if (tools.length > 256) throw new Error('Child tool list exceeds limit');
      if (result.nextCursor === undefined) break;
      if (typeof result.nextCursor !== 'string' || cursors.has(result.nextCursor) ||
          cursors.size >= 16) throw new Error('Invalid or excessive pagination');
      cursor = result.nextCursor;
      cursors.add(cursor);
    } while (true);
    return tools;
  }

  async #invoke(child: ChildConnection | undefined, route: Route, args: JsonObject,
    context: JsonObject): Promise<JsonObject> {
    // An upstream node may only address its immediate child. If the child's
    // reference points deeper, the child's own invoke handles that hop.
    const response = await this.#send(child, 'tools/call', {
      name: route.childReference ? 'invoke' : route.tool,
      arguments: route.childReference ? { reference: route.childReference, arguments: args } : args,
    }, context);
    if (response.isError === true) return this.#failure('Downstream capability unavailable or execution failed');
    if (response.resultType !== 'complete' ||
        (!Array.isArray(response.content) && response.structuredContent === undefined)) {
      return this.#failure('Invalid downstream tool result');
    }
    // Only the call result is exposed, never upstream/downstream request metadata.
    return {
      resultType: 'complete',
      ...(Array.isArray(response.content) ? { content: response.content } : {}),
      ...(response.structuredContent !== undefined ? { structuredContent: response.structuredContent } : {}),
      isError: false,
    };
  }

  async #send(child: ChildConnection | undefined, method: string, params: JsonObject,
    context: JsonObject): Promise<JsonObject> {
    if (!child) throw new Error('Child unavailable');
    const id = randomUUID();
    const response = await child({
      jsonrpc: '2.0', id, method,
      params: {
        ...params,
        _meta: {
          [PROTOCOL]: McpNode.protocolVersion,
          [CAPABILITIES]: {},
          [PRIVATE_CONTEXT]: { ...context, ...this.#enrich(context) },
        },
      },
    });
    if (!response || response.jsonrpc !== '2.0' || response.id !== id ||
        response.error || !this.#object(response.result) ||
        response.result!.resultType !== 'complete') throw new Error('Child unavailable or malformed response');
    return response.result!;
  }

  #parseTools(value: unknown): Tool[] {
    if (!Array.isArray(value) || value.length > 256) throw new Error('Invalid child tools');
    const names = new Set<string>();
    return value.map(value => {
      const tool = this.#object(value);
      const schema = this.#object(tool?.inputSchema);
      if (!tool || typeof tool.name !== 'string' || !TOOL_NAME.test(tool.name) ||
          !schema || schema.type !== 'object' || names.has(tool.name)) throw new Error('Invalid child tool');
      names.add(tool.name);
      return tool as Tool;
    });
  }

  #object(value: unknown): JsonObject | undefined {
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
