// Translation hook. The VS Code layer passes vscode.l10n.t; tests use `plain`.
// Every message is a single-quoted string literal as the first argument of t, so that scripts/check-l10n.mjs
// can check that the Japanese bundle has each one.

export type Translate = (message: string, ...args: Array<string | number | boolean>) => string;

export const quote = (value: string) => JSON.stringify(value).replace(/[\u2028-\u202e\u2066-\u2069]/g,
  (char) => '\\u' + char.charCodeAt(0).toString(16));

export const plain: Translate = (message, ...args) =>
  message.replace(/\{(\d+)\}/g, (whole, index: string) => {
    const value = args[Number(index)];
    return value === undefined ? whole : String(value);
  });

/**
 * Text for a notification. VS Code turns `[text](command:...)` in a notification into a link that runs
 * the command, and labels and messages come from result files (ENV-09, T23). A zero-width space
 * between `]` and `(` keeps the text as it reads and leaves no link.
 */
export function noLinks(text: string): string {
  return text.replace(/\]\(/g, ']​(');
}

/** Names whose values are never shown (ENV-09). */
export const SECRET = /pass(word)?|secret|token|key|credential|auth/i;

/** Hide the values of options that look secret (ENV-09). */
export function maskArg(arg: string): string {
  const match = /^([+-]{1,2}[^=]+)=/.exec(arg);
  if (match && SECRET.test(match[1])) {
    return `${match[1]}=***`;
  }
  return arg;
}

export function shellWords(args: string[]): string {
  const masked = args.map((arg, i) => {
    const prev = args[i - 1];
    return prev && /^[+-]{1,2}[^=]+$/.test(prev) && SECRET.test(prev) ? '***' : maskArg(arg);
  });
  return masked.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(' ');
}
