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

/** Whether a label, which has a path for a property in a generate block or an instance, ends the full name. */
export function endsWithLabel(name: string, label: string): boolean {
  const tail = splitHierarchy(label);
  const parts = splitHierarchy(name).slice(-tail.length);
  return parts.length === tail.length && parts.every((part, i) => part === tail[i]);
}
