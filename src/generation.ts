// Generations of a selection (IPC-01): an answer is applied only to the selection it was asked for.

export class Generations {
  private readonly current = new Map<string, number>();
  private counter = 0;

  /** Advance the generation of `key`, for a change of run, item or filter. */
  next(key: string): number {
    const value = ++this.counter;
    this.current.set(key, value);
    return value;
  }

  isCurrent(key: string, generation: number): boolean {
    return this.current.get(key) === generation;
  }

  /** Invalidate even requests that have not returned a first page yet. */
  clear(prefix = ''): void {
    for (const key of this.current.keys()) {
      if (key.startsWith(prefix)) {
        this.current.delete(key);
      }
    }
  }
}
