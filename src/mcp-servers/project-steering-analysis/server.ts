import type { CuratorTool } from '../../curator-tool.ts';
import { McpServerContract } from '../../mcp-server-contract.ts';
import type { ServerMetadata } from '../../mcp-types.ts';
import type { OverviewTool } from '../../overview-tool.ts';
import type { ProjectSteeringResearch } from '../project-steering-research/server.ts';

/** Analysis of Gunesis in the context of its parent, research. */
export class ProjectSteeringAnalysis extends McpServerContract {
  protected readonly metadata: ServerMetadata = {
    name: 'gunesis-project-steering-analysis',
    title: 'Gunesis Project Steering Analysis',
    version: '0.1.0',
    description: 'Project analysis in the context of {parent.title}. Choose it to interpret '
      + 'findings, assess requirements, constraints, feasibility, alternatives, trade-offs and risks before design.',
    instructions: 'Read overview in the context of the parent server, {parent.title}: {parent.description} '
      + 'Evaluate what that evidence means for Gunesis, distinguish conclusions from assumptions, identify '
      + 'unresolved questions and establish the implications for design without making design decisions.',
  };

  constructor(parent: ProjectSteeringResearch, overview: OverviewTool, curator: CuratorTool) {
    super(overview, curator, parent);
  }
}
