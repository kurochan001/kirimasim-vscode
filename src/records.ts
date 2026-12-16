// Saved execution records are read through the reader connection. No process controls here.

import { createHash } from 'node:crypto';
import { DetailResult, isObject, OpenResult } from './protocol';
import { noLinks, Translate } from './text';

export function processState(state: unknown, t: Translate): string {
  switch (state) {
    case 'waiting': return t('Waiting');
    case 'running': return t('Running');
    case 'stopping': return t('Stop requested');
    case 'cancelled': return t('Cancelled');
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

/** Keep only the first field name on lines with common credential assignments. */
export function logText(text: string): string {
  return noLinks(text.replace(/\b((?:[\w-]{0,64}[-_])?(?:authorization|auth|password|passwd|secret|token|api[-_]?key|private[-_]?key|credential|bearer))["']?(?:[:=]|[ \t])[^\r\n]*/gi,
    '$1=***').replace(/command:/gi, (prefix) => prefix.slice(0, -1) + '\u200b:'));
}

/** Join byte blocks before decoding UTF-8. No partial output survives a lost or changed connection. */
export async function streamText(
  stream: Stream,
  runId: string,
  read: (offset: number) => Promise<DetailResult>,
  current: () => boolean,
  t: Translate,
): Promise<string> {
  const chunks: Buffer[] = [];
  let offset = 0;
  const stale = () => t('The run record or log changed. Reopen the run before reading its output.');
  do {
    if (!current()) {
      return stale();
    }
    const detail = await read(offset);
    const block = detail.log;
    if (!current() || detail.changed || detail.runId !== runId || detail.itemId !== stream.itemId || !isObject(block)
      || block.sha256 !== stream.sha256 || block.offset !== offset || block.size !== stream.size || typeof block.base64 !== 'string') {
      return stale();
    }
    const data = Buffer.from(block.base64, 'base64');
    offset += data.length;
    if (offset > stream.size || (!data.length && stream.size !== 0) || block.next !== (offset === stream.size ? null : offset)) {
      return stale();
    }
    chunks.push(data);
  } while (offset < stream.size);
  const bytes = Buffer.concat(chunks);
  if (createHash('sha256').update(bytes).digest('hex') !== stream.sha256) {
    return stale();
  }
  const header = [stream.name, t('Common credential values are masked. Treat this output as private.')];
  if (stream.truncated) {
    header.push(t('The saved output was truncated by the runner.'));
  }
  if (!stream.verified) {
    header.push(t('The completion record has no hash for this log.'));
  }
  return [...header, '', logText(bytes.toString('utf8'))].join('\n');
}
