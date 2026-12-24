import type { CuratorTool } from './curator-tool.ts';
import type { OverviewTool } from './overview-tool.ts';
import type { Implementation, LocalTool, McpServer } from './mcp-types.ts';

/**
 * All discoverable servers receive the standard overview and curator and may supply their own tools. A child
 * server's constructor also receives its parent server; a server without one sits directly below the gateway.
 */
export abstract class McpServerContract implements McpServer {
  abstract readonly info: Implementation;
  readonly parent?: McpServerContract;
  readonly overview: OverviewTool;
  readonly #curator: CuratorTool;
  protected readonly additionalTools: readonly LocalTool[] = [];

  constructor(overview: OverviewTool, curator: CuratorTool, parent?: McpServerContract) {
    this.overview = overview;
    this.#curator = curator;
    this.parent = parent;
  }

  /** How metadata names this server: its title, or its name without one. */
  get label(): string {
    return this.info.title ?? this.info.name;
  }

  get tools(): readonly LocalTool[] {
    return [this.overview, this.#curator, ...this.additionalTools];
  }
}
