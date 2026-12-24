import { McpNode } from './mcp-node.ts';
import type { McpServer } from './mcp-types.ts';

/** Builds the gateway tree from the parent each server received through its constructor. */
export class McpServerTree {
  /** Places every server below its `parent`, or below `root` when it has none. */
  build(root: McpServer, servers: readonly McpServer[]): McpNode {
    if (servers.includes(root)) throw new Error('The gateway root cannot also be one of its servers');
    const placed = new Set<McpServer>();
    const node = (server: McpServer): McpNode => {
      placed.add(server);
      const below = servers.filter(child => (child.parent ?? root) === server)
        .toSorted((a, b) => a.info.name.localeCompare(b.info.name));
      return new McpNode(server, below.map(node));
    };
    const tree = node(root);
    // A server whose parent is not wired into the tree is never reached from the root.
    const unplaced = servers.filter(server => !placed.has(server)).map(server => server.info.name);
    if (unplaced.length > 0) throw new Error(`MCP servers whose parent is not in the tree: ${unplaced.join(', ')}`);
    return tree;
  }
}
