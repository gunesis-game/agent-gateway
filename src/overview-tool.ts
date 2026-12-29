import type { Context } from '../config/context.ts';
import { MarkdownTool } from './markdown-tool.ts';
import type { JsonObject, Tool } from './mcp-types.ts';

/** The summary of everything recorded on a server. */
export class OverviewTool extends MarkdownTool {
  readonly tool: Tool = {
    name: 'overview',
    title: 'Server overview',
    description: 'Returns the sections recorded within this MCP server\'s context as Markdown: each ## heading with a '
      + 'short summary. Use read_section for the detail of a section that matters to the task.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  };

  override async execute(args: JsonObject, _context: JsonObject, request: Context): Promise<JsonObject> {
    this.strings(args);
    return { markdown: await this.read(request) || 'Nothing has been recorded yet.' };
  }

  read(request: Context): Promise<string> {
    return this.storage.read(request);
  }

  clearCache(): Promise<void> {
    return this.storage.clearCache();
  }
}
