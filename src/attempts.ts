// How the attempts of a regression are named. The five recorded fields identify one, never its label.

import { isObject } from './protocol';
import { str } from './tables';
import type { Translate } from './text';

type Fields = { [key: string]: unknown };

/** The parts of a regression of kirimasim-uvm-template, or undefined for a single regression. */
export function regressionParts(o: Fields | undefined): Fields[] | undefined {
  return Array.isArray(o?.parts) ? o.parts.filter(isObject) : undefined;
}

export function attemptLabel(row: Fields, t: Translate): string {
  const name = row.kind === 'build' ? str(row.test) : `${str(row.item)} / ${str(row.test)}`;
  const seed = row.seed === null ? t('unseeded') : t('seed {0}', str(row.seed));
  return [name, seed, t('attempt {0}', str(row.attempt))].join(' · ');
}

export function attemptStatus(row: Fields, t: Translate): string {
  const status = row.status === 'unknown' ? t('Unknown class {0}', str(row.class)) : str(row.status);
  let description = row.wave ? t('{0} · diagnostic rerun', status) : status;
  if (row.originalMissing) {
    description += ' · ' + t('Original result not loaded');
  }
  return row.logUnavailable ? t('{0} · invalid or shared log directory', description) : description;
}
