import { McpServerContract } from '../../mcp-server-contract.ts';
import type { Implementation } from '../../mcp-types.ts';

/** The design of Gunesis in the context of its project analysis. */
export default class ProjectSteeringDesign extends McpServerContract {
  readonly parent = 'gunesis-project-steering-analysis';
  readonly info: Implementation = {
    name: 'gunesis-project-steering-design',
    title: 'Gunesis Project Steering Design',
    version: '0.1.0',
    description: 'Project design in the context of Gunesis project analysis. Choose it to turn assessed '
      + 'requirements, constraints and trade-offs into architecture and design decisions.',
  };
  readonly instructions = 'Read overview in the context of the parent analysis. Ground design '
    + 'proposals in the analysis findings, explain how choices address the assessed constraints and trade-offs, '
    + 'and distinguish proposals from recorded decisions. Flag unresolved analysis that prevents a sound decision.';
}
