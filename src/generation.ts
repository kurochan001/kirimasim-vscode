// Generations of a selection (IPC-01): an answer is applied only to the selection it was asked for.

export class Generations {
  private readonly current = new Map<string, number>();

  /** Advance the generation of `key`, for a change of run, item or filter. */
  next(key: string): number {
    const value = (this.current.get(key) ?? 0) + 1;
    this.current.set(key, value);
    return value;
  }

  peek(key: string): number {
    return this.current.get(key) ?? 0;
  }

  isCurrent(key: string, generation: number): boolean {
    return this.current.get(key) === generation;
  }
}
