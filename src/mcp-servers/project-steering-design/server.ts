import type { CuratorTool } from '../../curator-tool.ts';
import { McpServerContract } from '../../mcp-server-contract.ts';
import type { Implementation } from '../../mcp-types.ts';
import type { OverviewTool } from '../../overview-tool.ts';
import type { ProjectSteeringAnalysis } from '../project-steering-analysis/server.ts';

/** The design of Gunesis in the context of its parent, analysis. */
export class ProjectSteeringDesign extends McpServerContract {
  readonly info: Implementation;
  readonly instructions: string;

  constructor(parent: ProjectSteeringAnalysis, overview: OverviewTool, curator: CuratorTool) {
    super(overview, curator, parent);
    this.info = {
      name: 'gunesis-project-steering-design',
      title: 'Gunesis Project Steering Design',
      version: '0.1.0',
      description: `Project design in the context of ${parent.label}. Choose it to turn assessed `
        + 'requirements, constraints and trade-offs into architecture and design decisions.',
    };
    this.instructions = `Read overview in the context of the parent server, ${parent.label}. Ground design `
      + 'proposals in its findings, explain how choices address the assessed constraints and trade-offs, '
      + 'and distinguish proposals from recorded decisions. Flag unresolved findings that prevent a sound decision.';
  }
}
