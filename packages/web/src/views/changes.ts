// SPDX-License-Identifier: MIT

import { el, append, copyText } from '../dom.ts';
import { pct, points, plainDeck, renderLongitudinal, type LongitudinalComparison } from '../shim.ts';
import type { AppState } from '../state.ts';
import type { SectionKey } from '@second-floor/copy';

export interface ChangesHandlers {
  onBack: () => void;
}

const MAX_ROWS = 30;

function section(key: SectionKey, body: HTMLElement[], absent: boolean): HTMLElement {
  const copy = plainDeck[key];
  const root = el('section', {}, el('h2', {}, copy.title));
  if (absent) {
    append(root, [el('p', { class: 'quiet' }, copy.whenAbsent)]);
    return root;
  }
  append(root, [el('p', {}, copy.mechanism)]);
  append(root, body);
  append(root, [el('p', { class: 'assumption' }, `What would change this: ${copy.whatWouldChangeIt}`)]);
  return root;
}

function atTable(rows: { ticker: string; name?: string; weight: number }[], heading: string): HTMLElement {
  return el('div', { class: 'scroll-x' },
    el('table', {},
      el('thead', {}, el('tr', {},
        el('th', {}, 'Company'),
        el('th', {}, 'Ticker'),
        el('th', { class: 'num' }, heading))),
      el('tbody', {}, ...rows.slice(0, MAX_ROWS).map((r) =>
        el('tr', {},
          el('td', {}, r.name ?? '—'),
          el('td', { class: 'ticker' }, r.ticker),
          el('td', { class: 'num' }, pct(r.weight)))))));
}

/** Questions 5, 6 and 7 — what has changed since a report the reader saved. */
export function changesView(state: AppState, h: ChangesHandlers): HTMLElement {
  const root = el('div', { class: 'wide' });
  const c = state.changes as LongitudinalComparison;

  const days = Math.round(
    (Date.parse(`${c.current_as_of}T00:00:00Z`) - Date.parse(`${c.previous_as_of}T00:00:00Z`)) / 86_400_000,
  );

  append(root, [
    el('h1', {}, 'What has changed in this fund'),
    // Both dates together: a comparison across an interval nobody stated is not
    // interpretable, and the reader is the only one who knows which they meant.
    el('p', { class: 'quiet' },
      `Comparing your saved report from ${c.previous_as_of} against this one from ` +
      `${c.current_as_of} — ${Math.abs(days)} days apart. Both were measured against the ` +
      `${c.benchmark_name}.`),
  ]);

  append(root, [
    section('removed', [
      el('p', {},
        `${c.removed.length} ${c.removed.length === 1 ? 'company' : 'companies'} gone, ` +
        `together ${pct(c.totals.removed_weight)} of the fund as it stood then.`),
      atTable(c.removed, 'Share it was'),
    ], c.removed.length === 0),
  ]);

  append(root, [
    section('added', [
      el('p', {},
        `${c.added.length} ${c.added.length === 1 ? 'company' : 'companies'} new, ` +
        `together ${pct(c.totals.added_weight)} of the fund now.`),
      atTable(c.added, 'Share it is now'),
    ], c.added.length === 0),
  ]);

  const movedBody: HTMLElement[] = [
    el('div', { class: 'scroll-x' },
      el('table', {},
        el('thead', {}, el('tr', {},
          el('th', {}, 'Company'),
          el('th', {}, 'Ticker'),
          el('th', { class: 'num' }, 'Was'),
          el('th', { class: 'num' }, 'Now'),
          el('th', { class: 'num' }, 'Change'))),
        el('tbody', {}, ...c.moved.slice(0, MAX_ROWS).map((m) =>
          el('tr', {},
            el('td', {}, m.name ?? '—'),
            el('td', { class: 'ticker' }, m.ticker),
            el('td', { class: 'num' }, pct(m.weight_previous)),
            el('td', { class: 'num' }, pct(m.weight_current)),
            el('td', { class: `num ${m.change > 0 ? 'above' : m.change < 0 ? 'below' : ''}` },
              points(m.change))))))),
  ];
  if (c.unchanged_names > 0) {
    movedBody.push(el('p', { class: 'faint' },
      `${c.unchanged_names} ${c.unchanged_names === 1 ? 'company is' : 'companies are'} held at ` +
      'exactly the same share as before, and are not listed.'));
  }
  append(root, [section('moved', movedBody, c.moved.length === 0)]);

  append(root, [
    el('hr', {}),
    el('p', {},
      el('button', { onclick: () => copyText(renderLongitudinal(c)) }, 'Copy as text'),
      ' ',
      el('button', { onclick: h.onBack }, 'Back to the report')),
  ]);

  return root;
}
