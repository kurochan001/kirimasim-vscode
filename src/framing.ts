// Splitting standard output into lines, with a limit on the bytes of one frame (IPC-01).

export type FrameEvent = { kind: 'line'; text: string } | { kind: 'overflow'; bytes: number };

/**
 * Collects chunks and yields complete lines. A line longer than `maxFrameBytes` (without
 * its newline) is an overflow: the connection cannot tell which request it answered.
 */
export class LineDecoder {
  private chunks: Buffer[] = [];
  private size = 0;
  private failed = false;

  constructor(private readonly maxFrameBytes: number) {}

  push(chunk: Buffer): FrameEvent[] {
    if (this.failed) {
      return [];
    }
    const events: FrameEvent[] = [];
    let start = 0;
    for (;;) {
      const newline = chunk.indexOf(0x0a, start);
      if (newline < 0) {
        const rest = chunk.subarray(start);
        this.size += rest.length;
        if (this.size > this.maxFrameBytes) {
          this.failed = true;
          events.push({ kind: 'overflow', bytes: this.size });
          return events;
        }
        if (rest.length) {
          this.chunks.push(rest);
        }
        return events;
      }
      const piece = chunk.subarray(start, newline);
      const length = this.size + piece.length;
      if (length > this.maxFrameBytes) {
        this.failed = true;
        events.push({ kind: 'overflow', bytes: length });
        return events;
      }
      const line = this.chunks.length ? Buffer.concat([...this.chunks, piece]) : piece;
      this.chunks = [];
      this.size = 0;
      events.push({ kind: 'line', text: line.toString('utf8') });
      start = newline + 1;
    }
  }

  /** Bytes left without a newline when the stream ended: a broken frame, never a response. */
  get pending(): number {
    return this.size;
  }
}
