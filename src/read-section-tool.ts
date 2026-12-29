import type { Context } from '../config/context.ts';
import { MarkdownSections } from './markdown-sections.ts';
import type { MarkdownStorage } from './markdown-storage.ts';
import { MarkdownTool } from './markdown-tool.ts';
import type { JsonObject, Tool } from './mcp-types.ts';
import type { SectionVersion } from './section-version.ts';

/** Reads the detail of one section. */
export class ReadSectionTool extends MarkdownTool {
  readonly #detail: MarkdownStorage;
  readonly #version: SectionVersion;
  readonly tool: Tool = {
    name: 'read_section',
    title: 'Read section',
    description: 'Returns the detail of one ## section of this server\'s overview as Markdown, which is empty when none '
      + 'is recorded, and the version of each ### subheading in it. Supply the heading text without ##.',
    inputSchema: {
      type: 'object',
      properties: { heading: { type: 'string', minLength: 1 } },
      required: ['heading'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  };

  constructor(overview: MarkdownStorage, detail: MarkdownStorage, version: SectionVersion) {
    super(overview);
    this.#detail = detail;
    this.#version = version;
  }

  override async execute(args: JsonObject, _context: JsonObject, request: Context): Promise<JsonObject> {
    const heading = this.title(this.strings(args).heading);
    await this.requireSection(request, heading);
    const markdown = new MarkdownSections(await this.#detail.latest(request), 2).read(heading) ?? '';
    const section = new MarkdownSections(markdown, 3);
    const subheadings = section.titles.map(subheading => ({ subheading, version: this.#version.of(section.read(subheading)!) }));
    return { heading, markdown, subheadings };
  }
}
