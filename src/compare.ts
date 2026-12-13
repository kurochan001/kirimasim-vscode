// UI-09: lay out points of different runs, and say on what grounds they correspond.
// A comparison creates no verification result; it only reads the details of each item.

import { isObject } from './protocol';
import { leaf } from './names';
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

function triple(value: unknown): number[] | undefined {
  return Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === 'number')
    ? (value as number[]) : undefined;
}

function hashes(member: Member): { result?: string; coverage?: string; design?: string } {
  const p = isObject(member.detail.provenance) ? member.detail.provenance : {};
  if (side(member) === 'unr') {
    const inputs = isObject(p.inputs) ? p.inputs : {};
    return { result: str(inputs.result), coverage: str(inputs.coverage), design: str(p.design) };
  }
  const result = isObject(p.result) ? str(p.result.sha256) : undefined;
  const coverage = isObject(p.coverage) ? str(p.coverage.sha256) : undefined;
  return { result, coverage, design: str(p.design) };
}

function pointSource(member: Member): number[] | undefined {
  if (side(member) === 'unr') {
    const source = isObject(member.detail.source) ? member.detail.source : {};
    return triple(source.coverage);
  }
  return triple(member.detail.source);
}

function short(hash: string | undefined): string {
  return hash ? hash.slice(0, 12) : '-';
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
  if (nameA !== nameB) {
    reasons.push(t('The full names differ: {0} and {1}.', nameA ?? '-', nameB ?? '-'));
  }
  const srcA = pointSource(a);
  const srcB = pointSource(b);
  if (srcA && srcB) {
    if (srcA[1] !== srcB[1] || srcA[2] !== srcB[2]) {
      reasons.push(t('The positions differ: line {0} column {1} and line {2} column {3}.',
        srcA[1], srcA[2], srcB[1], srcB[2]));
    } else {
      grounds.push(t('The same kind, full name and position (line {0}, column {1}).', srcA[1], srcA[2]));
    }
  } else {
    missing.push(t('The position of the point in the coverage file.'));
  }
  const ha = hashes(a);
  const hb = hashes(b);
  const sides = [side(a), side(b)].sort().join('-');
  if (sides === 'simulation-unr') {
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
    if (ha.design !== hb.design) {
      reasons.push(t('The design fingerprints differ: {0} and {1}.', short(ha.design), short(hb.design)));
    } else {
      grounds.push(t('The same design fingerprint ({0}).', short(ha.design)));
    }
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
    if (kind === 'assert') {
      reasons.push(t('{0} is an assert; {1} is a {2}, which counts a cover statement.', label, name, otherKind ?? '-'));
    } else if (otherKind !== 'cover-property') {
      reasons.push(t('{0} is a cover property; {1} is a {2}.', label, name, otherKind ?? '-'));
    }
    if (leaf(name) !== label) {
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
  const rows = [...groups.values()].filter((g) => g.length > 1).map((group) => {
    const keys = new Set(group.map((m) => m.key));
    const grounds = edges.filter((e) => e.state === 'confirmed' && keys.has(e.a.key) && keys.has(e.b.key))
      .flatMap((e) => e.reasons);
    return { members: group, grounds: [...new Set(grounds)] };
  });
  const inRow = new Set(rows.flatMap((r) => r.members.map((m) => m.key)));
  const unverified = edges.filter((e) => e.state === 'unverified' && !(inRow.has(e.a.key) && inRow.has(e.b.key)
    && find(e.a.key) === find(e.b.key)));
  return { members, rows, unverified, mismatches: edges.filter((e) => e.state === 'mismatch') };
}
