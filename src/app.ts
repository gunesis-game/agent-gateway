import type { Context } from '../config/context.ts';
import type { HubChannel } from '../config/hub-channel.ts';
import type { GatewayData } from './gateway-data.ts';
import type { GatewayMessages } from './gateway-messages.ts';
import { CapabilityReference } from './capability-reference.ts';
import { JsonMessage } from './json-message.ts';
import { McpGateway } from './mcp-gateway.ts';
import { McpNode } from './mcp-node.ts';
import { ProjectSteering } from './mcp-servers/project-steering/project-steering.ts';
import { ReferenceKey } from './reference-key.ts';

/** MCP over the 'agent-gateway' hub channel: each message is one JSON-RPC request, and the answer its response. */
export class App implements HubChannel<'agent-gateway'> {
  readonly #gateway: McpGateway;
  readonly #messages: GatewayMessages;

  constructor(data: GatewayData, messages: GatewayMessages) {
    this.#messages = messages;
    const key = new ReferenceKey(data.path);
    // Each MCP server lives in src/mcp-servers/<name>/ and is placed in the tree here.
    const tree = new McpNode({
      info: {
        name: 'agent-gateway',
        title: 'Agent gateway',
        version: '0.1.0',
        description: 'One entry point to a tree of MCP servers.',
      },
      instructions: 'Tools are grouped by MCP server. Call discover with no arguments to list the servers below '
        + 'the gateway, each with a description of what it is for, and choose the one that fits the task. Call '
        + 'discover with parent set to a server\'s reference to list its own child servers, or with parent and '
        + 'child set to list the child\'s tools. Call invoke with a tool\'s reference and its arguments.',
      tools: [],
    }, [new McpNode(new ProjectSteering())]);
    this.#gateway = new McpGateway(tree, new CapabilityReference(() => key.get()));
  }

  async handle(context: Context): Promise<Response> {
    const state = await this.#messages.consume(context);
    // The channel is the only way in: the app's own address serves nothing.
    if (state === undefined) return new Response(null, { status: 404 });
    const message = JsonMessage.parse(state);
    if (message.status === 'too_large') return Response.json(McpGateway.error(null, -32600, 'Message too large'));
    if (message.status !== 'ok') return Response.json(McpGateway.error(null, -32700, 'Parse error'));
    const parsed = McpGateway.parse(message.value);
    if ('response' in parsed) return Response.json(parsed.response);
    return Response.json(await this.#gateway.handle(parsed.request, context.identity.user));
  }
}
