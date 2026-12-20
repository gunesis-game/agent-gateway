import type { GatewayMarkdown } from './gateway-markdown.ts';
import { readFile, readdir } from 'node:fs/promises';
import { McpServerContract } from './mcp-server-contract.ts';
import { McpNode } from './mcp-node.ts';
import type { McpServer } from './mcp-types.ts';

/**
 * Builds the gateway tree from the server folders. Each folder in the directory holds `server.ts`, whose only
 * export is a default class that extends `McpServerContract`; its `parent` places it in the tree.
 */
export class McpServerTree {
  /** Loads one server constructor from each folder in `directory`, in folder-name order. */
  static async load(directory: URL): Promise<(dataPath: string, files: GatewayMarkdown) => (McpServerContract & McpServer)[]> {
    const folders = (await readdir(directory, { withFileTypes: true }))
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort();
    const factories: ((path: string, files: GatewayMarkdown) => McpServerContract)[] = [];
    for (const folder of folders) {
      const file = new URL(`${encodeURIComponent(folder)}/server.ts`, directory);
      let module: Record<string, unknown>;
      try {
        module = await import(file.href);
      } catch (cause) {
        throw new Error(`MCP server folder ${folder} needs a loadable server.ts`, { cause });
      }
      const Server = module.default;
      if (Object.keys(module).join() !== 'default' || typeof Server !== 'function') {
        throw new Error(`${folder}/server.ts must export only a default class that extends McpServerContract`);
      }
      if (!(Server.prototype instanceof McpServerContract)) {
        throw new Error(`${folder}/server.ts must extend McpServerContract`);
      }
      try {
        if (!(await readFile(new URL('./overview.md', file), 'utf8')).trim()) throw new Error('Empty overview');
      } catch (cause) {
        throw new Error(`MCP server folder ${folder} needs a non-empty overview.md`, { cause });
      }
      const Constructor = Server as new (file: URL, path: string, files: GatewayMarkdown) => McpServerContract;
      factories.push((path, files) => new Constructor(file, path, files));
    }
    return (path, files) => factories.map(create => create(path, files));
  }

  /** Places every server below its `parent`, or below `root` when it names none. */
  static build(root: McpServer, servers: readonly McpServer[]): McpNode {
    const names = new Set<string>();
    for (const server of servers) {
      const { name } = server.info;
      if (name === root.info.name || names.has(name)) throw new Error(`Duplicate MCP server name: ${name}`);
      names.add(name);
    }
    const children = new Map<string, McpServer[]>();
    for (const server of servers) {
      const parent = server.parent ?? root.info.name;
      if (server.parent !== undefined && !names.has(parent)) {
        throw new Error(`MCP server ${server.info.name} names an unknown parent: ${parent}`);
      }
      children.set(parent, [...children.get(parent) ?? [], server]);
    }
    const placed = new Set<string>();
    const node = (server: McpServer): McpNode => {
      placed.add(server.info.name);
      const below = (children.get(server.info.name) ?? [])
        .toSorted((a, b) => a.info.name.localeCompare(b.info.name));
      return new McpNode(server, below.map(node));
    };
    const tree = node(root);
    // A server not reached from the root is in a parent cycle.
    const cycle = [...names].filter(name => !placed.has(name));
    if (cycle.length > 0) throw new Error(`MCP servers in a parent cycle: ${cycle.join(', ')}`);
    return tree;
  }
}
