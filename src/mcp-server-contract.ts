import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CuratorTool } from './curator-tool.ts';
import { OverviewTool } from './overview-tool.ts';
import type { Implementation, LocalTool, McpServer } from './mcp-types.ts';

/** All discoverable servers inherit the standard overview and curator and may supply their own tools. */
export abstract class McpServerContract implements McpServer {
  abstract readonly info: Implementation;
  readonly #standard: readonly LocalTool[];
  protected readonly additionalTools: readonly LocalTool[] = [];

  constructor(serverFile: URL, folder: string) {
    const source = new URL('./overview.md', serverFile);
    const name = basename(fileURLToPath(new URL('.', serverFile)));
    const saved = join(folder, 'overview-' + Buffer.from(name).toString('hex') + '.md');
    this.#standard = [new OverviewTool(source, saved), new CuratorTool(source, saved)];
  }

  get tools(): readonly LocalTool[] {
    return [...this.#standard, ...this.additionalTools];
  }
}
