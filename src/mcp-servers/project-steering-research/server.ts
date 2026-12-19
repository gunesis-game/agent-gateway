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
    description: 'Research into the tech stack Gunesis builds its games with: the latest Godot engine and C++, '
      + 'their features, versions, tooling and how they work together. Choose it before recommending or '
      + 'writing game code, engine features, libraries or build tooling, to build on what was already found.',
  };
  readonly instructions = 'Read project_research before recommending Godot or C++ features, versions, libraries '
    + 'or tooling. Prefer what it records over general knowledge, which may describe older versions; cite the '
    + 'finding a recommendation rests on, and say so when a question has not been researched yet.';
  readonly tools: readonly LocalTool[] = [{
    tool: {
      name: 'project_research',
      title: 'Project research',
      description: 'Returns the research recorded on the Gunesis tech stack, the latest Godot and C++, as Markdown.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async execute(): Promise<JsonObject> {
      return { markdown: await readFile(RESEARCH, 'utf8') };
    },
  }];
}
