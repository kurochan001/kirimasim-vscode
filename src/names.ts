// Hierarchical names. Dots and brackets inside an escaped identifier (\name followed by
// white space) are not separators (IO-05).

export function splitHierarchy(name: string): string[] {
  const parts: string[] = [];
  let current = '';
  let escaped = false;
  for (const ch of name) {
    if (escaped) {
      current += ch;
      if (ch === ' ' || ch === '\t') {
        escaped = false;
      }
    } else if (ch === '\\' && current === '') {
      escaped = true;
      current = ch;
    } else if (ch === '.') {
      parts.push(current.trimEnd());
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current.trimEnd());
  return parts;
}

export function leaf(name: string): string {
  const parts = splitHierarchy(name);
  return parts[parts.length - 1];
}
