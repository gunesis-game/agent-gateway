import type { CuratorTool } from '../../curator-tool.ts';
import { McpServerContract } from '../../mcp-server-contract.ts';
import type { Implementation } from '../../mcp-types.ts';
import type { OverviewTool } from '../../overview-tool.ts';
import type { ProjectSteeringResearch } from '../project-steering-research/server.ts';

/** Analysis of Gunesis in the context of its parent, research. */
export class ProjectSteeringAnalysis extends McpServerContract {
  readonly info: Implementation;
  readonly instructions: string;

  constructor(parent: ProjectSteeringResearch, overview: OverviewTool, curator: CuratorTool) {
    super(overview, curator, parent);
    this.info = {
      name: 'gunesis-project-steering-analysis',
      title: 'Gunesis Project Steering Analysis',
      version: '0.1.0',
      description: `Project analysis in the context of ${parent.label}. Choose it to interpret `
        + 'findings, assess requirements, constraints, feasibility, alternatives, trade-offs and risks before design.',
    };
    this.instructions = `Read overview in the context of the parent server, ${parent.label}. Evaluate what `
      + 'the evidence means for Gunesis, distinguish conclusions from assumptions, identify unresolved questions '
      + 'and establish the implications for design without making design decisions.';
  }
}
