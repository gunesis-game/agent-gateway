type ParseResult =
  | { status: 'ok'; value: unknown }
  | { status: 'invalid' | 'too_large' };

export class JsonMessage {
  static maxBytes = 256 * 1024;

  /** Parses the state of a channel message as UTF-8 JSON, within a size bound. */
  static parse(state: string | Uint8Array): ParseResult {
    const bytes = typeof state === 'string' ? new TextEncoder().encode(state) : state;
    if (bytes.byteLength > JsonMessage.maxBytes) return { status: 'too_large' };
    try {
      return { status: 'ok', value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
    } catch {
      return { status: 'invalid' };
    }
  }
}
