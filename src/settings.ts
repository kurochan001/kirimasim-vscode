// Numbers from settings.json. VS Code warns about a value outside the declared range but still returns it.

/** The value inside the range. Anything that is not a finite number gives the default. */
export function boundedNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback;
}

export function boundedInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return Math.floor(boundedNumber(value, fallback, minimum, maximum));
}
