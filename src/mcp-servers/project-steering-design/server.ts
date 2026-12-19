import { readFile } from 'node:fs/promises';
import type { Implementation, JsonObject, LocalTool, McpServer } from '../../mcp-types.ts';

const DESIGN = new URL('./design.md', import.meta.url);

/** The design of Gunesis in the context of its tech stack research. */
export default class ProjectSteeringDesign implements McpServer {
  readonly parent = 'gunesis-project-steering-research';
  readonly info: Implementation = {
    name: 'gunesis-project-steering-design',
    title: 'Gunesis Project Steering Design',
    version: '0.1.0',
    description: 'The design of Gunesis in the context of its Godot and C++ research. Choose it for design '
      + 'decisions and design guidance that build on the findings of project research.',
  };
  readonly instructions = 'Read project_research on the parent server and project_design before proposing '
    + 'design decisions. Distinguish recorded decisions from proposals and ground recommendations in the research.';
  readonly tools: readonly LocalTool[] = [{
    tool: {
      name: 'project_design',
      title: 'Project design',
      description: 'Returns the recorded Gunesis design decisions in the context of project research, as Markdown.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async execute(): Promise<JsonObject> {
      return { markdown: await readFile(DESIGN, 'utf8') };
    },
  }];
}
