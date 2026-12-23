// Read-only instance details. Keep the original type spelling alongside its evaluated bounds.
import { DetailResult, isObject, Json, ServiceError } from './protocol';
import { verifiedBytes } from './records';
import { Translate } from './text';

type Fields = { [key: string]: Json };

export interface SchematicNode {
  kind: string;
  name: string;
  definition?: string;
  direction?: string;
  value?: string;
  incomplete?: boolean;
  location?: { file: string; line: string; column: string };
  /** The child instance behind the node, if the output of the inspection includes it. */
  itemId?: string;
}

export interface Schematic {
  name: string;
  /** From the topmost exported instance down to this one. */
  path: Array<{ itemId: string; label: string }>;
  graph: {
    definition: string;
    nodes: SchematicNode[];
    edges: Array<{ from: number; to: number; signal: string; fromPin?: string; toPin?: string; select?: string; width?: string }>;
    omitted: Record<string, string>;
  };
  /** The recorded inputs behind the nodes, with their SHA-256. */
  sources: Record<string, string>;
}

/** Read the graph of an instance. The reader has checked its fields, and the blocks are checked here. */
export async function readSchematic(
  runId: string, itemId: string, path: string,
  read: (offset: number) => Promise<DetailResult>, current: () => boolean,
): Promise<Schematic | undefined> {
  const first = await read(0);
  const block = first.schematic;
  if (!current() || first.changed || !isObject(block) || typeof block.size !== 'number' || typeof block.sha256 !== 'string') {
    return undefined;
  }
  const target = { design: 'schematic', itemId, path, size: block.size, sha256: block.sha256 } as const;
  const data = await verifiedBytes(target, runId, async (offset) => offset ? read(offset) : first, current);
  if (!data) {
    return undefined;
  }
  const answer = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
  return answer.runId === runId && answer.itemId === itemId ? answer : undefined;
}

