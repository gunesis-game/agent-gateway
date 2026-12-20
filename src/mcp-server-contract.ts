import { OverviewTool } from './overview-tool.ts';
import type { Implementation, LocalTool, McpServer } from './mcp-types.ts';

/** All discoverable servers inherit the standard overview and may supply their own tools. */
export abstract class McpServerContract implements McpServer {
  abstract readonly info: Implementation;
  readonly #overview: OverviewTool;
  protected readonly additionalTools: readonly LocalTool[] = [];

  constructor(serverFile: URL) {
    this.#overview = new OverviewTool(serverFile);
  }

  get tools(): readonly LocalTool[] {
    return [this.#overview, ...this.additionalTools];
  }
}
