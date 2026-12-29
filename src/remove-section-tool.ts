import type { Context } from '../config/context.ts';
import { MarkdownSections } from './markdown-sections.ts';
import type { MarkdownStorage } from './markdown-storage.ts';
import { MarkdownTool } from './markdown-tool.ts';
import type { JsonObject, Tool } from './mcp-types.ts';
import type { SectionVersion } from './section-version.ts';
import { ToolError } from './tool-error.ts';

/** Removes one subheading of a section, or the section with its summary and all its detail. */
export class RemoveSectionTool extends MarkdownTool {
  readonly #detail: MarkdownStorage;
  readonly #version: SectionVersion;
  readonly tool: Tool = {
    name: 'remove_section',
    title: 'Remove section',
    description: 'Permanently remove one ### subheading of a ## section in this server\'s shared overview, or, without '
      + 'subheading, the whole section: its heading, its summary and all its detail. Needs the version from '
      + 'read_section of what is removed. Supply heading and subheading text without # characters.',
    inputSchema: {
      type: 'object',
      properties: {
        heading: { type: 'string', minLength: 1 },
        subheading: { type: 'string', minLength: 1, description: 'Omit it to remove the whole section.' },
        version: { type: 'string', minLength: 1, description: 'The version of the subheading, or of the section when subheading is omitted.' },
      },
      required: ['heading', 'version'],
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
    const strings = this.strings(args);
    const { version } = strings;
    const heading = this.title(strings.heading);
    const summary = await this.summary(request, heading);
    if (strings.subheading !== undefined) {
      const subheading = this.title(strings.subheading);
      await this.#detail.update(request, source => {
        const detail = new MarkdownSections(source, 2);
        const section = new MarkdownSections(detail.read(heading) ?? '', 3);
        const current = section.read(subheading);
        if (current === undefined) throw new ToolError(`"${subheading}" does not exist in this section.`);
        this.#version.require(subheading, version, current);
        const body = section.remove(subheading);
        return body ? detail.write(heading, body) : detail.remove(heading);
      });
      return { heading, subheading, removed: true };
    }
    // The detail goes first: if the overview then fails, the section is still listed and can be removed again.
    await this.#detail.update(request, source => {
      const detail = new MarkdownSections(source, 2);
      const current = detail.read(heading);
      this.#version.require(heading, version, summary, current ?? '');
      return current === undefined ? source : detail.remove(heading);
    });
    await this.storage.update(request, source => new MarkdownSections(source, 2).remove(heading));
    return { heading, removed: true };
  }
}
