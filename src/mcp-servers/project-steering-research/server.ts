import { McpServerContract } from '../../mcp-server-contract.ts';
import type { Implementation } from '../../mcp-types.ts';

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
  readonly instructions = 'Read overview to establish the available evidence. Identify the sources and '
    + 'versions of recorded findings where available, cite findings when relying on them, and distinguish verified '
    + 'facts from unverified claims. Flag gaps and potentially outdated information.';
}
