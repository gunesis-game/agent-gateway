import type { Context } from '../config/context.ts';
import { MarkdownSections } from './markdown-sections.ts';
import type { MarkdownStorage } from './markdown-storage.ts';
import type { JsonObject, LocalTool, Tool } from './mcp-types.ts';
import { ToolError } from './tool-error.ts';

const MAX_TITLE = 100;

/** A tool over one server's recorded knowledge, whose overview names the sections that exist. */
export abstract class MarkdownTool implements LocalTool {
  abstract readonly tool: Tool;
  protected readonly storage: MarkdownStorage;

  constructor(overview: MarkdownStorage) {
    this.storage = overview;
  }

  abstract execute(args: JsonObject, context: JsonObject, request: Context): Promise<JsonObject>;

  /** Checks the arguments against the names in the tool's own inputSchema, all of them non-empty strings. */
  protected strings(args: JsonObject): Record<string, string> {
    const { properties, required = [] } = this.tool.inputSchema as { properties: JsonObject; required?: string[] };
    const names = Object.keys(properties);
    if (Object.keys(args).some(name => !names.includes(name)) || required.some(name => !Object.hasOwn(args, name))
      || Object.values(args).some(value => typeof value !== 'string' || !value.trim())) {
      throw new ToolError(names.length === 0 ? `${this.tool.name} takes no arguments.`
        : `${this.tool.name} takes only non-empty strings: ${names.map(name => required.includes(name) ? name : `${name} (optional)`).join(', ')}.`);
    }
    return args as Record<string, string>;
  }

  /** The text of a heading, checked so that it stays one heading when written. */
  protected title(text: string): string {
    const title = text.trim();
    if (title.length > MAX_TITLE || /[\r\n]/.test(title) || /^#+(?:\s|$)/.test(title)) {
      throw new ToolError(`A heading must be one line of at most ${MAX_TITLE} characters, without ##.`);
    }
    return title;
  }

  /** The summary of a section that must exist, from the latest overview, so that one just added elsewhere is found. */
  protected async summary(request: Context, heading: string): Promise<string> {
    const sections = new MarkdownSections(await this.storage.latest(request), 2);
    const summary = sections.read(heading);
    if (summary !== undefined) return summary;
    const { titles } = sections;
    throw new ToolError(`The overview has no section "${heading}". `
      + (titles.length ? `Its sections are: ${titles.join('; ')}.` : 'It has no sections yet.'));
  }
}
