import type { JsonObject, LocalTool, McpServer, Tool } from './mcp-types.ts';

const NAME = /^[A-Za-z0-9_.-]{1,128}$/;
const IMPACT_GUIDANCE = 'If information within this server\'s context is added, changed, corrected or invalidated, '
  + 'discover its child MCP servers and assess the potential downstream impact.';

export class McpNode {
  readonly server: McpServer;
  readonly children: readonly McpNode[];
  readonly #instructions?: string;

  constructor(server: McpServer, children: readonly McpNode[] = []) {
    const { name, version, description } = server.info;
    if (!version || !description?.trim()) throw new Error(`Server ${name} needs a version and a description`);
    this.#unique(name, 'tool', server.tools.map(local => local.tool.name));
    this.#unique(name, 'child server', children.map(child => child.server.info.name));
    for (const local of server.tools) {
      if (local.tool.inputSchema.type !== 'object') throw new Error(`Tool ${local.tool.name} needs an object inputSchema`);
    }
    this.server = server;
    this.children = children;
    // Read once here, so instructions that cannot be published stop the gateway from starting.
    this.#instructions = server.instructions;
  }

  /** Adds downstream impact guidance without disclosing child identities. */
  get instructions(): string | undefined {
    const instructions = this.#instructions;
    if (this.children.length === 0) return instructions;
    return instructions ? `${instructions}\n\n${IMPACT_GUIDANCE}` : IMPACT_GUIDANCE;
  }

  /** Repeats the downstream impact guidance on the result of a tool declared to make changes. */
  result(tool: Tool, value: JsonObject): JsonObject {
    const { readOnlyHint } = (tool.annotations ?? {}) as { readOnlyHint?: boolean };
    return this.children.length > 0 && readOnlyHint === false ? { ...value, guidance: IMPACT_GUIDANCE } : value;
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

  #unique(server: string, kind: string, names: string[]): void {
    const seen = new Set<string>();
    for (const name of names) {
      if (!NAME.test(name) || seen.has(name)) throw new Error(`Invalid or duplicate ${kind} name in ${server}: ${name}`);
      seen.add(name);
    }
  }
}
