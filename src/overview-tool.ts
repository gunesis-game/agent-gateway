import { MarkdownTool } from './markdown-tool.ts';

/** The overview contract shared by every discoverable MCP server. */
export class OverviewTool extends MarkdownTool {
  constructor(serverFile: URL) {
    super({
      name: 'overview',
      title: 'Server overview',
      description: 'Returns this MCP server\'s purpose, scope and guidance as Markdown.',
    }, new URL('./overview.md', serverFile));
  }
}
