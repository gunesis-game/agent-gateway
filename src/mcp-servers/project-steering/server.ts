import { McpServerContract } from '../../mcp-server-contract.ts';
import { MarkdownTool } from '../../markdown-tool.ts';
import type { Implementation, LocalTool } from '../../mcp-types.ts';

/** The Gunesis project's documentation, for people and for steering AI agents, and its activities. */
export default class ProjectSteering extends McpServerContract {
  readonly info: Implementation = {
    name: 'gunesis-project-steering',
    title: 'Gunesis Project Steering',
    version: '0.1.0',
    description: 'Steers the Gunesis project: its documentation, both human-readable documents and the steering '
      + 'documents that guide AI agents, and the management of all project activities. Choose it for work on '
      + 'project documentation, agent guidance, or planning and tracking project work.',
  };
  readonly instructions = 'Read overview first, then project_overview before other work on the project.';
  protected readonly additionalTools: readonly LocalTool[] = [new MarkdownTool({
    name: 'project_overview',
    title: 'Project overview',
    description: 'Returns what Gunesis is and the project\'s current direction, as Markdown.',
  }, new URL('./project-overview.md', import.meta.url))];
}
