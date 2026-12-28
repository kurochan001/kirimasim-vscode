// The values of a run on its schematic (SPICE-13). They are those of one computed point: where cursor A of
// the waveform panel stands, or else the operating point. Only that point is read from the file, whatever
// its size, and the doubles go to the page as they are in the file.

import * as vscode from 'vscode';
import type { ServiceClient } from './client';
import type { Quantity } from './netlist';
import { Services } from './services';
import { originOf } from './spiceControl';
import { Opened, openResult, READ_MS, reasonOf, Result, supportsOperating, WaveView } from './spiceWaves';

const t = vscode.l10n.t;

/** Signals that one question names. */
const MOST_NAMES = 1000;

/** What the page of the schematic gets. The numbers are doubles in base64, two for a complex value. */
export interface Values {
  /** Of the run. */
  title: string;
  /** How it differs from a normal run of the netlist. */
  origin: string[];
  /** The name of the analysis in the file. */
  plot: string;
  /** Missing for an operating point. */
  axis?: { name: string; kind: string };
  x: string;
  /** Whether cursor A stands there. Otherwise it is the first point. */
  cursor: boolean;
  nets: Array<[net: string, value: string]>;
  /** `terminal` is -1 for the current through the whole element. */
  currents: Array<[element: number, terminal: number, value: string]>;
  /** For the transistor selected on the sheet. A missing column stays distinct from zero. */
  operating: Array<{ element: number; parameter: string; unit: string; value?: string }>;
}

interface Point {
  x: string;
  found: number[];
  values: string;
}

/** The operating point, or the first point of the first plot that has one. */
export function start(plots: Opened['plots']): number {
  const lone = plots.findIndex((plot) => !plot.axis && plot.points);
  return lone >= 0 ? lone : plots.findIndex((plot) => plot.points);
}

/** Reads the values. It has a connection of its own as long as no panel shows the run. */
export class SpiceValues {
  private own?: { result: Result; client: ServiceClient; opened: Promise<Opened> };

  constructor(private readonly services: Services, private readonly waves: WaveView) {}

  /** The values of some signals, or why there are none. */
  async read(result: Result, wanted: Quantity[]): Promise<Values | string> {
    try {
      const panel = this.waves.panelOf(result);
      const source = panel?.source;
      if (source) { this.release(); }
      const { client, opened } = source ?? await this.connect(result);
      const at = panel?.place ?? { plot: start(opened.plots), index: 0, cursor: false };
      const plot = opened.plots[at.plot];
      if (!plot) {
        return t('The results of this run have no points.');
      }
      const size = plot.complex ? 16 : 8;
      const values: Values = { title: result.title, origin: originOf(result, t), plot: plot.name, axis: plot.axis, x: '', cursor: at.cursor, nets: [], currents: [], operating: [] };
      for (let i = 0; i < wanted.length || !values.x; i += MOST_NAMES) {
        const part = wanted.slice(i, i + MOST_NAMES);
        const answer = await client.request<Point & { [key: string]: never }>('waves.point', { plot: at.plot, index: at.index, names: part.map(({ name }) => name) }, READ_MS);
        const bytes = Buffer.from(answer.values, 'base64');
        values.x = answer.x;
        const found = new Map(answer.found.map((place, k) => [place, bytes.subarray(k * size, (k + 1) * size).toString('base64')]));
        part.forEach((what, place) => {
          const value = found.get(place);
          if ('parameter' in what) {
            if (supportsOperating(plot)) {
              const { element, parameter, unit } = what;
              values.operating.push({ element, parameter, unit, value });
            }
            return;
          }
          if (!value) { return; }
          if ('net' in what) { values.nets.push([what.net, value]); } else { values.currents.push([what.element, what.terminal ?? -1, value]); }
        });
      }
      return values;
    } catch (error) {
      return reasonOf(error);
    }
  }

  private async connect(result: Result): Promise<{ client: ServiceClient; opened: Opened }> {
    if (this.own?.result.run !== result.run || this.own?.result.folder !== result.folder || this.own.client.closed) {
      this.release();
      const client = this.services.waves(result.folder);
      this.own = { result, client, opened: openResult(client, result) };
    }
    const { client, opened } = this.own;
    try {
      return { client, opened: await opened };
    } catch (error) {
      if (this.own?.client === client) { this.release(); }
      throw error;
    }
  }

  /** Ends its own connection. */
  release(): void {
    this.own?.client.dispose();
    this.own = undefined;
  }
}
