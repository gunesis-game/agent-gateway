import type { Context } from '../config/context.ts';
import { MarkdownSections } from './markdown-sections.ts';
import { MarkdownTool } from './markdown-tool.ts';
import type { JsonObject, Tool } from './mcp-types.ts';
import { ToolError } from './tool-error.ts';

const MAX_SUMMARY = 300;

/** Writes the short summary of one section, adding its heading when it is new. */
export class CurateOverviewTool extends MarkdownTool {
  readonly tool: Tool = {
    name: 'curate_overview',
    title: 'Curate overview',
    description: 'Write the short summary of one ## section in this server\'s shared overview. A heading that does not '
      + 'exist is added; the summary of one that does is replaced. Supply the heading text without ##, and say in '
      + 'the summary what the section is about, not its detail. Use curate_section for the detail.',
    inputSchema: {
      type: 'object',
      properties: {
        heading: { type: 'string', minLength: 1 },
        summary: { type: 'string', minLength: 1, maxLength: MAX_SUMMARY, description: 'One paragraph without line breaks.' },
      },
      required: ['heading', 'summary'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  };

  override async execute(args: JsonObject, _context: JsonObject, request: Context): Promise<JsonObject> {
    const strings = this.strings(args);
    const heading = this.title(strings.heading);
    const summary = strings.summary.trim();
    const { length } = [...summary];
    if (length > MAX_SUMMARY) throw new ToolError(`The summary has ${length} characters; the most is ${MAX_SUMMARY}.`);
    if (/[\r\n]/.test(summary) || new MarkdownSections(summary, 6).hasHeadings) {
      throw new ToolError('The summary must be one paragraph, without line breaks or headings.');
    }
    let created = false;
    let headings: string[] = [];
    await this.storage.update(request, source => {
      const sections = new MarkdownSections(source, 2);
      created = !sections.titles.includes(heading);
      headings = created ? [...sections.titles, heading] : sections.titles;
      return sections.write(heading, summary);
    });
    return { heading, created, headings };
  }
}
