import type { CuratorTool } from '../../curator-tool.ts';
import { McpServerContract } from '../../mcp-server-contract.ts';
import type { ServerMetadata } from '../../mcp-types.ts';
import type { OverviewTool } from '../../overview-tool.ts';
import type { ProjectSteering } from '../project-steering/server.ts';

/** Research into the tech stack Gunesis builds its games with, below project steering. */
export class ProjectSteeringResearch extends McpServerContract {
  protected readonly metadata: ServerMetadata = {
    name: 'gunesis-project-steering-research',
    title: 'Gunesis Project Steering Research',
    version: '0.1.0',
    description: 'Research, in the context of {parent.title}, of the tech stack that Gunesis builds its games with. '
      + 'Choose it to establish facts about features, versions, tooling and interoperability before project analysis.',
    instructions: 'Read overview in the context of the parent server, {parent.title}: {parent.description} '
      + 'Establish the available evidence. Identify the sources and versions of recorded findings where '
      + 'available, cite findings when relying on them, and distinguish verified facts from unverified claims. '
      + 'Flag gaps and potentially outdated information.',
  };

  constructor(parent: ProjectSteering, overview: OverviewTool, curator: CuratorTool) {
    super(overview, curator, parent);
  }
}
