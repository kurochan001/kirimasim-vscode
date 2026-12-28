// Saved execution records are read through the reader connection. No process controls here.

import { createHash } from 'node:crypto';
import { DetailResult, isObject, OpenResult } from './protocol';
import { noLinks, Translate } from './text';

/** A reload must verify the same result before it can show either kind of exit code. */
export type ResultOrigin =
  | { sha256: string; exitCode: number | null; attemptsSha256?: string }
  | { sha256: string; recordHashes: Record<string, string>; recordedExitCode: number };

export function linkedOrigin(record: OpenResult | undefined, opened: OpenResult): ResultOrigin | undefined {
  if (!isObject(record?.artifact) || typeof record.artifact.sha256 !== 'string'
    || typeof record.recordedExitCode !== 'number' || !opened.recordHashes) {
    return undefined;
  }
  return { sha256: record.artifact.sha256, recordHashes: opened.recordHashes, recordedExitCode: record.recordedExitCode };
}

export function matchesOrigin(origin: ResultOrigin, path: string, opened: OpenResult): boolean {
  if (!isObject(opened.result) || opened.result.path !== path || opened.result.sha256 !== origin.sha256) {
    return false;
  }
  if ('exitCode' in origin) {
    // The summary of a regression does not name the attempts beside it.
    return opened.recordedExitCode === undefined
      && (origin.attemptsSha256 === undefined || (opened.partsSha256 ?? opened.resultsSha256) === origin.attemptsSha256);
  }
  return opened.observedExitCode === null && opened.recordedExitCode === origin.recordedExitCode
    && ['request.json', 'completion.json'].every((name) => /^[a-f0-9]{64}$/.test(origin.recordHashes[name])
      && opened.recordHashes?.[name] === origin.recordHashes[name]);
}

export function processState(state: unknown, t: Translate, cancelledBeforeLaunch = false): string {
  switch (state) {
    case 'waiting': return t('Waiting');
    case 'running': return t('Running');
    case 'stopping': return t('Stop requested');
    case 'cancelled': return cancelledBeforeLaunch ? t('Cancelled before launch') : t('Cancelled');
    case 'finished': return t('Finished');
    case 'failedToStart': return t('Failed to start');
    default: return t('End unconfirmed');
  }
}

export interface Stream {
  itemId: string;
  name: 'stdout.log' | 'stderr.log';
  size: number;
  sha256: string;
  verified: boolean;
  truncated: boolean;
}

export function streams(o: OpenResult): Stream[] {
  if (o.kind !== 'execution' || !Array.isArray(o.streams)) {
    return [];
  }
  return o.streams.filter((s): s is Stream => isObject(s) && (s.name === 'stdout.log' || s.name === 'stderr.log')
    && typeof s.itemId === 'string' && typeof s.sha256 === 'string' && /^[a-f0-9]{64}$/.test(s.sha256)
    && typeof s.size === 'number' && Number.isSafeInteger(s.size) && s.size >= 0 && s.size <= 8 * 1024 * 1024);
}

// Names that a field can end with, such as AWS_SECRET_ACCESS_KEY or accessToken. These need an explicit
// = or :, because a word in an ordinary message can end the same way.
const CREDENTIAL_FIELD = /\b([\w-]{0,64}(?:password|passwd|passphrase|secret|token|credentials?|(?:access|secret|private|api)[-_]?key))(["']?[ \t]{0,8}[:=])[^\r\n]*/gi;
// The password in the user information of a URL. Keep the host, which explains the message.
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]{0,20}:\/\/[^\s/:@]{0,256}:)[^\s/@]{1,256}@/gi;

/** Keep only the first field name on lines with common credential assignments. */
export function logText(text: string): string {
  return noLinks(text.replace(URL_PASSWORD, '$1***@').replace(CREDENTIAL_FIELD, '$1=***').replace(/\b((?:[\w-]{0,64}[-_])?(?:authorization|auth|password|passwd|secret|token|api[-_]?key|private[-_]?key|credential|bearer))["']?(?:[:=]|[ \t])[^\r\n]*/gi,
    '$1=***').replace(/command:/gi, (prefix) => prefix.slice(0, -1) + '\u200b:'));
}

interface SourceTarget {
  itemId: string;
  /** The field of the response that holds the block. */
  field: 'firstErrorSource' | 'definitionSource' | 'coverageSource' | 'attemptSource' | 'nodeSource';
  path: string;
  line: string;
  column?: string;
  sha256: string;
}

interface DesignTarget {
  itemId: string;
  path: string;
  size: number;
  sha256: string;
  /** The field of the response that holds the block. */
  design: 'designBlock' | 'schematic' | 'document';
}

/** MAP-02: a byte position inside a UTF-8 character cannot designate a VS Code column. */
export function utf16Column(line: string, column: string | undefined, firstLineBom = false): number | undefined {
  if (!column || !/^[1-9][0-9]*$/.test(column) || !Number.isSafeInteger(Number(column))) {
    return undefined;
  }
  const offset = Number(column) - 1 - (firstLineBom ? 3 : 0);
  const bytes = Buffer.from(line, 'utf8');
  if (offset < 0 || offset > bytes.length || (offset < bytes.length && (bytes[offset] & 0xc0) === 0x80)) {
    return undefined;
  }
  return bytes.toString('utf8', 0, offset).length;
}

/** Verify the entire file before decoding any text. Never join blocks across runs or items. */
export async function verifiedBytes(
  target: Stream | SourceTarget | DesignTarget,
  runId: string,
  read: (offset: number) => Promise<DetailResult>,
  current: () => boolean,
): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let offset = 0;
  let size = 'size' in target ? target.size : undefined;
  do {
    if (!current()) {
      return undefined;
    }
    const detail = await read(offset);
    const block = 'design' in target ? detail[target.design] : !('path' in target) ? detail.log
      : detail[target.field];
    if (!current() || detail.changed || detail.runId !== runId || detail.itemId !== target.itemId || !isObject(block)
      || block.sha256 !== target.sha256 || block.offset !== offset || typeof block.base64 !== 'string'
      || typeof block.size !== 'number' || !Number.isSafeInteger(block.size) || block.size < 0
      || ('path' in target && block.path !== target.path)
      || ('line' in target && (block.line !== target.line || block.column !== target.column))) {
      return undefined;
    }
    size ??= block.size;
    const data = Buffer.from(block.base64, 'base64');
    offset += data.length;
    if (block.size !== size || offset > size || (!data.length && size !== 0) || block.next !== (offset === size ? null : offset)) {
      return undefined;
    }
    chunks.push(data);
  } while (offset < size);
  const bytes = Buffer.concat(chunks);
  return createHash('sha256').update(bytes).digest('hex') === target.sha256 ? bytes : undefined;
}

export async function streamText(
  stream: Stream,
  runId: string,
  read: (offset: number) => Promise<DetailResult>,
  current: () => boolean,
  t: Translate,
  endUnconfirmed = false,
): Promise<string> {
  const bytes = await verifiedBytes(stream, runId, read, current);
  if (!bytes) {
    return t('The run record or log changed. Reopen the run before reading its output.');
  }
  const header = [stream.name, t('Common credential values are masked. Treat this output as private.')];
  if (endUnconfirmed) {
    header.push(t('The end of the run is unconfirmed. This log may be incomplete.'));
  }
  if (stream.truncated) {
    header.push(t('The saved output was truncated by the runner.'));
  }
  if (!stream.verified) {
    header.push(t('The completion record has no hash for this log.'));
  }
  return [...header, '', logText(bytes.toString('utf8'))].join('\n');
}
