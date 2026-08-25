// SPDX-License-Identifier: MIT

/**
 * The set of funds, and what was read out of each one.
 *
 * Replaces v1's mapper. The confirmation step is kept and made per fund,
 * because it is the step that stops a wrong file becoming a confident wrong
 * answer — and with several files in play there are several chances to pick the
 * wrong one.
 *
 * Everything this page worked out about a file is shown next to the file's own
 * name: which row held the headings, where the weights came from, what day it
 * says it is from and where in the file that date was found. A page that reads
 * a file and does not say how it read it is asking to be trusted about
 * something the reader can no longer see.
 */

import { el, append, table } from '../dom.ts';
import { pct, readableReason } from '../shim.ts';
import { filePicker, textOfChosenFile } from './start.ts';
import type { AppState, FundEntry } from '../state.ts';
import { canCompare, nameForNewFund } from '../state.ts';

export interface FundsHandlers {
  onFile: (text: string, filename: string) => void;
  onRename: (key: number, id: string) => void;
  onBasisChange: (key: number, basis: 'auto' | 'market_value' | 'disclosed') => void;
  onRemove: (key: number) => void;
  onFocusChange: (value: string) => void;
  onCompare: () => void;
  onBack: () => void;
}

function fundPanel(entry: FundEntry, h: FundsHandlers): HTMLElement {
  const panel = el('section', { class: 'fund' });
  const f = entry.loaded.summary;

  const head = el('div', { class: 'fund-head' });
  const name = el('input', {
    type: 'text',
    value: entry.id,
    'aria-label': `What to call this fund, now ${entry.id}`,
  }) as HTMLInputElement;
  name.addEventListener('change', () => h.onRename(entry.key, name.value));
  append(head, [
    name,
    el('span', { class: 'faint' }, entry.filename),
    el('button', { onclick: () => h.onRemove(entry.key) }, 'Remove'),
  ]);
  panel.appendChild(head);

  if (entry.loaded.blockers.length > 0) {
    for (const b of entry.loaded.blockers) {
      const blocker = el('div', { class: 'blocker' });
      append(blocker, [el('p', {}, b.message), el('p', {}, b.remedy)]);
      panel.appendChild(blocker);
    }
    return panel;
  }

  append(panel, [
    el(
      'p',
      {},
      `${f.positions} ${f.positions === 1 ? 'company' : 'companies'} read${
        f.rows_excluded > 0
          ? `, and ${f.rows_excluded} ${f.rows_excluded === 1 ? 'row' : 'rows'} set aside as something other than shares`
          : ''
      }.`,
    ),
  ]);

  // What was worked out about the file, so it can be checked against the file.
  panel.appendChild(
    table(
      ['What was read', ''],
      [
        ['Read as', f.mapping_name],
        ['Headings found on row', String(f.header_row + 1)],
        [
          'Weights from',
          f.basis === 'market_value'
            ? `what each holding is worth (${f.basis_column})`
            : `the published percentages (${f.basis_column})`,
        ],
        [
          'Published to',
          f.disclosed_decimals === null
            ? 'not stated'
            : `${f.disclosed_decimals} decimal ${f.disclosed_decimals === 1 ? 'place' : 'places'}`,
        ],
        [
          'File dated',
          f.as_of === null
            ? 'the file does not say'
            : `${f.as_of} (${
                f.as_of_source === 'labelled'
                  ? 'from a line saying so'
                  : f.as_of_source === 'preamble'
                    ? 'from a date above the table, unlabelled'
                    : f.as_of_source === 'filename'
                      ? 'from the file’s name'
                      : 'as you gave it'
              })`,
        ],
        ['Weights added to, before scaling', pct(f.raw_weight_sum)],
        ...(f.blocks_found > 1
          ? [['Tables in the file', `${f.blocks_found}, and the largest was used`]]
          : []),
        ...(f.duplicates_folded > 0
          ? [['Repeated companies added together', String(f.duplicates_folded)]]
          : []),
        ...(f.tickers_shortened > 0
          ? [['Symbols with a market code removed', String(f.tickers_shortened)]]
          : []),
      ],
    ),
  );

  const basis = el('label', {}, 'Where the weights come from');
  const select = el('select', {
    onchange: (e: Event) =>
      h.onBasisChange(entry.key, (e.target as HTMLSelectElement).value as 'auto'),
  }) as HTMLSelectElement;
  for (const [value, label] of [
    ['auto', 'Whichever is more precise'],
    ['market_value', 'What each holding is worth'],
    ['disclosed', 'The percentages the fund published'],
  ] as const) {
    const option = el('option', { value }, label);
    if (entry.basis === value) option.setAttribute('selected', 'selected');
    select.appendChild(option);
  }
  append(panel, [basis, select]);

  if (entry.loaded.holdings.length > 0) {
    const top = [...entry.loaded.holdings]
      .sort((a, b) => b.weight_raw - a.weight_raw)
      .slice(0, 5);
    panel.appendChild(el('p', { class: 'faint' }, 'The five largest, as a check:'));
    panel.appendChild(
      table(
        ['Company', 'Share of the fund'],
        top.map((holding) => [
          holding.name ? `${holding.ticker} — ${holding.name}` : holding.ticker,
          pct(holding.weight_raw),
        ]),
      ),
    );
  }

  if (entry.loaded.excluded.length > 0) {
    const byReason = new Map<string, number>();
    for (const e of entry.loaded.excluded) {
      byReason.set(e.reason, (byReason.get(e.reason) ?? 0) + 1);
    }
    const summary = [...byReason]
      .map(([reason, n]) => `${n} × ${readableReason(reason as 'cash')}`)
      .join(', ');
    panel.appendChild(el('p', { class: 'ledger' }, `Set aside: ${summary}.`));
  }

  return panel;
}

