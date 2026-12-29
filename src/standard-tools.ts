import type { CurateOverviewTool } from './curate-overview-tool.ts';
import type { CurateSectionTool } from './curate-section-tool.ts';
import type { OverviewTool } from './overview-tool.ts';
import type { ReadSectionTool } from './read-section-tool.ts';
import type { RemoveSectionTool } from './remove-section-tool.ts';

/** The tools that every discoverable server receives, over its own overview and detail. */
export type StandardTools = {
  overview: OverviewTool;
  readSection: ReadSectionTool;
  curateOverview: CurateOverviewTool;
  curateSection: CurateSectionTool;
  removeSection: RemoveSectionTool;
};
