// P3. Only the two single-line comparisons described in kirima-lint's editor contract.
import { createHash } from 'node:crypto';
import { isObject, ListItem } from './protocol';
import type { Translate } from './text';

type Intent = 'reject-unknown' | 'match-unknown';
export interface ComparisonSpec {
  originalSha256: string;
  intents: Intent[];
}
export interface Comparison {
  label: string;
  detail: string;
  original: string;
  replacement: string;
}

export function comparisonSpec(row: ListItem): ComparisonSpec | undefined {
  if (row.ruleId !== 'KL-TB-001' || row.origin !== 'kirima-lint' || row.scope !== 'project' || row.status !== 'new'
      || !isObject(row.comparison)) {
    return;
  }
  const { originalSha256, intents } = row.comparison;
  if (typeof originalSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(originalSha256)
      || !Array.isArray(intents) || !intents.length || intents.length > 2 || new Set(intents).size !== intents.length
      || !intents.every((id): id is Intent => id === 'reject-unknown' || id === 'match-unknown')) {
    return;
  }
  return { originalSha256, intents };
}

/** Reconstruct both sides of the diff from the editor selection. */
export function comparisons(spec: ComparisonSpec, original: string, t: Translate): Comparison[] {
  const match = /^([A-Za-z_][\w$]*)[ \t]*!=[ \t]*([A-Za-z_][\w$]*)$/.exec(original);
  if (!match || match[1] === match[2] || createHash('sha256').update(original).digest('hex') !== spec.originalSha256) {
    return [];
  }
  const [, lhs, rhs] = match;
  const unequal = lhs + ' !== ' + rhs;
  return spec.intents.map((id) => {
    const reject = id === 'reject-unknown';
    return { original, replacement: reject ? '$isunknown({' + lhs + ', ' + rhs + '}) || (' + unequal + ')' : unequal,
      label: reject ? t('Reject any X or Z') : t('Accept matching X and Z bits'),
      detail: reject ? t('Matching X or Z bits also trigger the error branch.')
        : t('Identical unknown values can hide uninitialized data.'),
    };
  });
}
