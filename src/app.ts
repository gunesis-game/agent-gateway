import type { GatewayMarkdown } from './gateway-markdown.ts';
import type { StopContext } from '../config/stop-context.ts';
import type { Context } from '../config/context.ts';
import type { HubChannel } from '../config/hub-channel.ts';
import type { GatewayData } from './gateway-data.ts';
import type { GatewayMessages } from './gateway-messages.ts';
import { CapabilityReference } from './capability-reference.ts';
import { JsonMessage } from './json-message.ts';
import { McpGateway } from './mcp-gateway.ts';
import { McpServerTree } from './mcp-server-tree.ts';
import { ReferenceKey } from './reference-key.ts';

// Each folder in src/mcp-servers/ is one MCP server; its own parent setting places it in the tree.
const createServers = await McpServerTree.load(new URL('./mcp-servers/', import.meta.url));
const ROOT = {
  info: {
    name: 'agent-gateway',
    title: 'Agent gateway',
    version: '0.2.0',
    description: 'One entry point to a tree of MCP servers.',
  },
  instructions: 'Tools are grouped by MCP server. Call discover with no arguments to list the servers below '
    + 'the gateway, each with a description of what it is for, and choose the one that fits the task. Call '
    + 'discover with parent set to a server\'s reference to list its own child servers, or with parent and '
    + 'child set to list the child\'s tools. Call invoke with a tool\'s reference and its arguments.',
  tools: [],
};

/** MCP over the 'agent-gateway' hub channel: each message is one JSON-RPC request, and the answer its response. */
export class App implements HubChannel<'agent-gateway'> {
  readonly #gateway: McpGateway;
  readonly #messages: GatewayMessages;
  readonly #servers: ReturnType<typeof createServers>;
  readonly #active = new Set<Promise<Response>>();
  #startup?: Promise<void>;

  constructor(data: GatewayData, messages: GatewayMessages, files: GatewayMarkdown) {
    this.#messages = messages;
    const key = new ReferenceKey(data.path);
    this.#servers = createServers(data.path, files);
    const tree = McpServerTree.build(ROOT, this.#servers);
    this.#gateway = new McpGateway(tree, new CapabilityReference(() => key.get()));
  }

  async handle(context: Context): Promise<Response> {
    const response = this.#respond(context);
    this.#active.add(response);
    try {
      return await response;
    } finally {
      this.#active.delete(response);
    }
  }

  async beforeStop(context: StopContext): Promise<void> {
    await Promise.allSettled(this.#active);
    await Promise.all(this.#servers.map(async server => {
      try {
        await server.overview.clearCache();
      } catch {
        context.logger.warn.enqueue(new Error('Could not clear overview cache for ' + server.info.name));
      }
    }));
  }

  async #respond(context: Context): Promise<Response> {
    const state = await this.#messages.consume(context);
    // The channel is the only way in: the app's own address serves nothing.
    if (state === undefined) return new Response(null, { status: 404 });
    const message = JsonMessage.parse(state);
    if (message.status === 'too_large') return Response.json(McpGateway.error(null, -32600, 'Message too large'));
    if (message.status !== 'ok') return Response.json(McpGateway.error(null, -32700, 'Parse error'));
    const parsed = McpGateway.parse(message.value);
    if ('response' in parsed) return Response.json(parsed.response);
    // UserFiles requires a live request context, unavailable in the constructor.
    this.#startup ??= this.#restore(context);
    await this.#startup;
    return Response.json(await this.#gateway.handle(parsed.request, context));
  }

  // A storage failure on one node must not disable discovery or unrelated nodes.
  async #restore(context: Context): Promise<void> {
    // MarkdownTool logs failures at the operation that failed.
    await Promise.allSettled(this.#servers.map(server => server.overview.read(context)));
  }
}
