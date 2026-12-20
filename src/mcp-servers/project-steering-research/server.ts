import { McpServerContract } from '../../mcp-server-contract.ts';
import { MarkdownTool } from '../../markdown-tool.ts';
import type { Implementation, LocalTool } from '../../mcp-types.ts';

/** Research into the tech stack Gunesis builds its games with: the latest Godot and C++. */
export default class ProjectSteeringResearch extends McpServerContract {
  readonly parent = 'gunesis-project-steering';
  readonly info: Implementation = {
    name: 'gunesis-project-steering-research',
    title: 'Gunesis Project Steering Research',
    version: '0.1.0',
    description: 'Research into the latest Godot engine and C++ tech stack Gunesis builds its games with. '
      + 'Choose it to establish facts about features, versions, tooling and interoperability before project analysis.',
  };
  readonly instructions = 'Read overview first, then project_research to establish the available evidence.';
  protected readonly additionalTools: readonly LocalTool[] = [new MarkdownTool({
    name: 'project_research',
    title: 'Project research',
    description: 'Returns recorded findings about the latest Godot and C++ features, versions, tooling and interoperability as Markdown.',
  }, new URL('./research.md', import.meta.url))];
}
