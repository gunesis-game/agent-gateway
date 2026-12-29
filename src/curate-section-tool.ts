import type { Context } from '../config/context.ts';
import { MarkdownSections } from './markdown-sections.ts';
import type { MarkdownStorage } from './markdown-storage.ts';
import { MarkdownTool } from './markdown-tool.ts';
import type { JsonObject, Tool } from './mcp-types.ts';
import type { SectionVersion } from './section-version.ts';
import { ToolError } from './tool-error.ts';

// A section is read as a whole, so its size is what a reader's context must hold.
const MAX_SECTION = 40 * 1024;

/** Writes the detail below one subheading of a section, adding the subheading when it is new. */
export class CurateSectionTool extends MarkdownTool {
  readonly #detail: MarkdownStorage;
  readonly #version: SectionVersion;
  readonly tool: Tool = {
    name: 'curate_section',
    title: 'Curate section',
    description: 'Write the detail below one ### subheading of a ## section in this server\'s shared overview. A '
      + 'subheading that does not exist is added; the text of one that does is replaced, which needs its version '
      + 'from read_section. Supply heading and subheading text without # characters. The section must already be in '
      + 'the overview; curate_overview adds it.',
    inputSchema: {
      type: 'object',
      properties: {
        heading: { type: 'string', minLength: 1 },
        subheading: { type: 'string', minLength: 1 },
        markdown: { type: 'string', minLength: 1, description: 'The whole text below the subheading. Use #### or deeper for headings in it.' },
        version: { type: 'string', minLength: 1, description: 'The version of the text to replace. Omit it to add a subheading.' },
      },
      required: ['heading', 'subheading', 'markdown'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  };

  constructor(overview: MarkdownStorage, detail: MarkdownStorage, version: SectionVersion) {
    super(overview);
    this.#detail = detail;
    this.#version = version;
  }

  override async execute(args: JsonObject, _context: JsonObject, request: Context): Promise<JsonObject> {
    const { markdown, version, ...titles } = this.strings(args);
    const heading = this.title(titles.heading);
    const subheading = this.title(titles.subheading);
    if (new MarkdownSections(markdown, 3).hasHeadings) throw new ToolError('Use #### or deeper for headings in the text.');
    await this.requireSection(request, heading);
    let created = false;
    let written = '';
    await this.#detail.update(request, source => {
      const detail = new MarkdownSections(source, 2);
      const section = new MarkdownSections(detail.read(heading) ?? '', 3);
      const current = section.read(subheading);
      this.#check(subheading, current, version);
      const body = section.write(subheading, markdown);
      const size = Buffer.byteLength(body);
      if (size > MAX_SECTION) {
        throw new ToolError(`The section would be ${size} bytes; the most is ${MAX_SECTION}. Shorten it or move detail to another section.`);
      }
      const result = detail.write(heading, body);
      created = current === undefined;
      written = new MarkdownSections(new MarkdownSections(result, 2).read(heading)!, 3).read(subheading)!;
      return result;
    });
    return { heading, subheading, created, version: this.#version.of(written) };
  }

  #check(subheading: string, current: string | undefined, version: string | undefined): void {
    if (current === undefined) {
      if (version !== undefined) throw new ToolError(`"${subheading}" does not exist in this section. Omit version to add it.`);
    } else if (version === undefined) {
      throw new ToolError(`"${subheading}" already exists. Read it with read_section and supply its version to replace it.`);
    } else if (version !== this.#version.of(current)) {
      throw new ToolError(`"${subheading}" has changed since that version. Read it again with read_section before replacing it.`);
    }
  }
}
