import type { JsonObject, LocalTool, McpServer } from './mcp-types.ts';

const NAME = /^[A-Za-z0-9_.-]{1,128}$/;

export class McpNode {
  readonly server: McpServer;
  readonly children: readonly McpNode[];

  constructor(server: McpServer, children: readonly McpNode[] = []) {
    // A server's tools and its children's names share one discovery level.
    const names = new Set<string>();
    for (const name of [...server.tools.map(local => local.tool.name), ...children.map(child => child.server.name)]) {
      if (!NAME.test(name) || names.has(name)) throw new Error(`Invalid or duplicate name in ${server.name}: ${name}`);
      names.add(name);
    }
    for (const local of server.tools) {
      if (local.tool.inputSchema.type !== 'object') throw new Error(`Tool ${local.tool.name} needs an object inputSchema`);
    }
    this.server = server;
    this.children = children;
  }

  child(name: string): McpNode | undefined {
    return this.children.find(child => child.server.name === name);
  }

  tool(name: string): LocalTool | undefined {
    return this.server.tools.find(local => local.tool.name === name);
  }

  enrich(context: JsonObject): JsonObject {
    return { ...context, ...this.server.enrich?.(context) };
  }
}
