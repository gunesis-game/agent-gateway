import { MarkdownTool } from './markdown-tool.ts';

/** The overview contract shared by every discoverable MCP server. */
export class OverviewTool extends MarkdownTool {
  readonly tool = OverviewTool.readOnly({
    name: 'overview',
    title: 'Server overview',
    description: "Returns the recorded knowledge within this MCP server's context as Markdown.",
  });
}
