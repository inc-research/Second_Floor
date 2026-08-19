// SPDX-License-Identifier: MIT

import { el, append, table } from '../dom.ts';
import { BENCHMARK_CHOICES, SHIPPED_MAPPINGS, readableExclusion } from '../shim.ts';
import type { AppState } from '../state.ts';

export interface MapperHandlers {
  onMappingChange: (name: string) => void;
  onAccountChange: (account: string) => void;
  onBenchmarkChange: (id: string) => void;
  onAsOfChange: (date: string) => void;
  onLabelChange: (label: string) => void;
  onCompare: () => void;
  onBack: () => void;
}

/**
 * What was read, shown before the report.
 *
 * Not an optional step. It is where adapter errors surface before they become a
 * plausible-looking wrong number, and where the reader can see that the page
 * understood their file (FF D-23). A recognised mapping is shown prefilled and
 * editable, exactly as a hand-picked one is.
 */
export function mapperView(state: AppState, h: MapperHandlers): HTMLElement {
  const root = el('div', {});
  const file = state.file;

  append(root, [el('h2', {}, 'What this page read in your file')]);

  // Recognition states its evidence (FF D-41).
  const found = state.recognitions[0];
  if (found) {
    append(root, [
      el('p', {}, `This looks like a ${found.mapping.name}. Here is why:`),
      el('ul', { class: 'quiet' }, ...found.evidence.map((e) => el('li', {}, e))),
    ]);
  } else {
    append(root, [
      el('div', { class: 'blocker' },
        el('p', {}, 'This file’s layout did not match any of the ones this page already knows.'),
        el('p', { class: 'remedy' },
          'Pick the closest match below and check the figures. If none of them read your file, ' +
          'it may use a layout this page has not met yet.')),
    ]);
  }

  // --- how the file is being read ------------------------------------------
  const mappingSelect = el('select', {
    onchange: (e) => h.onMappingChange((e.target as HTMLSelectElement).value),
  });
  for (const m of SHIPPED_MAPPINGS) {
    const opt = el('option', { value: m.name }, m.name);
    if (state.mapping?.name === m.name) opt.setAttribute('selected', 'selected');
    mappingSelect.appendChild(opt);
  }
  append(root, [el('label', {}, 'Read this file as'), mappingSelect]);

  // A file holding a whole fund family needs one picked, or the "fund" is the
  // whole family added together, which is not a fund.
  if (file && file.accounts.length > 1) {
    const accountSelect = el('select', {
      onchange: (e) => h.onAccountChange((e.target as HTMLSelectElement).value),
    });
    for (const a of file.accounts) {
      const opt = el('option', { value: a }, a);
      if (state.account === a) opt.setAttribute('selected', 'selected');
      accountSelect.appendChild(opt);
    }
    append(root, [
      el('label', {}, `Which fund? This file holds ${file.accounts.length} of them`),
      accountSelect,
      el('p', { class: 'faint' },
        'Some companies publish every one of their funds in a single file. Pick the one you own.'),
    ]);
  }

  // --- what came out --------------------------------------------------------
  if (file) {
    append(root, [
      el('h3', {}, 'What came out'),
      table(
        ['', ''],
        [
          ['Rows in the file', String(file.rows_read)],
          ['Shares in companies', String(file.holdings.length)],
          ['Other holdings (options, cash, and so on)', String(file.excluded.length)],
          ['Rows that could not be read', String(file.unreadable.length)],
          ['Rows that are not holdings at all', String(file.ignored.length)],
        ],
      ),
    ]);

    // The join key was rewritten before anything was matched. That is the kind
    // of thing a page must say out loud, not leave the reader to infer from a
    // ticker that no longer looks like the one in their file.
    if (file.tickers_shortened > 0) {
      append(root, [
        el('p', { class: 'quiet' },
          `This file writes tickers with a market code after them, like “DG US”. ` +
          `The code was removed from ${file.tickers_shortened} of them, so “DG US” is read as “DG”. ` +
          `Without that step almost nothing in this file would line up with the index list, ` +
          `because the index list writes the same companies without the code.`),
      ]);
    }

    if (file.holdings.length > 0) {
      append(root, [
        el('p', { class: 'quiet' }, 'The largest few, so you can check they look right:'),
        table(
          ['Ticker', 'Company', 'Share of the fund'],
          [...file.holdings]
            .sort((a, b) => b.weight_raw - a.weight_raw)
            .slice(0, 5)
            .map((hh) => [hh.ticker, hh.name ?? '—', `${hh.weight_raw.toFixed(2)}%`]),
        ),
      ]);
    }

    // INV-3: the excluded rows are counted and disclosed, never disappeared.
    if (file.excluded.length > 0) {
      const byReason = new Map<string, number>();
      for (const e of file.excluded) byReason.set(e.reason, (byReason.get(e.reason) ?? 0) + 1);
      append(root, [
        el('p', { class: 'ledger' },
          'Set aside, because an index is a list of companies and there is nothing to match these ' +
          'against: ' +
          [...byReason].map(([r, n]) => `${n} × ${readableExclusion(r).toLowerCase()}`).join(', ') +
          '. They are listed in full in the report.'),
      ]);
    }

    for (const b of file.blockers) {
      append(root, [
        el('div', { class: 'blocker' },
          el('p', {}, b.message),
          el('p', { class: 'remedy' }, b.remedy)),
      ]);
    }
  }

  // --- what to compare against ---------------------------------------------
  append(root, [el('h3', {}, 'Compare it against')]);

  const benchSelect = el('select', {
    onchange: (e) => h.onBenchmarkChange((e.target as HTMLSelectElement).value),
  });
  for (const b of BENCHMARK_CHOICES) {
    const opt = el('option', { value: b.id }, `${b.name} — list as of ${b.as_of}`);
    if (state.benchmarkId === b.id) opt.setAttribute('selected', 'selected');
    benchSelect.appendChild(opt);
  }
  append(root, [el('label', {}, 'Index'), benchSelect]);

  const asOf = el('input', { type: 'date', value: state.asOf });
  asOf.addEventListener('change', (e) => h.onAsOfChange((e.target as HTMLInputElement).value));
  append(root, [
    el('label', {}, 'What date is your holdings file from?'),
    asOf,
    el('p', { class: 'faint' },
      'Usually printed at the top of the file, or in its name. It is used only to date the report, ' +
      'and to tell you how far apart your two dates are.'),
  ]);

  const label = el('input', { type: 'text', value: state.label, placeholder: 'for example, my 401(k) fund' });
  label.addEventListener('input', (e) => h.onLabelChange((e.target as HTMLInputElement).value));
  append(root, [
    el('label', {}, 'Name this report (optional)'),
    label,
    el('p', { class: 'faint' },
      'Only so you can tell your saved reports apart later. Whatever you type here is not used in ' +
      'any of the arithmetic.'),
  ]);

  append(root, [
    el('p', { class: 'actions' },
      el('button', { class: 'primary', onclick: h.onCompare }, 'Compare them'),
      ' ',
      el('button', { onclick: h.onBack }, 'Choose a different file')),
  ]);

  return root;
}
