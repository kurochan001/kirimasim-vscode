// Settings that change while a run of kirimaspice goes on or is paused (SPICE-08). The program says which there are and
// which values it takes. The user puts a group together and applies it at once.

import type * as vscode from 'vscode';
import { isObject, ServiceError } from './protocol';
import { Given, isGiven, Scalar, spiceNumber, unitOfElement, valueText } from './spiceControl';
import type { Translate } from './text';

/** What the program can change now, with the present values. */
export interface Present {
  types: { [name: string]: { type: string; values?: string[]; unit?: string } };
  settings: { [name: string]: Scalar };
  elements: { [name: string]: number };
}

export function isPresent(value: unknown): value is Present {
  return isObject(value) && isObject(value.types) && isObject(value.settings) && isGiven({ elements: value.elements ?? null })
    && Object.values(value.types).every((kind) => isObject(kind) && typeof kind.type === 'string')
    && Object.values(value.settings).every((v) => v === null || ['number', 'boolean', 'string'].includes(typeof v));
}

export interface SettingDialogs {
  showInputBox(options: vscode.InputBoxOptions): Thenable<string | undefined>;
  showQuickPick<T extends vscode.QuickPickItem>(items: readonly T[], options: vscode.QuickPickOptions): Thenable<T | undefined>;
}

const about = (name: string, t: Translate): string | undefined => ({
  METHOD: t('Integration method'), ERROR_EST: t('How the error of an adaptive step is estimated'), TSTEP: t('Time step'), TMAX: t('Longest step'), TSTOP: t('End of the analysis'),
  ADAPTIVE_STEP: t('Adaptive steps'), MAXORD: t('Highest order of adaptive steps'), TRTOL: t('Error that adaptive steps allow, in units of the tolerances'),
  CHGTOL: t('Smallest charge that a relative tolerance uses'), LTE_RELTOL: t('Relative tolerance of a step'), LTE_ABSTOL: t('Absolute tolerance of a step'),
  RELTOL: t('Relative tolerance of a solution'), ABSTOL: t('Absolute tolerance of currents'), VNTOL: t('Absolute tolerance of voltages'),
  ITL4: t('Most iterations of a step'), ITL5: t('Most steps, 0 for no limit'),
} as { [name: string]: string })[name];

type Item = vscode.QuickPickItem & { apply?: true; setting?: string; element?: string; other?: true };

/**
 * Let the user put a group together. `read` gives the present values, and `apply` hands the group over. When the program
 * refuses it, the group stays as it is, so that the user can correct it. After Escape nothing has changed.
 */
