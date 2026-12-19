type ReadResult =
  | { status: 'ok'; value: unknown }
  | { status: 'invalid' | 'too_large' };

export class JsonBody {
  static async read(body: ReadableStream<Uint8Array> | null): Promise<ReadResult> {
    if (!body) return { status: 'invalid' };
    const reader = body.getReader();
    try {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let text = '', total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 256 * 1024) {
          await reader.cancel();
          return { status: 'too_large' };
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
      return { status: 'ok', value: JSON.parse(text) };
    } catch {
      return { status: 'invalid' };
    } finally {
      reader.releaseLock();
    }
  }
}
