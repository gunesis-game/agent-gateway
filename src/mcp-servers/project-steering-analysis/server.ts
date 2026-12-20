import { McpServerContract } from '../../mcp-server-contract.ts';
import { MarkdownTool } from '../../markdown-tool.ts';
import type { Implementation, LocalTool } from '../../mcp-types.ts';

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
  readonly instructions = 'Read overview first, then use the parent research context and project_analysis.';
  protected readonly additionalTools: readonly LocalTool[] = [new MarkdownTool({
    name: 'project_analysis',
    title: 'Project analysis',
    description: 'Returns recorded assessments of Gunesis requirements, constraints, feasibility, alternatives, trade-offs and risks as Markdown.',
  }, new URL('./analysis.md', import.meta.url))];
}
