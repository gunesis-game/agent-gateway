import { McpServerContract } from '../../mcp-server-contract.ts';
import type { ServerMetadata } from '../../mcp-types.ts';
import type { StandardTools } from '../../standard-tools.ts';
import type { ProjectSteering } from '../project-steering/server.ts';

/** Research into the tech stack Gunesis builds its games with, below project steering. */
export class ProjectSteeringResearch extends McpServerContract {
  protected readonly metadata: ServerMetadata = {
    name: 'gunesis-project-steering-research',
    title: 'Gunesis Project Steering Research',
    version: '0.1.0',
    description: 'Research, in the context of {parent.title}, of the tech stack that Gunesis builds its games with. '
      + 'Choose it to establish facts about features, versions, tooling and interoperability.',
    instructions: 'Read overview in the context of the parent server, {parent.title}: {parent.description} '
      + 'Establish the available evidence. Identify the sources and versions of recorded findings where '
      + 'available, cite findings when relying on them, and distinguish verified facts from unverified claims. '
      + 'Flag gaps and potentially outdated information.',
  };

  constructor(parent: ProjectSteering, standard: StandardTools) {
    super(standard, parent);
  }
}
