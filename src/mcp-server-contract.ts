import type { CuratorTool } from './curator-tool.ts';
import type { OverviewTool } from './overview-tool.ts';
import type { Implementation, LocalTool, McpServer, ServerMetadata } from './mcp-types.ts';

// The parent metadata a server's text may refer to, as {parent.<field>}.
const PARENT_FIELDS = ['name', 'title', 'version', 'description', 'instructions'];
const PLACEHOLDER = /\{parent\.([A-Za-z]+)\}/g;

/**
 * All discoverable servers receive the standard overview and curator and may supply their own tools. A child
 * server's constructor also receives its parent server; a server without one sits directly below the gateway.
 *
 * A server's metadata text refers to its parent only through {parent.<field>} placeholders, which this contract
 * fills from the injected parent's published metadata. A parent's changed metadata therefore reaches its children.
 */
export abstract class McpServerContract implements McpServer {
  /** This server's metadata, whose text may contain {parent.<field>} placeholders. */
  protected abstract readonly metadata: ServerMetadata;
  readonly parent?: McpServerContract;
  readonly overview: OverviewTool;
  readonly #curator: CuratorTool;
  protected readonly additionalTools: readonly LocalTool[] = [];

  constructor(overview: OverviewTool, curator: CuratorTool, parent?: McpServerContract) {
    this.overview = overview;
    this.#curator = curator;
    this.parent = parent;
  }

  /** The published MCP `Implementation`, with parent placeholders filled. */
  get info(): Implementation {
    const { instructions: _instructions, name, title, version, description, ...rest } = this.metadata;
    return {
      ...rest,
      name: this.#fill(name),
      ...(title !== undefined ? { title: this.#fill(title) } : {}),
      version: this.#fill(version),
      description: this.#fill(description),
    };
  }

  /** The published MCP `instructions`, with parent placeholders filled. */
  get instructions(): string | undefined {
    const { instructions } = this.metadata;
    return instructions === undefined ? undefined : this.#fill(instructions);
  }

  get tools(): readonly LocalTool[] {
    return [this.overview, this.#curator, ...this.additionalTools];
  }

  #fill(text: string): string {
    return text.replace(PLACEHOLDER, (placeholder: string, field: string) => {
      const server = this.metadata.name;
      if (!PARENT_FIELDS.includes(field)) throw new Error(`MCP server ${server} uses an unknown ${placeholder}`);
      if (!this.parent) throw new Error(`MCP server ${server} has no parent for ${placeholder}`);
      const value = field === 'instructions' ? this.parent.instructions : this.parent.info[field as keyof Implementation];
      if (typeof value !== 'string') throw new Error(`MCP server ${server}: its parent has no ${field} for ${placeholder}`);
      return value;
    });
  }
}
