import { readFile } from 'node:fs/promises';
import type { Implementation, JsonObject, LocalTool, McpServer } from '../../mcp-types.ts';

const RESEARCH = new URL('./research.md', import.meta.url);

/** Research into the tech stack Gunesis builds its games with: the latest Godot and C++. */
export default class ProjectSteeringResearch implements McpServer {
  readonly parent = 'gunesis-project-steering';
  readonly info: Implementation = {
    name: 'gunesis-project-steering-research',
    title: 'Gunesis Project Steering Research',
    version: '0.1.0',
    description: 'Research into the latest Godot engine and C++ tech stack Gunesis builds its games with. '
      + 'Choose it to establish facts about features, versions, tooling and interoperability before project analysis.',
  };
  readonly instructions = 'Read project_research to establish the available evidence. Identify the sources and '
    + 'versions of recorded findings where available, cite findings when relying on them, and distinguish verified '
    + 'facts from unverified claims. Flag gaps and potentially outdated information.';
  readonly tools: readonly LocalTool[] = [{
    tool: {
      name: 'project_research',
      title: 'Project research',
      description: 'Returns recorded findings about the latest Godot and C++ features, versions, tooling and interoperability as Markdown.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async execute(): Promise<JsonObject> {
      return { markdown: await readFile(RESEARCH, 'utf8') };
    },
  }];
}
