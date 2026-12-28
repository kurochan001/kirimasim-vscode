// UI-09: lay out points of different runs, and say on what grounds they correspond.
// A comparison creates no verification result; it only reads the details of each item.

import { conditionsUnclear } from './format';
import { isObject } from './protocol';
import { endsWithLabel } from './names';
import { Translate } from './text';

export interface Member {
  /** Unique within the extension: the run's key and the item ID. */
  key: string;
  runKey: string;
  runKind: string;
  runLabel: string;
  /** What the run's summary says: top, backend, depth, assumptions for formal. */
  run: { [key: string]: unknown };
  detail: { [key: string]: unknown };
}

export type EdgeState = 'confirmed' | 'unverified' | 'mismatch';

export interface Edge {
  a: Member;
  b: Member;
  state: EdgeState;
  /** For confirmed: the grounds. For unverified: what is missing. For mismatch: where they differ. */
  reasons: string[];
}

export interface Comparison {
  members: Member[];
  rows: Array<{ members: Member[]; grounds: string[] }>;
  unverified: Edge[];
  mismatches: Edge[];
}

type Side = 'formal' | 'simulation' | 'unr';

function side(member: Member): Side {
  if (member.runKind === 'formal') {
    return 'formal';
  }
  return member.runKind === 'unr' ? 'unr' : 'simulation';
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function triple(value: unknown): string[] | undefined {
  // Large coordinates arrive as decimal strings, like 64-bit counters.
  return Array.isArray(value) && value.length === 3
    && value.every((v) => Number.isSafeInteger(v) || (typeof v === 'string' && /^\d+$/.test(v)))
    ? value.map(String) : undefined;
}

function hashes(member: Member): { result?: string; coverage?: string; design?: string } {
  const p = isObject(member.detail.provenance) ? member.detail.provenance : {};
  // A placeholder such as "unknown" is not a design fingerprint.
  const design = typeof p.design === 'string' && /^[0-9a-f]{64}$/.test(p.design) ? p.design : undefined;
  if (side(member) === 'unr') {
    const inputs = isObject(p.inputs) ? p.inputs : {};
    return { result: str(inputs.result), coverage: str(inputs.coverage), design };
  }
  const result = isObject(p.result) ? str(p.result.sha256) : undefined;
  const coverage = isObject(p.coverage) ? str(p.coverage.sha256) : undefined;
  return { result, coverage, design };
}

function pointSource(member: Member): string[] | undefined {
  if (side(member) === 'unr') {
    const source = isObject(member.detail.source) ? member.detail.source : {};
    return triple(source.coverage);
  }
  return triple(member.detail.source);
}

function short(hash: string | undefined): string {
  return hash ? hash.slice(0, 12) : '-';
}

/** A simulation has one item per signal. A point of a UNR plan is the rise or fall of one of its bits. */
function atBit(signal: Member['detail'], point: Member['detail']): Member['detail'] {
  const [, side, offset] = /^(rise|fall)@(\d{1,9})$/.exec(str(point.arm) ?? '') ?? [];
  if (signal.category !== 'toggle' || !side || !(Number(offset) < Number(signal.width))) {
    return signal;
  }
  const row = 2 * Number(offset) + (side === 'fall' ? 1 : 0);
  const bits = Array.isArray(signal.bits) ? signal.bits[Number(offset)] : undefined;
  return { ...signal, ordinal: String(BigInt(String(signal.ordinal)) + BigInt(row)), arm: point.arm,
    count: Array.isArray(bits) ? bits[side === 'fall' ? 1 : 0] : undefined };
}

/** Two points measured by simulation: a simulation directive or a UNR point. */
function measured(a: Member, b: Member, t: Translate): Edge {
  const reasons: string[] = [];
  const grounds: string[] = [];
  const missing: string[] = [];
  const kindA = str(a.detail.kind);
  const kindB = str(b.detail.kind);
  const nameA = str(a.detail.name);
  const nameB = str(b.detail.name);
  if (kindA !== kindB) {
    reasons.push(t('The kinds differ: {0} and {1}.', kindA ?? '-', kindB ?? '-'));
  }
  // A line, branch or toggle has no name of its own. Its instance, position, number and arm identify it.
  const [detailA, detailB] = [atBit(a.detail, b.detail), atBit(b.detail, a.detail)];
  const code = detailA.ordinal !== undefined && detailB.ordinal !== undefined;
  if (nameA !== nameB) {
    reasons.push(code ? t('The instances differ: {0} and {1}.', nameA ?? '-', nameB ?? '-')
      : t('The full names differ: {0} and {1}.', nameA ?? '-', nameB ?? '-'));
  }
  if (code && detailA.ordinal !== detailB.ordinal) {
    reasons.push(t('The numbers at the position differ: {0} and {1}.', String(detailA.ordinal), String(detailB.ordinal)));
  }
  if (code && detailA.arm !== detailB.arm) {
    reasons.push(t('The arms differ: {0} and {1}.', str(detailA.arm) || '-', str(detailB.arm) || '-'));
  }
  const srcA = pointSource(a);
  const srcB = pointSource(b);
  const ha = hashes(a);
  const hb = hashes(b);
  const sameCoverage = !!ha.coverage && ha.coverage === hb.coverage;
  if (srcA && srcB) {
    // File numbers start at zero. Lines and byte columns start at one (MAP-02).
    if (srcA[1] === '0' || srcB[1] === '0') {
      missing.push(t('A source line for each point.'));
    } else if (srcA[1] !== srcB[1]) {
      reasons.push(t('The source lines differ: {0} and {1}.', srcA[1], srcB[1]));
    } else if (srcA[2] === '0' || srcB[2] === '0') {
      missing.push(t('A UTF-8 byte column for each point on line {0}.', srcA[1]));
    } else if (srcA[2] !== srcB[2]) {
      reasons.push(t('The UTF-8 byte columns on line {0} differ: {1} and {2}.', srcA[1], srcA[2], srcB[2]));
    } else if (srcA[0] === srcB[0]) {
      grounds.push(code
        ? t('The same kind, instance, position (line {0}, UTF-8 byte column {1}), number and arm.', srcA[1], srcA[2])
        : t('The same kind, full name and position (line {0}, UTF-8 byte column {1}).', srcA[1], srcA[2]));
    }
    if (srcA[0] !== srcB[0]) {
      // File numbers refer to one publisher's source table (MAP-01).
      if (sameCoverage) {
        reasons.push(t('File numbers differ in the same coverage file: {0} and {1}.', srcA[0], srcB[0]));
      } else {
        missing.push(t('A mapping between file numbers {0} and {1}.', srcA[0], srcB[0]));
      }
    }
  } else {
    missing.push(t('The position of the point in the coverage file.'));
  }
  if (ha.design && hb.design && ha.design !== hb.design) {
    reasons.push(t('The design fingerprints differ: {0} and {1}.', short(ha.design), short(hb.design)));
  }
  for (const member of [a, b]) {
    if (side(member) === 'unr' && member.detail.scan === 'MAPPING_ERROR') {
      reasons.push(t('UNR could not map {0}.', member.runLabel));
    }
  }
  const sides = [side(a), side(b)].sort().join('-');
  if (sides === 'simulation-unr') {
    const [measurement, scan] = side(a) === 'unr' ? [detailB, detailA] : [detailA, detailB];
    if (sameCoverage && measurement.bitsOmitted) {
      missing.push(t('The counts of the bits, since the signal is too wide.'));
    } else if (sameCoverage && isObject(scan.counters)) {
      const keys = code ? ['count'] : measurement.kind === 'cover-sequence' ? ['attempts', 'matches']
        : ['attempts', 'successes', 'vacuous'];
      for (const key of keys) {
        if (measurement[key] !== scan.counters[key]) {
          reasons.push(code ? t('The count differs from the coverage file read by UNR.')
            : t('The {0} count differs from the coverage file read by UNR.', key));
        }
      }
    }
    const [sim, unr] = side(a) === 'unr' ? [hb, ha] : [ha, hb];
    for (const [role, label] of [['result', t('result file')], ['coverage', t('coverage file')]] as const) {
      const mine = sim[role];
      const scanned = unr[role];
      if (mine && scanned && mine !== scanned) {
        reasons.push(t('UNR read a different {0}: SHA-256 {1} in its manifest, {2} here.', label, short(scanned), short(mine)));
      } else if (mine && scanned) {
        grounds.push(t('The SHA-256 of the {0} matches the UNR manifest ({1}).', label, short(mine)));
      } else {
        missing.push(t('The SHA-256 of the {0} on both sides.', label));
      }
    }
  } else if (ha.design && hb.design) {
    grounds.push(t('The same design fingerprint ({0}).', short(ha.design)));
  } else {
    missing.push(t('The design fingerprint on both sides.'));
  }
  if (reasons.length) {
    return { a, b, state: 'mismatch', reasons };
  }
  if (missing.length) {
    return { a, b, state: 'unverified', reasons: missing };
  }
  return { a, b, state: 'confirmed', reasons: grounds };
}

/** A formal property against anything: never confirmed with the V0 report formats. */
function withFormal(formal: Member, other: Member, t: Translate): Edge {
  const reasons: string[] = [];
  const label = str(formal.detail.id) ?? '-';
  const kind = str(formal.detail.kind);
  if (side(other) === 'formal') {
    const otherLabel = str(other.detail.id) ?? '-';
    if (label !== otherLabel) {
      reasons.push(t('The labels differ: {0} and {1}.', label, otherLabel));
    }
    if (kind !== str(other.detail.kind)) {
      reasons.push(t('The kinds differ: {0} and {1}.', kind ?? '-', str(other.detail.kind) ?? '-'));
    }
    if (str(formal.run.top) !== str(other.run.top)) {
      reasons.push(t('The tops differ: {0} and {1}.', str(formal.run.top) ?? '-', str(other.run.top) ?? '-'));
    }
  } else {
    const otherKind = str(other.detail.kind);
    const name = str(other.detail.name) ?? '-';
    // The cover that kirimasim-unr made to search for a line, branch or toggle.
    const made = isObject(other.detail.target) && other.detail.target.label === label;
    if (kind === 'assert') {
      reasons.push(t('{0} is an assert; {1} is a {2}, which counts a cover statement.', label, name, otherKind ?? '-'));
    } else if (otherKind !== 'cover-property' && !made) {
      reasons.push(t('{0} is a cover property; {1} is a {2}.', label, name, otherKind ?? '-'));
    }
    if (!made && !endsWithLabel(name, label)) {
      reasons.push(t('The label {0} is not the last part of {1}.', label, name));
    }
  }
  if (reasons.length) {
    return { a: formal, b: other, state: 'mismatch', reasons };
  }
  const missing = [
    t('A hash of the DUT in the formal report.'),
    t('A record of which instance the formal top {0} is.', str(formal.run.top) ?? '-'),
    t('The initial values and assumptions of both sides; +idle is a stimulus, not an assumption.'),
    t('How formal samples relate to simulation time (MAP-03).'),
  ];
  if (side(other) === 'formal') {
    missing.splice(1, 1, t('The same unrolling conditions, initial values and range of samples.'));
  }
  // Targets that were left out say nothing about the ones that were checked.
  if ([formal, other].some((m) => isObject(m.run.conditions) && Object.keys(m.run.conditions).some((name) => name !== 'skipped'))) {
    missing.push(t('A check that the other conditions of the formal run, which its details list, hold on both sides.'));
  }
  if ([formal, other].some((m) => side(m) === 'formal' && conditionsUnclear(m.run))) {
    missing.push(t('The entries of the formal report that this version cannot read. They may limit its verdicts.'));
  }
  return { a: formal, b: other, state: 'unverified', reasons: missing };
}

export function edge(a: Member, b: Member, t: Translate): Edge {
  if (side(a) === 'formal') {
    return withFormal(a, b, t);
  }
  if (side(b) === 'formal') {
    const e = withFormal(b, a, t);
    return { ...e, a, b };
  }
  return measured(a, b, t);
}

export function compare(members: Member[], t: Translate): Comparison {
  const parent = new Map(members.map((m) => [m.key, m.key]));
  const find = (key: string): string => {
    let k = key;
    while (parent.get(k) !== k) {
      k = parent.get(k) as string;
    }
    return k;
  };
  const edges: Edge[] = [];
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      if (members[i].runKey === members[j].runKey) {
        continue;
      }
      const e = edge(members[i], members[j], t);
      edges.push(e);
      if (e.state === 'confirmed') {
        parent.set(find(e.a.key), find(e.b.key));
      }
    }
  }
  const groups = new Map<string, Member[]>();
  for (const m of members) {
    const root = find(m.key);
    groups.set(root, [...(groups.get(root) ?? []), m]);
  }
  // Confirmation is not transitive. Two simulations can share a design but only
  // one supplied the files of a scan. Keep each directly confirmed pair in that case.
  const rows: Comparison['rows'] = [];
  for (const [root, group] of groups) {
    if (group.length < 2) {
      continue;
    }
    const pairs = edges.filter((e) => e.state === 'confirmed' && find(e.a.key) === root);
    if (pairs.length === group.length * (group.length - 1) / 2) {
      rows.push({ members: group, grounds: [...new Set(pairs.flatMap((e) => e.reasons))] });
    } else {
      for (const pair of pairs) {
        rows.push({ members: [pair.a, pair.b], grounds: pair.reasons });
      }
    }
  }
  const unverified = edges.filter((e) => e.state === 'unverified');
  return { members, rows, unverified, mismatches: edges.filter((e) => e.state === 'mismatch') };
}
