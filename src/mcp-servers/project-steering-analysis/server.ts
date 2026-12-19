import { readFile } from 'node:fs/promises';
import type { Implementation, JsonObject, LocalTool, McpServer } from '../../mcp-types.ts';

const ANALYSIS = new URL('./analysis.md', import.meta.url);

/** Analysis of Gunesis in the context of its tech stack research. */
export default class ProjectSteeringAnalysis implements McpServer {
  readonly parent = 'gunesis-project-steering-research';
  readonly info: Implementation = {
    name: 'gunesis-project-steering-analysis',
    title: 'Gunesis Project Steering Analysis',
    version: '0.1.0',
    description: 'Project analysis in the context of Gunesis tech stack research. Choose it to interpret '
      + 'findings, assess requirements, constraints, feasibility, alternatives, trade-offs and risks before design.',
  };
  readonly instructions = 'Read project_research on the parent server, then project_analysis. Evaluate what '
    + 'the evidence means for Gunesis, distinguish conclusions from assumptions, identify unresolved questions '
    + 'and establish the implications for design without making design decisions.';
  readonly tools: readonly LocalTool[] = [{
    tool: {
      name: 'project_analysis',
      title: 'Project analysis',
      description: 'Returns recorded assessments of Gunesis requirements, constraints, feasibility, alternatives, trade-offs and risks as Markdown.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async execute(): Promise<JsonObject> {
      return { markdown: await readFile(ANALYSIS, 'utf8') };
    },
  }];
}
