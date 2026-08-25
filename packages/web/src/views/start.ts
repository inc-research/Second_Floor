// SPDX-License-Identifier: MIT

/**
 * The intake.
 *
 * v1 asked for one file and offered a dropdown of two indices. v2 has no
 * indices, so this view's job is different: it has to explain, before anyone
 * has clicked anything, that the reader brings every fund themselves —
 * including the one they mean to use as a reference point. That is the single
 * thing most likely to lose someone, and it is the first thing said.
 */

import { el, append } from '../dom.ts';
import { looksLikeXlsx, XlsxError, xlsxToCsv } from '../shim.ts';

export interface StartHandlers {
  onFile: (text: string, filename: string) => void;
  onTutorial: () => void;
  onGuide: () => void;
}

/**
 * Turn a chosen file into text.
 *
 * Dispatches on the file's **bytes**, not on its name. A `.csv` that is really
 * a spreadsheet is a thing people produce by renaming, and a `.xls` — the old
 * binary format, which this cannot read — has a different signature entirely
 * and should be told apart from one it can.
 */
export async function textOfChosenFile(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return looksLikeXlsx(bytes) ? xlsxToCsv(bytes) : new TextDecoder().decode(bytes);
}

/**
 * A hidden file input, clicked by a visible button. Used by several views.
 *
 * `label` names the field for anyone who reaches it without seeing the button
 * — the button's own words are the label for everybody else, and the two say
 * the same thing on purpose.
 */
export function filePicker(
  accept: string,
  onChosen: (file: File) => void,
  label?: string,
): HTMLInputElement {
  const input = el('input', { type: 'file' }) as HTMLInputElement;
  if (label !== undefined) input.setAttribute('aria-label', label);
  // `accept` is not in the vendored dom.ts's attribute list, and that file is
  // not edited in place (SF-17). Set directly; it is a hint to the file chooser
  // and never a filter this page relies on.
  input.setAttribute('accept', accept);
  input.style.display = 'none';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) onChosen(file);
    input.value = '';
  });
  return input;
}

export function startView(h: StartHandlers): HTMLElement {
  const root = el('section');

  const picker = filePicker('.csv,.xlsx,.txt,text/csv', (file) => {
    void (async () => {
      try {
        h.onFile(await textOfChosenFile(file), file.name);
      } catch (error) {
        const problem = el('div', { class: 'blocker' });
        append(problem, [
          el(
            'p',
            {},
            error instanceof XlsxError ? error.message : 'That file could not be read.',
          ),
          el(
            'p',
            {},
            'Look on the fund’s page for a Download or Export button, and save what it gives you. A page showing holdings on screen is not the same as the file behind it.',
          ),
        ]);
        root.appendChild(problem);
      }
    })();
  }, 'Benchmark Fund — choose the file');

  append(root, [
    el(
      'p',
      { class: 'lede' },
      'Give this page two or more funds and it will show you where they part company: what one holds that another does not, and where one puts noticeably more or less of its money than the rest.',
    ),
    el(
      'p',
      {},
      'There is no index built in. You bring every fund yourself, including the well-known one you want to measure the others against — which is just another holdings file, downloaded the same way. Nothing is uploaded anywhere; the files are read here, on your own machine, and this page makes no connection to anything once it has loaded.',
    ),
    el(
      'p',
      {},
      'Start with that well-known one. It is called the Benchmark Fund here, and the funds you add after it are Check Fund 1, Check Fund 2, and so on — names for keeping them apart in the tables further on, and nothing more. Every figure is measured against the average of the whole set, so no fund here is the one the others answer to.',
    ),
    picker,
    el('button', { class: 'card primary', onclick: () => picker.click() }, 'Benchmark Fund — choose the file'),
    el(
      'p',
      { class: 'faint' },
      'A CSV or a spreadsheet, as the fund’s own site publishes it. Nothing needs converting first.',
    ),
    el(
      'button',
      { class: 'card', onclick: () => h.onTutorial() },
      'I have never downloaded one of these before',
    ),
  ]);

  const how = el('section');
  append(how, [
    el('h2', {}, 'How to find that file'),
    el(
      'p',
      {},
      'Every company that runs an ETF publishes what it holds, free and without an account, usually every day. The route is the same almost everywhere:',
    ),
  ]);
  const steps = el('ol');
  for (const step of [
    'Search for the fund’s four-letter symbol and the word holdings, or go to the site of the company that runs it.',
    'Open the fund’s own page — not a news page or a broker’s page about it.',
    'Find the tab called Holdings, or sometimes Portfolio.',
    'Look for a Download or an Export link near that table.',
    'Save what it gives you. That is the file this page wants.',
  ]) {
    steps.appendChild(el('li', {}, step));
  }
  how.appendChild(steps);
  append(how, [
    el(
      'p',
      {},
      'The links are not printed here on purpose. Fund companies move their pages often, and a page of links that no longer work is worse than none at all — the route above has outlasted every redesign so far.',
    ),
  ]);
  root.appendChild(how);

  const not = el('section');
  append(not, [el('h2', {}, 'What this does not do')]);
  const list = el('ul');
  for (const item of [
    'It does not tell you what to buy, sell or hold, and it does not rank anything.',
    'It does not say any fund is right and the others wrong. It says how they differ from each other.',
    'It does not know anything about prices, or about how any of these funds has done.',
    'It does not send your files anywhere. There is nowhere for them to go.',
  ]) {
    list.appendChild(el('li', {}, item));
  }
  not.appendChild(list);
  not.appendChild(
    el('button', { class: 'card', onclick: () => h.onGuide() }, 'What the words mean'),
  );
  root.appendChild(not);

  return root;
}
