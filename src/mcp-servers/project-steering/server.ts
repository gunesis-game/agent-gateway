import { readFile } from 'node:fs/promises';
import type { Implementation, JsonObject, LocalTool, McpServer } from '../../mcp-types.ts';

const OVERVIEW = new URL('./overview.md', import.meta.url);

/** The Gunesis project's documentation, for people and for steering AI agents, and its activities. */
export default class ProjectSteering implements McpServer {
  readonly info: Implementation = {
    name: 'gunesis-project-steering',
    title: 'Gunesis Project Steering',
    version: '0.1.0',
    description: 'Steers the Gunesis project: its documentation, both human-readable documents and the steering '
      + 'documents that guide AI agents, and the management of all project activities. Choose it for work on '
      + 'project documentation, agent guidance, or planning and tracking project work.',
  };
  readonly instructions = 'Call project_overview first, to learn what Gunesis is and its current direction, '
    + 'before other work on the project.';
  readonly tools: readonly LocalTool[] = [{
    tool: {
      name: 'project_overview',
      title: 'Project overview',
      description: 'Returns what Gunesis is and the project\'s current direction, as Markdown.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async execute(): Promise<JsonObject> {
      return { markdown: await readFile(OVERVIEW, 'utf8') };
    },
  }];
}
