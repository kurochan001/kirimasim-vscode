// Hierarchical names. Dots and brackets inside an escaped identifier (\name followed by
// white space) are not separators (IO-05).

/** The offsets of the dots between the parts of a name. */
function separators(name: string): number[] {
  const dots: number[] = [];
  let start = 0;
  let escaped = false;
  for (let i = 0; i < name.length; i++) {
    const ch = name[i];
    if (escaped) {
      escaped = ch !== ' ' && ch !== '\t';
    } else if (ch === '\\' && i === start) {
      escaped = true;
    } else if (ch === '.') {
      dots.push(i);
      start = i + 1;
    }
  }
  return dots;
}

export function splitHierarchy(name: string): string[] {
  const dots = separators(name);
  return [...dots, name.length].map((end, i) => name.slice(i ? dots[i - 1] + 1 : 0, end).trimEnd());
}

/** The path of the instance that a full name lies in, or undefined for a name without one. */
export function parentPath(name: string): string | undefined {
  return name.slice(0, separators(name).at(-1) ?? 0) || undefined;
}

/** Whether a label, which has a path for a property in a generate block or an instance, ends the full name. */
export function endsWithLabel(name: string, label: string): boolean {
  const tail = splitHierarchy(label);
  const parts = splitHierarchy(name).slice(-tail.length);
  return parts.length === tail.length && parts.every((part, i) => part === tail[i]);
}
