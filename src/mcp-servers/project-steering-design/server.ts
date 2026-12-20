import { McpServerContract } from '../../mcp-server-contract.ts';
import { MarkdownTool } from '../../markdown-tool.ts';
import type { Implementation, LocalTool } from '../../mcp-types.ts';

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
  readonly instructions = 'Read overview first, then use the parent analysis context and project_design.';
  protected readonly additionalTools: readonly LocalTool[] = [new MarkdownTool({
    name: 'project_design',
    title: 'Project design',
    description: 'Returns recorded Gunesis architecture and design decisions as Markdown.',
  }, new URL('./design.md', import.meta.url))];
}
