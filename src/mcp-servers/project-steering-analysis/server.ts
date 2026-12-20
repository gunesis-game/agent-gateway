import { McpServerContract } from '../../mcp-server-contract.ts';
import type { Implementation } from '../../mcp-types.ts';

/** Analysis of Gunesis in the context of its tech stack research. */
export default class ProjectSteeringAnalysis extends McpServerContract {
  readonly parent = 'gunesis-project-steering-research';
  readonly info: Implementation = {
    name: 'gunesis-project-steering-analysis',
    title: 'Gunesis Project Steering Analysis',
    version: '0.1.0',
    description: 'Project analysis in the context of Gunesis tech stack research. Choose it to interpret '
      + 'findings, assess requirements, constraints, feasibility, alternatives, trade-offs and risks before design.',
  };
  readonly instructions = 'Read overview in the context of the parent research. Evaluate what '
    + 'the evidence means for Gunesis, distinguish conclusions from assumptions, identify unresolved questions '
    + 'and establish the implications for design without making design decisions.';
}
