// Aligned plain-text tables for the read-only details documents.

export function str(value: unknown): string {
  if (value === null || value === undefined) {
    return '-';
  }
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value);
}

/**
 * One entry of a details document. A line break inside a value from a file continues with a bar,
 * so that the text after it is never read as an entry of its own.
 */
export function entry(text: string): string {
  return text.replace(/\r\n|[\r\n\u2028\u2029]/g, '\n  | ');
}

function pad(text: string, width: number, right: boolean): string {
  const fill = ' '.repeat(Math.max(0, width - [...text].length));
  return right ? fill + text : text + fill;
}

/** Columns are aligned to the right, except those whose headings are named in `left`. */
export function table(header: string[], body: string[][], left = ''): string[] {
  const words = left.split(' ');
  const widths = header.map((h, i) => Math.max([...h].length, ...body.map((r) => [...r[i]].length)));
  const line = (cells: string[]) => cells.map((c, i) => pad(c, widths[i], !words.includes(header[i]))).join(' | ').trimEnd();
  return [line(header), widths.map((w) => '-'.repeat(w)).join('-+-'), ...body.map(line)];
}
