import type { CuratorTool } from '../../curator-tool.ts';
import { McpServerContract } from '../../mcp-server-contract.ts';
import type { ServerMetadata } from '../../mcp-types.ts';
import type { OverviewTool } from '../../overview-tool.ts';

/** The Gunesis project's documentation, for people and for steering AI agents, and its activities. */
export class ProjectSteering extends McpServerContract {
  protected readonly metadata: ServerMetadata = {
    name: 'gunesis-project-steering',
    title: 'Gunesis Project Steering',
    version: '0.1.0',
    description: 'Steers the Gunesis project: its documentation, both human-readable documents and the steering '
      + 'documents that guide AI agents, and the management of all project activities. Choose it for work on '
      + 'project documentation, agent guidance, or planning and tracking project work.',
    instructions: 'Read overview first to learn what Gunesis is and its current direction, '
      + 'before other work on the project. Distinguish recorded direction from proposed changes.',
  };

  // No parent: it sits directly below the gateway.
  constructor(overview: OverviewTool, curator: CuratorTool) {
    super(overview, curator);
  }
}