export async function changeSettings(dialogs: SettingDialogs, t: Translate, read: (elements: string[]) => Promise<Present>, apply: (group: Given) => Promise<void>,
  refused: (error: ServiceError) => void, retry = false): Promise<void> {
  const settings: NonNullable<Given['settings']> = {};
  const elements: NonNullable<Given['elements']> = {};
  const known: string[] = [];
  const title = t('Settings of the Simulation');
  let present = await read(known);
  for (;;) {
    const arrow = (what: { setting?: string; element?: string }, old: Scalar, value?: Scalar) =>
      value === undefined ? valueText(what, old, t) : `${valueText(what, old, t)} → ${valueText(what, value, t)}`;
    const count = Object.keys(settings).length + Object.keys(elements).length;
    const items: Item[] = [
      ...(count ? [{ label: `$(check) ${count === 1 ? t('Apply 1 Change') : t('Apply {0} Changes', count)}`, apply: true as const,
        description: [...Object.entries(settings).map(([setting, value]) => `${setting} ${valueText({ setting }, value, t)}`),
          ...Object.entries(elements).map(([element, value]) => `${element} ${valueText({ element }, value, t)}`)].join(', ') }] : []),
      ...Object.entries(present.elements).map(([element, old]) => ({ label: element, description: arrow({ element }, old, elements[element]), element })),
      ...(retry ? [] : [{ label: `$(add) ${t('Source or Resistor…')}`, detail: t('A source without a waveform or a resistor, by its name in the netlist, such as V1 or X1.R1'), other: true as const }]),
      ...Object.entries(present.settings).filter(([name]) => name in present.types).map(([setting, old]) => ({ label: setting, description: arrow({ setting }, old, settings[setting]),
        detail: about(setting, t), setting })),
    ];
    const item = await dialogs.showQuickPick(items, { title, matchOnDescription: true, matchOnDetail: true,
      placeHolder: retry ? t('Change a Newton setting before retrying this step.') : t('Choose what to change. The changes apply together at the next computed point.') });
    if (!item) {
      return;
    }
    try {
      if (item.apply) {
        await apply({ ...(Object.keys(settings).length ? { settings: { ...settings } } : {}), ...(Object.keys(elements).length ? { elements: { ...elements } } : {}) });
        return;
      }
      let { element } = item;
      if (item.other) {
        element = (await dialogs.showInputBox({ title, prompt: t('Name of a source without a waveform or of a resistor, such as V1 or X1.R1') }))?.trim();
        if (!element) {
          continue;
        }
        if (!known.includes(element)) {
          present = await read([...known, element]);
          known.push(element);
        }
      }
      if (element !== undefined) {
        const value = await ask(dialogs, t, element, present.elements[element], elements[element], unitOfElement(element));
        if (typeof value === 'number') { put(elements, element, value, present.elements[element]); }
      } else if (item.setting !== undefined) {
        const old = present.settings[item.setting];
        const value = await choose(dialogs, t, item.setting, present.types[item.setting], old, settings[item.setting]);
        if (value !== undefined) { put(settings, item.setting, value, old); }
      }
    } catch (error) {
      if (!(error instanceof ServiceError) || !['REFUSED', 'INVALID_INPUT'].includes(error.body.code)) {
        throw error;
      }
      refused(error);
      present = await read(known); // Unless the run has ended
    }
  }
}

/** The present value is no change. */
function put<T>(group: { [name: string]: T }, name: string, value: T, old: unknown): void {
  if (value === old) { delete group[name]; } else { group[name] = value; }
}

async function choose(dialogs: SettingDialogs, t: Translate, setting: string, { type, values, unit }: Present['types'][string], old: Scalar, now?: Scalar): Promise<number | boolean | string | undefined> {
  const words: Array<boolean | string> | undefined = type === 'boolean' ? [true, false] : type === 'word' ? values : undefined;
  if (!words) {
    return ask(dialogs, t, setting, typeof old === 'number' ? old : undefined, typeof now === 'number' ? now : undefined, unit ?? '', type === 'integer', about(setting, t));
  }
  const picked = await dialogs.showQuickPick(words.map((value) => ({ label: valueText({ setting }, value, t), value,
    description: [value === old ? t('present value') : '', value === now ? t('chosen') : ''].filter(Boolean).join(' · ') })), { title: setting, placeHolder: about(setting, t) });
  return picked?.value;
}

/** A number, or undefined after Escape and for an empty box. */
async function ask(dialogs: SettingDialogs, t: Translate, name: string, old: number | undefined, now: number | undefined, unit: string, whole = false, prompt = ''): Promise<number | undefined> {
  const text = await dialogs.showInputBox({ title: name, value: String(now ?? old ?? ''),
    prompt: [prompt, unit && t('in {0}', unit), t('Suffixes are those of a netlist, such as 10u or 2.5k.')].filter(Boolean).join(' · '),
    validateInput: (typed) => {
      const value = spiceNumber(typed, unit);
      return !typed.trim() ? undefined : value === undefined ? t('Enter a number such as 1e-4, 10u or 2.5k.') : whole && !Number.isInteger(value) ? t('Enter a whole number.') : undefined;
    } });
  return text === undefined ? undefined : spiceNumber(text, unit);
}
