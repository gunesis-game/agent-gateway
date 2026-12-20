import { CuratorTool } from './curator-tool.ts';
import { OverviewDocument } from './overview-document.ts';
import { OverviewTool } from './overview-tool.ts';
import type { Implementation, LocalTool, McpServer } from './mcp-types.ts';

/** All discoverable servers inherit the standard overview and curator and may supply their own tools. */
export abstract class McpServerContract implements McpServer {
  abstract readonly info: Implementation;
  readonly #standard: readonly LocalTool[];
  protected readonly additionalTools: readonly LocalTool[] = [];

  constructor(serverFile: URL, folder: string) {
    const document = new OverviewDocument(serverFile, folder);
    this.#standard = [new OverviewTool(document), new CuratorTool(document)];
  }

  get tools(): readonly LocalTool[] {
    return [...this.#standard, ...this.additionalTools];
  }
}