/** Request blocks only when a single instance does not fit the ordinary detail response. */
export async function readDesignDetail(
  runId: string, itemId: string, path: string,
  read: (offset?: number) => Promise<DetailResult>, current: () => boolean,
): Promise<DetailResult | undefined> {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof ServiceError) || error.code !== 'LIMIT_EXCEEDED' || error.body.path) {
      throw error;
    }
  }
  if (!current()) {
    return undefined;
  }
  const first = await read(0);
  if (!current() || first.runId !== runId || first.itemId !== itemId) {
    return undefined;
  }
  if (first.changed) {
    return first;
  }
  const block = first.designBlock;
  if (!isObject(block) || typeof block.size !== 'number' || typeof block.sha256 !== 'string'
      || !/^[a-f0-9]{64}$/.test(block.sha256)) {
    return undefined;
  }
  const target = { design: 'designBlock', itemId, path, size: block.size, sha256: block.sha256 } as const;
  let changed: DetailResult | undefined;
  const data = await verifiedBytes(target, runId, async (offset) => {
    const part = offset ? await read(offset) : first;
    if (part.changed && part.runId === runId && part.itemId === itemId) {
      changed = part;
    }
    return part;
  }, current);
  if (!data || !current()) {
    return changed;
  }
  try {
    const detail = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    if (detail.runId === runId && detail.itemId === itemId && detail.origin === first.origin
        && Array.isArray(detail.ports) && Array.isArray(detail.parameters)) {
      return detail;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function records(value: unknown): Fields[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

function ranges(value: Json): string {
  return records(value).map((r) => `[${r.left}:${r.right}]`).join('');
}

function declared(type: Fields, t: Translate): string {
  const fields = [String(type.text)];
  if (type.typedef !== undefined) {
    fields.push(`typedef ${type.typedef}`);
  }
  for (const kind of ['packed', 'unpacked']) {
    const bounds = ranges(type[kind]);
    if (bounds) {
      fields.push(`${kind} ${bounds}`);
    }
  }
  if (type.size !== undefined) {
    fields.push(t('{0} bits', String(type.size)));
  }
  if (type.signed !== undefined) {
    fields.push(type.signed ? 'signed' : 'unsigned');
  }
  if (type.fourState !== undefined) {
    fields.push(type.fourState ? t('4-state') : t('2-state'));
  }
  return fields.join(' · ');
}

function portLines(ports: Fields[], t: Translate, indent = ''): string[] {
  const lines: string[] = [];
  for (const port of ports) {
    const parts = [`${indent}#${port.index}`, String(port.direction ?? port.kind)];
    if (port.name !== undefined) {
      parts.push(String(port.name));
    }
    if (isObject(port.type)) {
      parts.push(declared(port.type, t));
      if (port.size !== undefined && port.type.size === undefined) {
        parts.push(t('{0} bits', String(port.size)));
      }
      if (port.vector !== undefined) {
        parts.push(`vector=${port.vector}`);
      }
    } else if (isObject(port.interface)) {
      const binding = port.interface;
      parts.push(ranges(binding.ranges));
      if (binding.path) {
        parts.push(`→ ${binding.path}`);
      }
      if (binding.modport) {
        parts.push(`modport ${binding.modport}`);
      }
    }
    const children = Array.isArray(port.parts) ? records(port.parts) : undefined;
    if (children) {
      parts.push(t('Port parts ({0})', children.length));
    }
    lines.push(parts.filter(Boolean).join('  '));
    if (port.lowConn !== undefined) {
      lines.push(`${indent}    low   ${port.lowConnKind ?? ''} ${port.lowConn}`);
    }
    if (isObject(port.highConn)) {
      const high = port.highConn;
      lines.push(`${indent}    high  ${high.text}` + (high.object ? `  (${high.object})` : ''));
    }
    if (children) {
      for (const line of portLines(children, t, indent + '    ')) {
        lines.push(line);
      }
    }
  }
  return lines;
}

function parameterLine(param: Fields, t: Translate): string {
  let value: string;
  if (isObject(param.type)) {
    value = declared(param.type, t);
  } else if (isObject(param.value)) {
    const bits = String(param.value.bin);
    value = `${bits.length}'b${bits}` + (param.value.dec === undefined ? '' : `  (${param.value.dec})`);
    if (param.value.decimalUnchecked) {
      value += '  ·  ' + t('Decimal value too long to verify against the bits');
    }
  } else {
    value = param.constType === 'string' ? JSON.stringify(param.value) : String(param.value);
    if (typeof param.valueHex === 'string') {
      value += '  ·  ' + t('Original bytes (hex) {0}', param.valueHex);
    }
  }
  const declaration = param.local ? 'localparam' : 'parameter';
  const kind = param.kind === 'type' ? ' type' : '';
  return `${declaration}${kind} ${param.name} = ${value}  ·  override=${param.override}`;
}

export function designLines(detail: Record<string, unknown>, t: Translate): string[] {
  const lines = [`${detail.kind} ${detail.definition}`];
  if (typeof detail.parentPath === 'string') {
    lines.push(detail.parentExported === false
      ? t('Parent instance · {0} (outside this export)', detail.parentPath)
      : t('Parent instance · {0}', detail.parentPath));
  }
  for (const key of ['library', 'timescale', 'bind']) {
    if (detail[key] !== undefined) {
      lines.push(`${key} = ${detail[key]}`);
    }
  }
  if (isObject(detail.location)) {
    const { file, line } = detail.location;
    lines.push(detail.recordedSource
      ? t('Definition at {0}, line {1}. Go to Source checks the recorded SHA-256 before opening.', String(file), String(line))
      : t('Reported definition at {0}, line {1} (source unverified)', String(file), String(line)));
  }
  const ports = records(detail.ports);
  const params = records(detail.parameters);
  lines.push('', t('Ports ({0})', ports.length));
  for (const line of portLines(ports, t)) {
    lines.push(line);
  }
  lines.push('', t('Parameters ({0})', params.length));
  for (const param of params) {
    lines.push(parameterLine(param, t));
  }
  return lines;
}
