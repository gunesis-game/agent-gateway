import { createHash } from 'node:crypto';

/** Identifies one state of a text, so that an edit based on an older state can be refused. */
export class SectionVersion {
  of(text: string): string {
    return createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('base64url').slice(0, 16);
  }
}
