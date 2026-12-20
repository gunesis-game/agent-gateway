import type { GatewayMarkdown } from './gateway-markdown.ts';
import { MarkdownTool } from './markdown-tool.ts';
import { CuratorTool } from './curator-tool.ts';
import { OverviewTool } from './overview-tool.ts';
import type { Implementation, LocalTool, McpServer } from './mcp-types.ts';

/** All discoverable servers inherit the standard overview and curator and may supply their own tools. */
export abstract class McpServerContract implements McpServer {
  abstract readonly info: Implementation;
  readonly overview: OverviewTool;
  readonly #curator: CuratorTool;
  protected readonly additionalTools: readonly LocalTool[] = [];

  constructor(serverFile: URL, folder: string, files: GatewayMarkdown) {
    const source = new URL('./overview.md', serverFile);
    const storage = MarkdownTool.storage(source, folder, files);
    this.overview = new OverviewTool(source, storage);
    this.#curator = new CuratorTool(source, storage);
  }

  get tools(): readonly LocalTool[] {
    return [this.overview, this.#curator, ...this.additionalTools];
  }
}