export function fundsView(state: AppState, h: FundsHandlers): HTMLElement {
  const root = el('section');

  append(root, [
    el('h1', {}, 'The funds you are comparing'),
    el(
      'p',
      {},
      'Check each one against the file it came from before going on. Everything below is measured against the average of exactly these funds, so the set is the answer as much as the arithmetic is.',
    ),
  ]);

  for (const entry of state.funds) root.appendChild(fundPanel(entry, h));

  // The next name in the set, so the button says which fund this click fills
  // rather than leaving the reader to find out after choosing.
  const next = nameForNewFund(state.funds.map((f) => f.id));
  const picker = filePicker('.csv,.xlsx,.txt,text/csv', (file) => {
    void (async () => {
      try {
        h.onFile(await textOfChosenFile(file), file.name);
      } catch {
        const problem = el('div', { class: 'blocker' });
        append(problem, [
          el('p', {}, 'That file could not be read.'),
          el(
            'p',
            {},
            'Look for a Download or Export button on the fund’s page and save what it gives you.',
          ),
        ]);
        root.appendChild(problem);
      }
    })();
  }, `${next} — choose the file`);
  append(root, [
    picker,
    el(
      'button',
      { class: 'card primary', onclick: () => picker.click() },
      `${next} — choose the file`,
    ),
    el(
      'p',
      { class: 'faint' },
      'The names are labels for telling the funds apart in the tables, and you can type over any of them. Nothing is measured against the Benchmark Fund in particular — every figure here is measured against the average of the whole set.',
    ),
  ]);

  if (state.funds.length === 1) {
    const note = el('div', { class: 'blocker' });
    append(note, [
      el('p', {}, 'One fund has nothing to be compared with.'),
      el(
        'p',
        {},
        'Add at least one more. Two will work; three or more says more, because with only two, every difference is just the gap between the pair.',
      ),
    ]);
    root.appendChild(note);
  } else if (state.funds.length === 2) {
    root.appendChild(
      el(
        'p',
        { class: 'faint' },
        'Two funds will work. With a third, the group gets an opinion of its own — with two, every difference is simply the gap between the pair, shared out between them.',
      ),
    );
  }

  const focusLabel = el('label', {}, 'Companies to watch (optional)');
  const focus = el('input', {
    type: 'text',
    value: state.focus,
    'aria-label': 'Companies to watch',
  }) as HTMLInputElement;
  focus.addEventListener('change', () => h.onFocusChange(focus.value));
  append(root, [
    focusLabel,
    focus,
    el(
      'p',
      { class: 'faint' },
      'Symbols separated by spaces or commas. You get a second, shorter view of just those — useful when the question is about one corner of the market rather than the whole list.',
    ),
  ]);

  const actions = el('div', { class: 'actions' });
  const compare = el(
    'button',
    { class: 'primary', onclick: () => h.onCompare() },
    'Compare these funds',
  );
  if (!canCompare(state)) compare.setAttribute('disabled', 'disabled');
  append(actions, [compare, el('button', { onclick: () => h.onBack() }, 'Start again')]);
  root.appendChild(actions);

  return root;
}
