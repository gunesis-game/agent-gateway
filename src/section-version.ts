import { createHash } from 'node:crypto';
import { ToolError } from './tool-error.ts';

/** Identifies one state of some text, so that an edit based on an older state can be refused. */
export class SectionVersion {
  of(...texts: string[]): string {
    return createHash('sha256').update(JSON.stringify(texts.map(text => text.replace(/\r\n?/g, '\n'))))
      .digest('base64url').slice(0, 16);
  }

  require(title: string, version: string, ...texts: string[]): void {
    if (version !== this.of(...texts)) {
      throw new ToolError(`"${title}" has changed since that version. Read it again with read_section before changing it.`);
    }
  }
}
