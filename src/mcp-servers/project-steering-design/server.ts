import { readFile } from 'node:fs/promises';
import type { Implementation, JsonObject, LocalTool, McpServer } from '../../mcp-types.ts';

const DESIGN = new URL('./design.md', import.meta.url);

/** The design of Gunesis in the context of its project analysis. */
export default class ProjectSteeringDesign implements McpServer {
  readonly parent = 'gunesis-project-steering-analysis';
  readonly info: Implementation = {
    name: 'gunesis-project-steering-design',
    title: 'Gunesis Project Steering Design',
    version: '0.1.0',
    description: 'Project design in the context of Gunesis project analysis. Choose it to turn assessed '
      + 'requirements, constraints and trade-offs into architecture and design decisions.',
  };
  readonly instructions = 'Read project_analysis on the parent server, then project_design. Ground design '
    + 'proposals in the analysis findings, explain how choices address the assessed constraints and trade-offs, '
    + 'and distinguish proposals from recorded decisions. Flag unresolved analysis that prevents a sound decision.';
  readonly tools: readonly LocalTool[] = [{
    tool: {
      name: 'project_design',
      title: 'Project design',
      description: 'Returns recorded Gunesis architecture and design decisions as Markdown.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async execute(): Promise<JsonObject> {
      return { markdown: await readFile(DESIGN, 'utf8') };
    },
  }];
}
