// SPDX-License-Identifier: MIT

import { el, append } from '../dom.ts';
import { XlsxError, looksLikeXlsx, xlsxToCsv } from '../shim.ts';
import type { AppState } from '../state.ts';

export interface StartHandlers {
  onCsv: (text: string, filename: string) => void;
  onGuide: () => void;
}

/**
 * Turn whatever was chosen into CSV text.
 *
 * Which format a file is, is decided by its first four bytes rather than by its
 * name. People rename downloads, and a `.csv` that is really a spreadsheet is a
 * thing that happens; being wrong about it here would show the reader a page of
 * zip header instead of their fund.
 */
async function textOfChosenFile(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (looksLikeXlsx(bytes)) return xlsxToCsv(bytes);
  return new TextDecoder().decode(bytes);
}

/**
 * The intake view.
 *
 * The instructions for getting a holdings file are here, at the moment they are
 * needed, rather than in a README the reader would never open (SF-22). They
 * describe the path rather than linking it, because issuer URLs rot and a
 * broken link table is a worse first impression than no link at all (FF D-32).
 */
export function startView(_state: AppState, h: StartHandlers): HTMLElement {
  const root = el('div', {});

  append(root, [
    el('p', { class: 'lede' },
      'You own a fund, or someone has recommended one. It is measured against an index — the ' +
      'S&P 500, say. This page puts the fund’s actual holdings next to that index and shows you ' +
      'exactly where the two differ.'),
    el('p', { class: 'quiet' },
      'Nothing is uploaded. The file you choose is read here, inside your own browser, and there ' +
      'is no server for it to go to.'),
  ]);

  // Where a problem with the chosen file is said, in the place the reader just
  // acted (INV-2: never a cause without a remedy).
  const problem = el('div', {});

  const fileInput = el('input', { type: 'file' });
  fileInput.setAttribute('accept', '.csv,.xlsx,text/csv');
  fileInput.style.display = 'none';
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    void textOfChosenFile(file).then(
      (text) => h.onCsv(text, file.name),
      (error: unknown) => {
        append(problem, [
          el('div', { class: 'blocker' },
            el('p', {}, error instanceof XlsxError
              ? error.message
              : 'That file could not be read.'),
            el('p', { class: 'remedy' },
              'Try the CSV version if the fund’s page offers one. If the download is a PDF, ' +
              'this page cannot read it, and that is worth knowing about the fund.')),
        ]);
      },
    );
  });

  append(root, [
    el('h2', {}, 'Start here'),
    el('button', { class: 'card primary', onclick: () => fileInput.click() },
      el('h3', {}, 'Choose a holdings file'),
      el('p', {}, 'A list of what the fund owns, as a CSV or an Excel file. Most fund companies publish one, updated daily.')),
    fileInput,
    problem,
  ]);

  append(root, [
    el('h2', {}, 'How to find that file'),
    el('p', {},
      'Fund companies are required to publish what they hold, and nearly all of them put it on ' +
      'the fund’s own web page as a spreadsheet you can download. The wording differs between ' +
      'companies, but the path is almost always the same:'),
    el('ol', {},
      el('li', {}, 'Search for the fund by its ticker — the short code, like IVV or SPY — plus the word “holdings”.'),
      el('li', {}, 'Open the fund’s page on the company’s own site, not a news or broker site.'),
      el('li', {}, 'Look for a tab or heading called Holdings, Portfolio, or Full Holdings.'),
      el('li', {}, 'Find the download link. It is usually labelled CSV, Export, or Download all holdings.'),
      el('li', {}, 'Save it, then choose it above. You do not need to open or edit it first.')),
    el('p', { class: 'quiet' },
      'It does not matter whether the download is a CSV or an Excel file — this page reads both, ' +
      'and you do not need a spreadsheet program to open it first. If a fund publishes only a PDF, ' +
      'this page cannot read it, and that is worth knowing about the fund.'),
  ]);

  append(root, [
    el('h2', {}, 'What this does not do'),
    el('ul', { class: 'quiet' },
      el('li', {}, 'It does not tell you what to buy, sell, or hold. It has no opinion about any fund.'),
      el('li', {}, 'It does not rank funds or score them.'),
      el('li', {}, 'It does not fetch anything or watch anything. It runs when you give it a file, and then stops.'),
      el('li', {}, 'It does not predict. Every number here is arithmetic on two lists as they stood on two stated days.'),
      el('li', {}, 'It does not look inside a fund that another fund holds. If your fund owns one big fund, this page tells you that and stops there.')),
  ]);

  append(root, [
    el('p', {},
      el('button', { onclick: h.onGuide }, 'Read more about how to use this'),
    ),
  ]);

  return root;
}
