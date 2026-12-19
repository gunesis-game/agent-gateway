import type { JsonObject, LocalTool, McpServer } from './mcp-types.ts';

const NAME = /^[A-Za-z0-9_.-]{1,128}$/;

export class McpNode {
  readonly server: McpServer;
  readonly children: readonly McpNode[];

  constructor(server: McpServer, children: readonly McpNode[] = []) {
    const { name, version, description } = server.info;
    if (!version || !description?.trim()) throw new Error(`Server ${name} needs a version and a description`);
    McpNode.#unique(name, 'tool', server.tools.map(local => local.tool.name));
    McpNode.#unique(name, 'child server', children.map(child => child.server.info.name));
    for (const local of server.tools) {
      if (local.tool.inputSchema.type !== 'object') throw new Error(`Tool ${local.tool.name} needs an object inputSchema`);
    }
    this.server = server;
    this.children = children;
  }

  child(name: string): McpNode | undefined {
    return this.children.find(child => child.server.info.name === name);
  }

  tool(name: string): LocalTool | undefined {
    return this.server.tools.find(local => local.tool.name === name);
  }

  enrich(context: JsonObject): JsonObject {
    return { ...context, ...this.server.enrich?.(context) };
  }

  static #unique(server: string, kind: string, names: string[]): void {
    const seen = new Set<string>();
    for (const name of names) {
      if (!NAME.test(name) || seen.has(name)) throw new Error(`Invalid or duplicate ${kind} name in ${server}: ${name}`);
      seen.add(name);
    }
  }
}
